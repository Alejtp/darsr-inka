#!/usr/bin/env bash
# =============================================================================
# Empresa INKA - Script de auditoría automatizada de la infraestructura AWS
# (Compliance-as-Code). Contrasta el estado REAL de la cuenta con los controles
# comprometidos en la SoA (ISO/IEC 27001:2022) y marca cada uno como
# CUMPLE / NO CUMPLE / NO VERIFICABLE, vinculado a su hallazgo H-XX.
#
# Uso (en AWS CloudShell, región us-east-1):
#     bash auditoria_aws.sh > resultados-aws.json
#     bash auditoria_aws.sh --resumen          # además imprime una tabla legible
#
# Solo LEE la configuración (describe/get/list): no modifica nada en la cuenta.
# Requiere: AWS CLI v2 y jq (ambos vienen instalados en CloudShell).
# =============================================================================
set -uo pipefail

REGION="${AWS_REGION:-us-east-1}"
VPC_NOMBRE="${INKA_VPC:-inka-vpc}"
WEB_NOMBRE="${INKA_WEB:-inka-web}"
DB_NOMBRE="${INKA_DB:-inka-db}"
SG_WEB="${INKA_SG_WEB:-inka-sg-web}"
SG_DB="${INKA_SG_DB:-inka-sg-db}"
TRAIL="${INKA_TRAIL:-inka-trail}"
PARAM="${INKA_PARAM:-/inka/db/password}"
CIDR_VPC="10.0.0.0/16"; CIDR_PUB="10.0.1.0/24"; CIDR_PRIV="10.0.2.0/24"

command -v aws >/dev/null || { echo "Falta AWS CLI" >&2; exit 1; }
command -v jq  >/dev/null || { echo "Falta jq" >&2; exit 1; }

o() { if [[ -n "$1" ]]; then printf '%s' "$1"; else printf '%s' "$2"; fi; }  # valor o respaldo
AWS() { aws --region "$REGION" --output json "$@" 2>/dev/null; }
CONTROLES='[]'

# registrar <id> <hallazgo> <control ISO> <descripción> <esperado> <obtenido> <1|0|NV>
registrar() {
    local res
    case "$7" in 1) res="CUMPLE" ;; 0) res="NO CUMPLE" ;; *) res="NO VERIFICABLE" ;; esac
    CONTROLES="$(jq -c --arg id "$1" --arg h "$2" --arg iso "$3" --arg d "$4" \
        --arg e "$5" --arg o "$6" --arg r "$res" \
        '. + [{id:$id, hallazgo:$h, control_iso:$iso, descripcion:$d, esperado:$e, obtenido:$o, resultado:$r}]' \
        <<<"$CONTROLES")"
}
si() { [[ "$1" == "true" ]] && echo 1 || echo 0; }

# ----------------------------------------------------------------- Inventario
IDENT="$(AWS sts get-caller-identity)"
CUENTA="$(jq -r '.Account // "desconocida"' <<<"$(o "$IDENT" "{}")")"

VPC_ID="$(AWS ec2 describe-vpcs --filters "Name=tag:Name,Values=$VPC_NOMBRE" | jq -r '.Vpcs[0].VpcId // empty')"
INST="$(AWS ec2 describe-instances --filters "Name=tag:Name,Values=$WEB_NOMBRE,$DB_NOMBRE" \
        "Name=instance-state-name,Values=pending,running,stopping,stopped")"
INST="$(o "$INST" '{"Reservations":[]}')"
inst() { jq -c --arg n "$1" '[.Reservations[].Instances[] | select(any(.Tags[]?; .Key=="Name" and .Value==$n))][0] // {}' <<<"$INST"; }
WEB="$(inst "$WEB_NOMBRE")"; DB="$(inst "$DB_NOMBRE")"

SGS="$(AWS ec2 describe-security-groups ${VPC_ID:+--filters Name=vpc-id,Values=$VPC_ID})"
SGS="$(o "$SGS" '{"SecurityGroups":[]}')"
sg_id() { jq -r --arg n "$1" '.SecurityGroups[] | select(.GroupName==$n) | .GroupId' <<<"$SGS" | head -n1; }
SG_WEB_ID="$(sg_id "$SG_WEB")"; SG_DB_ID="$(sg_id "$SG_DB")"

