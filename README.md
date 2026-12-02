# darsr-inka · Sistema de Gobernanza Activa y Cumplimiento

Sistema web de gobernanza y cumplimiento (**Compliance-as-Code**) de la migración segura de la plataforma de **Empresa INKA** desde su centro de datos on premise hacia **AWS**. Reemplaza el informe tradicional y genera el documento técnico en PDF a partir de los datos registrados.

- **Sistema publicado:** https://darsr-inka.pages.dev
- **Repositorio:** https://github.com/Alejtp/darsr-inka
- **Asignatura:** Diseño de Arquitectura de Redes Seguras · Unidad 3 · Sede La Serena
- **Plataforma migrada:** https://100.25.68.47 (EC2 inka-web, us-east-1)

## Módulos

| Módulo | Qué hace |
|---|---|
| Panel de resumen | Indicadores calculados automáticamente: activos, hallazgos detectados vs. remediados, % de cumplimiento de la SoA, % de verificación y avance por etapa |
| Alcance | Alcance del SGSI, objetivos de seguridad y lineamientos de control de acceso (IAM, mínimo privilegio, MFA, criptografía). Datos de la portada |
| Inventario | Activos on premise y AWS con tipo, zona, IP, servicio, clasificación (Pública, Interna, Confidencial) y responsable |
| Auditoría técnica | Hallazgos H-01 a H-13 por vector de riesgo (Identidad, Misconfigurations, Datos en Tránsito/Reposo, Exposición de Red), con evidencia reproducible, remediación y controles de la SoA |
| Responsabilidad compartida | Matriz AWS vs. Empresa INKA |
| SoA | Los 93 controles del Anexo A de ISO/IEC 27001:2022 con aplicabilidad, justificación, estado (Planificado, Implementado, Verificado) y vínculo con los hallazgos |
| Migración | Plan por etapas con avance, diagrama de la arquitectura destino y registro de evidencias (identificadores de recursos, reglas y capturas) |
| Verificación automatizada | Ingesta los JSON de los scripts de prueba y marca cada control de la SoA como CUMPLE o NO CUMPLE. Registra excepciones de riesgo aceptado y pruebas manuales |
| Política | Política general (objetivo, alcance, roles, marco normativo, lineamientos, sanciones, revisión) y políticas específicas on premise y on cloud, trazables a hallazgos y controles |
| Documento | Genera el PDF con las secciones 0 a 9 de la pauta. Exporta e importa el proyecto en JSON |

Los datos se cargan de `data/proyecto-inka.json`. Cada cambio se guarda en el navegador (localStorage). Para publicar cambios: **Exportar JSON**, reemplazar `data/proyecto-inka.json` en el repositorio y hacer commit; Cloudflare Pages vuelve a publicar solo.

## Estructura

```
index.html                  Aplicación (sin servidor, sin compilación)
css/estilos.css
js/app.js                   Módulos, cálculos y verificación automatizada
js/documento.js             Generación del PDF
js/catalogo-iso.js          Catálogo del Anexo A de ISO/IEC 27001:2022 (93 controles)
vendor/                     jsPDF 2.5.1 y jsPDF-AutoTable 3.8.2 (licencia MIT), incluidos para no depender de un CDN
data/proyecto-inka.json     Datos y evidencias del proyecto
evidencias/                 Capturas de la implementación en AWS
scripts/auditoria_aws.sh    Auditoría de la cuenta AWS con AWS CLI (25 controles, JSON)
scripts/verificar_web.sh    Pruebas externas de la plataforma (17 pruebas, JSON)
_headers                    Cabeceras de seguridad de Cloudflare Pages (CSP, HSTS, X-Frame-Options)
```

## Compliance-as-Code

1. Pruebas externas, desde AWS CloudShell o cualquier equipo fuera de la IP de administración:

   ```bash
   sudo dnf install -y nmap nmap-ncat      # en CloudShell
   bash scripts/verificar_web.sh 100.25.68.47 > resultados-web.json
   ```

   Revisa respaldos y archivos sensibles (H-01), el panel admin (H-03), redirección a HTTPS, HSTS, TLS antiguo y cabeceras (H-07), cookie de sesión (H-08), CSRF (H-09), versión del servidor (H-10) y los puertos 3306 (H-05) y 22 (H-06).

2. Auditoría de la cuenta, en AWS CloudShell (us-east-1). Solo lectura:

   ```bash
   bash scripts/auditoria_aws.sh --resumen > resultados-aws.json
   ```

   Revisa VPC y subredes, ruta a Internet de la subred privada, IP pública de la BD, Security Groups, IMDSv2, rol de instancia, cifrado EBS, Parameter Store, CloudTrail, Budgets y MFA. Cada control queda ligado a su hallazgo y a su control ISO.

3. En el sistema, módulo **Verificación automatizada**, cargar ambos JSON. Cada control de la SoA queda en CUMPLE, NO CUMPLE o CUMPLE CON EXCEPCIÓN.

### Último resultado (2026-12-02)

- `verificar_web.sh`: 17 de 17 pruebas CUMPLE.
- `auditoria_aws.sh`: 24 de 25 controles CUMPLE (96 %). El único NO CUMPLE es **AWS-IAM-02, MFA en la cuenta root**: AWS Academy Learner Lab no da acceso a la cuenta root ni permite crear usuarios IAM. Se registra como riesgo aceptado, compensado con sesiones federadas temporales, CloudTrail y Budgets.
- Nmap: 22 y 3306 *filtered*, 80 y 443 *open*.

## Arquitectura migrada

- VPC `inka-vpc` 10.0.0.0/16 (us-east-1a). Subred pública 10.0.1.0/24 con Internet Gateway; subred privada 10.0.2.0/24 sin ruta a Internet, con endpoint de S3.
- EC2 `inka-web` (Ubuntu 24.04, Apache + PHP 8.3, HTTPS) con IP elástica; EC2 `inka-db` (MariaDB 10.11) en 10.0.2.10 sin IP pública.
- `inka-sg-web`: 80/443 desde Internet, 22 solo desde la IP de administración /32. `inka-sg-db`: 3306 y 22 solo desde `inka-sg-web`.
- EBS cifrado con KMS (y cifrado por defecto activo), clave de la BD en Parameter Store como SecureString, CloudTrail `inka-trail` multirregión, AWS Budgets `inka-presupuesto`.

El código corregido de la plataforma web y sus scripts de despliegue se entregan aparte (`inka-web-corregido`).

## Ejecutar en local

```bash
python3 -m http.server 8080
# abrir http://localhost:8080
```

## Publicación en Cloudflare Pages

Proyecto conectado a este repositorio, rama `main`, sin comando de compilación y con directorio de salida `/`. Cada commit publica una nueva versión en https://darsr-inka.pages.dev.

## Marco normativo

ISO/IEC 27001:2022, ISO/IEC 27002:2022, NIST CSF 2.0, Ley 21.663 Marco de Ciberseguridad y Ley 21.719 de Protección de Datos Personales.
