# Instalación candidata · organizador-trazos 1.2.0-rc.7

El paquete conjunto TS-092 incluye los dos perfiles candidatos y sus skills operativos. Usa Python 3.11+, Node 20+ y un runtime externo de ILLUSTRATION compatible. No se distribuyen motores.

1. Comprueba el SHA-256 externo y ejecuta desde el checkout revisado `python scripts/package_illustration_candidate.py verify RUTA_ZIP`. Verifica inventario, versiones, hashes, dependencias y una extracción limpia. Conserva los ZIP y las instalaciones anteriores.
2. Trabaja en un destino vacío. En otro proyecto fusiona solo las tablas de `adapters/codex/config.fragment.toml` que correspondan a los perfiles solicitados en `.codex/config.toml`. Nunca reemplaces registros ajenos. El preflight integrado comprueba el conjunto completo. No instales globalmente.
3. Ejecuta `python agents/organizador-trazos/verify_install.py --target . --module RUTA_MODULO --organization-root RUTA_STUDIO` desde la instalación. Comprueba las huellas del payload, el registro, el CORE, las fuentes con normalización LF, el pin de EditorDocument v2 y las identidades de trazos-deterministas 0.1.0-rc.4 y studio-organization 0.1.0-rc.2, contratos 1. El snapshot procede de TS-091. Un ZIP anterior puede corresponder a otras fuentes.
4. En una nueva sesión, comprueba la recepción del perfil y la versión antes de leer el disco. Si el entorno conserva una versión anterior, registra el límite y reinicializa por su mecanismo nativo. Descubre las capacidades y evidencias en el entorno real siguiendo [operación multimodal](../../docs/operacion-multimodal.md).

Los resultados de instalación no acreditan reconocimiento nativo, acceso al servicio, calidad artística ni desempeño temporal. Se heredan modelo y permisos. La instalación no autoriza encargos, publicación ni promoción.