# ------------------------------------------------------- Red y segmentación
vpc_cidr="$(AWS ec2 describe-vpcs ${VPC_ID:+--vpc-ids $VPC_ID} | jq -r '.Vpcs[0].CidrBlock // "no encontrada"')"
[[ -z "$VPC_ID" ]] && vpc_cidr="no encontrada"
registrar "AWS-RED-01" "H-05" "A.8.20 Seguridad de redes" "VPC propia $VPC_NOMBRE con el direccionamiento de la pauta" \
    "$CIDR_VPC" "$vpc_cidr" "$([[ $vpc_cidr == "$CIDR_VPC" ]] && echo 1 || echo 0)"

SUBNETS="$(AWS ec2 describe-subnets ${VPC_ID:+--filters Name=vpc-id,Values=$VPC_ID})"; SUBNETS="$(o "$SUBNETS" '{"Subnets":[]}')"
cidrs="$(jq -r '[.Subnets[].CidrBlock] | sort | join(",")' <<<"$SUBNETS")"
ok=$([[ ",$cidrs," == *",$CIDR_PUB,"* && ",$cidrs," == *",$CIDR_PRIV,"* ]] && echo 1 || echo 0)
registrar "AWS-RED-02" "H-05" "A.8.22 Segregación de redes" "Subred pública (web) y privada (BD) separadas" \
    "$CIDR_PUB y $CIDR_PRIV" "${cidrs:-ninguna}" "$ok"

db_subnet="$(jq -r '.SubnetId // empty' <<<"$DB")"
db_subnet_cidr="$(jq -r --arg s "$db_subnet" '.Subnets[] | select(.SubnetId==$s) | .CidrBlock' <<<"$SUBNETS")"
registrar "AWS-RED-03" "H-05" "A.8.22 Segregación de redes" "La instancia de BD está en la subred privada" \
    "$CIDR_PRIV" "${db_subnet_cidr:-no encontrada}" "$([[ $db_subnet_cidr == "$CIDR_PRIV" ]] && echo 1 || echo 0)"

# La subred privada no debe tener ruta a Internet (ni IGW ni NAT)
RT="$(AWS ec2 describe-route-tables --filters "Name=association.subnet-id,Values=${db_subnet:-none}")"
rutas_inet="$(jq -r '[.RouteTables[]?.Routes[]? | select(.DestinationCidrBlock=="0.0.0.0/0") | (.GatewayId // .NatGatewayId // "otro")] | join(",")' <<<"$(o "$RT" "{}")")"
registrar "AWS-RED-04" "H-05" "A.8.22 Segregación de redes" "La subred de la BD no tiene ruta 0.0.0.0/0 (sin salida a Internet)" \
    "sin ruta a Internet" "${rutas_inet:-sin ruta a Internet}" "$([[ -z $rutas_inet ]] && echo 1 || echo 0)"

db_ip_pub="$(jq -r '.PublicIpAddress // "ninguna"' <<<"$DB")"
registrar "AWS-RED-05" "H-05" "A.8.20 Seguridad de redes" "La instancia de BD no tiene IP pública" \
    "ninguna" "$db_ip_pub" "$([[ $db_ip_pub == ninguna && $DB != '{}' ]] && echo 1 || echo 0)"

nat="$(AWS ec2 describe-nat-gateways --filter "Name=state,Values=available" ${VPC_ID:+"Name=vpc-id,Values=$VPC_ID"} | jq '.NatGateways | length' 2>/dev/null)"
registrar "AWS-COST-01" "-" "A.5.23 Seguridad en servicios en la nube" "Sin NAT Gateway (fuera de capa gratuita)" \
    "0" "${nat:-?}" "$([[ ${nat:-1} == 0 ]] && echo 1 || echo 0)"

