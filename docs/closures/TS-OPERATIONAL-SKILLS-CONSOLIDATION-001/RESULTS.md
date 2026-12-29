# Consolidación operativa de skills — 2026-12-05

## Decisión y alcance

Mandato del Owner: inventariar, activar mediante coordinación mínima y ejecutar un preflight integrado sin ilustración ni producción nuevas. No se modificaron algoritmos, detectores, extractor, reconstrucción, renderer, perfiles especializados, skills, paquetes ni originales. No se hizo commit ni push. La activación consiste en seleccionar y usar las competencias instaladas según la operación, con `calibracion-mascaras` como punto de control obligatorio antes de extracción de tinta.

## Inventario efectivo

| Etapa | Componentes instalados y reconocidos en esta sesión | Paquete candidato vigente |
| --- | --- | --- |
| Arte | `dibujante-bocetos 1.2.0-rc.3` (perfil nativo); `composicion-prompt-imagen 0.2.0-rc.3`; `estilos-ilustracion 0.2.0-rc.2`; `estilos-coloreado 0.2.0-rc.2`; `formatos-boceto 0.4.0-rc.2`; `trazostudio-magenta 1.1.0-rc.2`; `validacion-boceto 0.2.0-rc.2` | `output/releases/TS-DB-QUALITY-POLICIES-CONSOLIDATION-001/candidate-3/packages/` |
| Máscara | `calibracion-mascaras 0.1.0-rc.1` | `output/candidates/TS-012-MASK-CALIBRATION-SKILL/` |
| Recorridos | `organizador-trazos 1.2.0-rc.3` (perfil nativo); `organizador-estudio 2.1.0-rc.1`; `inspeccion-trazos 0.1.0`; `optimizacion-geometrica 0.1.0-rc.2`; `validacion-secuencia 0.1.0` | `output/releases/TS-OT-HIERARCHICAL-SEMANTIC-ORGANIZATION-001/candidate-3/packages/` |

Los once skills de estas tres etapas constan en `.agents/skills/` y en el catálogo de esta sesión; los dos perfiles están configurados en `.codex/config.toml` y disponibles como tipos nativos. Los 13 ZIP del inventario pasan `zipfile.testzip()` y sus archivos operativos coinciden byte a byte con la instalación. Los SHA-256 de los ZIP de arte coinciden con `MANIFEST.json`; el ZIP de máscara coincide con su manifiesto (`abc08159…`), y el de organizador con su `.sha256` (`9c180e22…`). No se requirió instalación ni actualización. Se conservaron las versiones candidatas, sin promoción a estables.

La dependencia del dibujante pasa 77 huellas de su lock y 21 pruebas focalizadas. `trazos-deterministas 0.1.0-rc.4`, contrato 1, se carga en Node 22.17; el hash LF de `editor-document.js` coincide con su lock (`fb490ce2…`). `studio-organization 0.1.0-rc.2`, contrato 1, anuncia `StudioEditor.organization` y los métodos de inspección, consulta, simulación, organización, diagnóstico, eliminación/fusión y reconciliación. El descriptor incluye revelado de microtrazos. Las referencias y assets empaquetados son accesibles.

## Preflight técnico

| Comprobación | Resultado observado |
| --- | --- |
| Detectores, preview y exportación | `.venv` importa el runtime; están `POST /api/mask-preview`, `/api/masks`, `/api/convert`, `/api/jobs` y `GET /api/jobs/{job_id}`. Una fuente mínima existente como fixture en memoria permitió inspección, simulación clásico/V2, comparación, `apply`/`restore` y preview de 41 × 29. Restauración exacta de configuración: PASS. |
| Máscaras oficiales | 5 pruebas Python PASS: magenta y neutral, ediciones localizadas, dimensiones/polaridad, igualdad entre PNG exportado y matriz del motor, y tipos no disponibles. 6 pruebas Node PASS: controles UI, preview, pincel y marca de obsolescencia. `structural_effective` y `detector_original` se distinguen; silueta y limpieza cromática se declaran no disponibles. |
| Organización y acabado | Descriptor offline completo; 25 pruebas de fachada PASS y 25 pruebas de identidad jerárquica PASS. `verify_install.py` comprueba 72 archivos del payload y toolkit, pero da FAIL en pin de fuentes del Studio: ver reserva inferior. No se efectuó conexión de página ni organización de un proyecto real. |
| Reproducción y exportadores | 5 pruebas del evaluador temporal, 6 de exportación GIF frontend y 5 Python de servicio GIF PASS. Disponibilidad de rutas y código de exportación comprobada; no se exportó un encargo ni se certificó MP4/PNG/SVG con una producción nueva. |
| Cuaderno | Plantilla TS-073 accesible y enlazada desde el procedimiento; las evidencias del preflight quedan aquí, sin fabricar capturas de una interfaz no utilizada. |

El primer intento de pruebas Python usó `C:\Python313\python.exe`, sin `fastapi` ni `skimage`; se repitió con la `.venv` del proyecto y pasó. Es un error de selección de intérprete, no una incompatibilidad del runtime de TrazoStudio.

## Reservas de compatibilidad

El verificador oficial del organizador informa `installation: FAIL` porque ocho fuentes actuales no igualan las huellas de `installed-payload.json`: `animation-player.js`, `animation-preview.js`, `animation-renderer.js`, `animation-timeline.js`, `app.js`, `index.html`, `studio-editor.css` y `studio-editor.js`. Son modificaciones preexistentes en el checkout; los archivos del payload, `structured-organization.js` y `editor-document.js` sí coinciden. Las pruebas locales pasan, pero no sustituyen el pin ni certifican `organization.ready` en la página real. No se reescribió el manifest ni se restauraron fuentes ajenas.

`optimizacion-geometrica 0.1.0-rc.2` conserva en `dependencies.json` y `references/integracion.md` la referencia histórica a `organizador-estudio 2.0.0`, mientras el perfil candidato y el paquete instalado usan `2.1.0-rc.1`. El contrato de fachada presente anuncia los métodos requeridos, pero el uso práctico de acabado queda sujeto a descubrimiento en la página y validación de su snapshot. No se alteró el skill especializado para ocultar el desfase.

Reconocimiento nativo significa que los perfiles figuran en la configuración y en el selector de tipos de esta sesión; no acredita selección/ejecución autónoma de esos perfiles. La competencia artística, la decisión visual sobre una máscara real y la persistencia de un proyecto organizado permanecen pendientes del siguiente encargo artístico del Owner. Estado de esta consolidación: **coordinación activada; disponibilidad técnica acotada; compatibilidad total del organizador y competencia práctica integrada no acreditadas**.

## Coordinación resultante

`AGENTS.md` exige selección proporcional de skills y el punto de control de máscara; `docs/produccion-autonoma.md` enlaza las diez fases funcionales, los cuatro dictámenes operativos sin cambiar schemas, TS-072, organización, acabado opcional, validación y TS-073. La documentación técnica se produce cuando corresponda al encargo; una entrega exclusivamente artística no recibe informe adicional. El coordinador puede operar directamente con skills si no hay subagentes.

Próxima comprobación: en la siguiente producción real, observar máscara y decisión antes de extracción, descubrimiento vivo de `StudioEditor.organization`, resultado artístico y documental, y guardado/reapertura. No iniciar una producción para cerrar este expediente.
