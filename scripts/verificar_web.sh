#!/usr/bin/env bash
# =============================================================================
# Empresa INKA - Pruebas de la aplicación corregida, con salida JSON para el
# módulo de Verificación Automatizada (Compliance-as-Code).
#
# Desde un equipo externo cualquiera (ej. AWS CloudShell o datos móviles):
#     bash verificar_web.sh <dominio o IP elástica> > resultados-web.json
# Desde la IP de administración (la única autorizada al panel y a SSH):
#     bash verificar_web.sh <dominio o IP elástica> admin > resultados-web-admin.json
#
# Requiere curl y nc (netcat). No modifica nada en el servidor.
# =============================================================================
set -uo pipefail

HOST="${1:?Uso: $0 <dominio o IP elástica>}"
MODO="${2:-externo}"
URL="https://$HOST"
ITEMS=()

agregar() {  # id hallazgo descripcion esperado obtenido cumple
    ITEMS+=("$(printf '{"id":"%s","hallazgo":"%s","prueba":"%s","esperado":"%s","obtenido":"%s","resultado":"%s"}' \
        "$1" "$2" "$3" "$4" "$5" "$( [[ $6 == 1 ]] && echo CUMPLE || echo 'NO CUMPLE')")")
}
codigo() { curl -sk -o /dev/null -m 10 -w '%{http_code}' "$1"; }

# H-01: respaldo de configuración y archivos sensibles
for ruta in backup/config.php.bak backup/ config.php.bak .env inka_db.sql; do
    c="$(codigo "$URL/$ruta")"
    agregar "WEB-BAK-$ruta" "H-01" "GET /$ruta" "403 o 404" "$c" "$([[ $c == 403 || $c == 404 ]] && echo 1 || echo 0)"
done

# H-03: panel de administración sin sesión ni IP autorizada
c="$(codigo "$URL/admin.php")"
if [[ $MODO == admin ]]; then
    agregar "WEB-ADMIN" "H-03" "GET /admin.php sin sesión desde IP admin" "302 a login" "$c" "$([[ $c == 302 ]] && echo 1 || echo 0)"
else
    agregar "WEB-ADMIN" "H-03" "GET /admin.php desde IP no autorizada" "403" "$c" "$([[ $c == 403 ]] && echo 1 || echo 0)"
fi

# H-07: HTTP redirige a HTTPS y se envía HSTS
c="$(curl -s -o /dev/null -m 10 -w '%{http_code}' "http://$HOST/")"
agregar "WEB-REDIR" "H-07" "GET http://" "301" "$c" "$([[ $c == 301 ]] && echo 1 || echo 0)"
CAB="$(curl -skI -m 10 "$URL/index.php")"
h="$(grep -ci '^strict-transport-security' <<<"$CAB")"
agregar "WEB-HSTS" "H-07" "Cabecera Strict-Transport-Security" "presente" "$([[ $h -ge 1 ]] && echo presente || echo ausente)" "$([[ $h -ge 1 ]] && echo 1 || echo 0)"
tls10="$(curl -sk -o /dev/null -m 10 --tls-max 1.1 -w '%{http_code}' "$URL/" 2>/dev/null)"; tls10="${tls10:-000}"
agregar "WEB-TLS-OLD" "H-07" "Conexión forzando TLS 1.0/1.1" "rechazada" "$([[ $tls10 == 000 ]] && echo rechazada || echo aceptada)" "$([[ $tls10 == 000 ]] && echo 1 || echo 0)"

# H-08: cookie de sesión
ck="$(grep -i '^set-cookie' <<<"$CAB")"
ok=$(grep -qi 'secure' <<<"$ck" && grep -qi 'httponly' <<<"$ck" && grep -qi 'samesite=strict' <<<"$ck" && echo 1 || echo 0)
agregar "WEB-COOKIE" "H-08" "Cookie con Secure, HttpOnly y SameSite=Strict" "las tres" "$([[ $ok == 1 ]] && echo las-tres || echo incompleta)" "$ok"

# H-09: un POST sin token CSRF se rechaza
c="$(curl -sk -o /dev/null -m 10 -w '%{http_code}' -d 'producto_id=1&cantidad=1' "$URL/index.php")"
agregar "WEB-CSRF" "H-09" "POST /index.php sin token" "403" "$c" "$([[ $c == 403 ]] && echo 1 || echo 0)"

# Cabeceras y versión ocultas
for cab in X-Frame-Options X-Content-Type-Options Content-Security-Policy; do
    h="$(grep -ci "^$cab" <<<"$CAB")"
    agregar "WEB-$cab" "H-07" "Cabecera $cab" "presente" "$([[ $h -ge 1 ]] && echo presente || echo ausente)" "$([[ $h -ge 1 ]] && echo 1 || echo 0)"
done
srv="$(grep -i '^server:' <<<"$CAB" | tr -d '\r' | cut -d' ' -f2-)"
agregar "WEB-SERVER" "H-10" "Cabecera Server sin versión" "Apache" "$srv" "$([[ $srv == Apache ]] && echo 1 || echo 0)"

# H-05 / H-06: puertos de la BD y SSH desde Internet
PUERTOS="3306 22"; [[ $MODO == admin ]] && PUERTOS="3306"   # desde la IP admin el 22 está permitido
for p in $PUERTOS; do
    if nc -z -w 5 "$HOST" "$p" 2>/dev/null; then est=abierto; else est=cerrado; fi
    agregar "RED-$p" "$([[ $p == 3306 ]] && echo H-05 || echo H-06)" "TCP $p desde Internet" "cerrado" "$est" "$([[ $est == cerrado ]] && echo 1 || echo 0)"
done

# Salida JSON
printf '{"sistema":"inka-web","objetivo":"%s","fecha":"%s","pruebas":[' "$HOST" "$(date -Iseconds)"
( IFS=,; printf '%s' "${ITEMS[*]}" )
printf ']}\n'