s3ep="$(AWS ec2 describe-vpc-endpoints --filters "Name=service-name,Values=com.amazonaws.$REGION.s3" ${VPC_ID:+"Name=vpc-id,Values=$VPC_ID"} | jq '.VpcEndpoints | length' 2>/dev/null)"
registrar "AWS-RED-06" "H-11" "A.8.13 Respaldo de la información" "Endpoint de S3 para respaldos sin salir a Internet" \
    ">= 1" "${s3ep:-0}" "$([[ ${s3ep:-0} -ge 1 ]] && echo 1 || echo 0)"

# --------------------------------------------------------- Security Groups
abiertos() {  # reglas de entrada abiertas a 0.0.0.0/0 o ::/0 en un SG → lista de puertos
    jq -r --arg id "$1" '[.SecurityGroups[] | select(.GroupId==$id) | .IpPermissions[]
        | select(any(.IpRanges[]?; .CidrIp=="0.0.0.0/0") or any(.Ipv6Ranges[]?; .CidrIpv6=="::/0"))
        | (if .IpProtocol=="-1" then "todos" else (.FromPort|tostring) end)] | unique | join(",")' <<<"$SGS"
}

web_abiertos="$(abiertos "$SG_WEB_ID")"
registrar "AWS-SG-01" "H-06" "A.8.20 Seguridad de redes" "$SG_WEB solo expone 80 y 443 a Internet" \
    "443,80" "${web_abiertos:-ninguno}" "$([[ -n $SG_WEB_ID && $web_abiertos == "443,80" ]] && echo 1 || echo 0)"

ssh_web="$(jq -r --arg id "$SG_WEB_ID" '[.SecurityGroups[] | select(.GroupId==$id) | .IpPermissions[]
    | select(.FromPort==22) | .IpRanges[]?.CidrIp] | join(",")' <<<"$SGS")"
ok=$([[ -n $ssh_web && $ssh_web != *"0.0.0.0/0"* && $(tr ',' '\n' <<<"$ssh_web" | grep -vc '/32$') -eq 0 ]] && echo 1 || echo 0)
registrar "AWS-SG-02" "H-06" "A.8.5 Autenticación segura" "SSH del web solo desde la IP de administración (/32)" \
    "una IP /32" "${ssh_web:-sin regla}" "$ok"

db_abiertos="$(abiertos "$SG_DB_ID")"
registrar "AWS-SG-03" "H-05" "A.8.20 Seguridad de redes" "$SG_DB no tiene ninguna regla abierta a Internet" \
    "ninguna" "${db_abiertos:-ninguna}" "$([[ -n $SG_DB_ID && -z $db_abiertos ]] && echo 1 || echo 0)"

db_reglas="$(jq -r --arg id "$SG_DB_ID" '[.SecurityGroups[] | select(.GroupId==$id) | .IpPermissions[]
    | "\(.FromPort):" + ([.UserIdGroupPairs[]?.GroupId] + [.IpRanges[]?.CidrIp] | join("+"))] | join(" ")' <<<"$SGS")"
ok=$(jq -r --arg id "$SG_DB_ID" --arg web "$SG_WEB_ID" '
    [.SecurityGroups[] | select(.GroupId==$id) | .IpPermissions[]] as $p
    | ($p | length) > 0
      and ($p | all(.IpRanges == [] and (.Ipv6Ranges // []) == [] and (.UserIdGroupPairs | length) > 0
                    and all(.UserIdGroupPairs[]; .GroupId == $web)))
      and ($p | any(.FromPort == 3306))' <<<"$SGS")
registrar "AWS-SG-04" "H-05" "A.8.22 Segregación de redes" "3306 (y 22) de la BD solo desde el Security Group web" \
    "3306 y 22 desde $SG_WEB_ID" "${db_reglas:-sin reglas}" "$(si "$ok")"

mundo="$(jq -r '[.SecurityGroups[] | .GroupName as $g | .IpPermissions[]
    | select((.FromPort==3306 or .FromPort==22 or .IpProtocol=="-1")
             and any(.IpRanges[]?; .CidrIp=="0.0.0.0/0")) | "\($g):\(.FromPort // "todos")"] | join(",")' <<<"$SGS")"
registrar "AWS-SG-05" "H-06" "A.8.20 Seguridad de redes" "Ningún Security Group de la VPC abre 22 o 3306 a 0.0.0.0/0" \
    "ninguno" "${mundo:-ninguno}" "$([[ -z $mundo ]] && echo 1 || echo 0)"

web_sg_asig="$(jq -r '[.SecurityGroups[]?.GroupId] | join(",")' <<<"$WEB")"
db_sg_asig="$(jq -r '[.SecurityGroups[]?.GroupId] | join(",")' <<<"$DB")"
registrar "AWS-SG-06" "H-05" "A.8.9 Gestión de la configuración" "Cada instancia tiene asignado SOLO su Security Group" \
    "web=$SG_WEB_ID db=$SG_DB_ID" "web=${web_sg_asig:-?} db=${db_sg_asig:-?}" \
    "$([[ -n $SG_WEB_ID && $web_sg_asig == "$SG_WEB_ID" && $db_sg_asig == "$SG_DB_ID" ]] && echo 1 || echo 0)"

# --------------------------------------------------------------- Instancias
for par in "web:$WEB_NOMBRE" "db:$DB_NOMBRE"; do
    rol="${par%%:*}"; nombre="${par#*:}"
    datos="$(inst "$nombre")"
    imds="$(jq -r '.MetadataOptions.HttpTokens // "no encontrada"' <<<"$datos")"
    registrar "AWS-EC2-IMDS-$rol" "H-02" "A.8.9 Gestión de la configuración" "$nombre exige IMDSv2 (protege las credenciales del rol)" \
        "required" "$imds" "$([[ $imds == required ]] && echo 1 || echo 0)"
done

perfil="$(jq -r '.IamInstanceProfile.Arn // "ninguno" | split("/") | last' <<<"$WEB")"
registrar "AWS-IAM-01" "H-02" "A.5.15 Control de acceso" "El web obtiene secretos con un rol de instancia (sin llaves en el servidor)" \
    "perfil IAM asociado" "$perfil" "$([[ $perfil != ninguno ]] && echo 1 || echo 0)"

# ----------------------------------------------------------------- Cifrado
VOLS="$(AWS ec2 describe-volumes)"; VOLS="$(o "$VOLS" '{"Volumes":[]}')"
total_v="$(jq '.Volumes | length' <<<"$VOLS")"; sin_cif="$(jq -r '[.Volumes[] | select(.Encrypted|not) | .VolumeId] | join(",")' <<<"$VOLS")"
registrar "AWS-CIF-01" "H-11" "A.8.24 Uso de criptografía" "Todos los volúmenes EBS cifrados" \
    "0 sin cifrar" "${total_v} volúmenes; sin cifrar: ${sin_cif:-0}" "$([[ $total_v -gt 0 && -z $sin_cif ]] && echo 1 || echo 0)"

def_cif="$(AWS ec2 get-ebs-encryption-by-default | jq -r 'if has("EbsEncryptionByDefault") then (.EbsEncryptionByDefault|tostring) else empty end')"
registrar "AWS-CIF-02" "H-11" "A.8.24 Uso de criptografía" "Cifrado EBS por defecto activado en la región" \
    "true" "${def_cif:-no verificable}" "$([[ -z $def_cif ]] && echo NV || si "$def_cif")"

ptipo="$(AWS ssm describe-parameters --parameter-filters "Key=Name,Values=$PARAM" | jq -r '.Parameters[0].Type // "no existe"')"
registrar "AWS-SEC-01" "H-02" "A.8.24 Uso de criptografía" "Clave de la BD en Parameter Store cifrada con KMS" \
    "SecureString" "$ptipo" "$([[ $ptipo == SecureString ]] && echo 1 || echo 0)"

# ------------------------------------------------------------ Trazabilidad
TR="$(AWS cloudtrail describe-trails --trail-name-list "$TRAIL" | jq -c '.trailList[0] // {}')"
st="$(AWS cloudtrail get-trail-status --name "$TRAIL" | jq -r '.IsLogging // false')"
registrar "AWS-LOG-01" "H-12" "A.8.15 Registro de eventos" "CloudTrail $TRAIL registrando" \
    "true" "$st" "$(si "$st")"
mr="$(jq -r '.IsMultiRegionTrail // false' <<<"$TR")"
registrar "AWS-LOG-02" "H-12" "A.8.16 Actividades de monitoreo" "CloudTrail multirregión" "true" "$mr" "$(si "$mr")"
lv="$(jq -r '.LogFileValidationEnabled // false' <<<"$TR")"
registrar "AWS-LOG-03" "H-12" "A.5.33 Protección de los registros" "Validación de integridad de los logs de CloudTrail" "true" "$lv" "$(si "$lv")"

bucket="$(jq -r '.S3BucketName // empty' <<<"$TR")"
if [[ -n $bucket ]]; then
    pab="$(aws s3api get-public-access-block --bucket "$bucket" --output json 2>/dev/null \
          | jq -r '.PublicAccessBlockConfiguration | [.BlockPublicAcls,.IgnorePublicAcls,.BlockPublicPolicy,.RestrictPublicBuckets] | all')"
    registrar "AWS-LOG-04" "H-12" "A.5.33 Protección de los registros" "Bucket de logs con acceso público bloqueado" \
        "true" "${pab:-no verificable}" "$([[ -z $pab ]] && echo NV || si "$pab")"
fi

# ---------------------------------------------------------- Gobierno / costos
if [[ $CUENTA != desconocida ]]; then
    nb="$(AWS budgets describe-budgets --account-id "$CUENTA" | jq '.Budgets | length' 2>/dev/null)"
    registrar "AWS-GOB-01" "-" "A.5.23 Seguridad en servicios en la nube" "Alerta de presupuesto (AWS Budgets) configurada" \
        ">= 1" "${nb:-no verificable}" "$([[ -z $nb ]] && echo NV || ([[ $nb -ge 1 ]] && echo 1 || echo 0))"
fi

mfa="$(AWS iam get-account-summary | jq -r '.SummaryMap.AccountMFAEnabled // empty')"
registrar "AWS-IAM-02" "-" "A.8.5 Autenticación segura" "MFA en la cuenta root" "1" \
    "${mfa:-no verificable (cuenta administrada por AWS Academy)}" "$([[ -z $mfa ]] && echo NV || ([[ $mfa == 1 ]] && echo 1 || echo 0))"

# ------------------------------------------------------------------- Salida
JSON="$(jq -n --arg c "$CUENTA" --arg r "$REGION" --arg f "$(date -u +%Y-%m-%dT%H:%M:%SZ)" --argjson ctl "$CONTROLES" '
    ($ctl | map(select(.resultado=="CUMPLE")) | length) as $ok
  | ($ctl | map(select(.resultado=="NO CUMPLE")) | length) as $no
  | ($ctl | map(select(.resultado=="NO VERIFICABLE")) | length) as $nv
  | {sistema:"inka-aws", cuenta:$c, region:$r, fecha:$f,
     resumen:{total:($ctl|length), cumple:$ok, no_cumple:$no, no_verificable:$nv,
              porcentaje_cumplimiento:(if ($ok+$no)>0 then (100*$ok/($ok+$no)|floor) else 0 end)},
     controles:$ctl}')"
echo "$JSON"

if [[ "${1:-}" == "--resumen" ]]; then
    jq -r '.controles[] | [.resultado, .id, .hallazgo, .descripcion, .obtenido] | @tsv' <<<"$JSON" \
        | awk -F'\t' '{printf "%-15s %-16s %-5s %-62s %s\n",$1,$2,$3,substr($4,1,62),$5}' >&2
    jq -r '.resumen | "\nTotal: \(.total) | CUMPLE: \(.cumple) | NO CUMPLE: \(.no_cumple) | NO VERIFICABLE: \(.no_verificable) | Cumplimiento: \(.porcentaje_cumplimiento)%"' <<<"$JSON" >&2
fi
