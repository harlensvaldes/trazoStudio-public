# Headless Core H2.3: compactación adaptativa progresiva

**Estado:** consolidación técnica en `feat/ts080-headless-adaptive-compaction`; aceptación definitiva del Owner pendiente. No integrada ni desplegada.

Las rutas usan `/api/headless/sessions/{id}`. `GET /api/headless/capabilities` y OpenAPI enumeran las operaciones y esquemas vigentes. La sesión contiene el mismo `EditorDocument` que Studio; `expected` se obtiene de `GET /state` u `open` e incluye `document_id`, `revision` y `fingerprint` canónica. La huella se trata como opaca. Ninguna consulta o render provoca una pasada nueva.

| Operación | Ruta | Efecto documental |
| --- | --- | --- |
| Consultar R0, máscara y estado | `GET /compaction/status` | Ninguno; puede informar R0 activo e históricos |
| Calcular estados progresivos | `POST /compaction/calculate` | Ninguna geometría activa; puede establecer R0 desde el documento actual |
| Enumerar/inspeccionar alternativas | `GET /compaction/states`, `GET /compaction/states/{index}` | Ninguno |
| Comparar métricas y visuales | `GET /compaction/compare?from_index=-1&to_index=1` | Ninguno |
| Obtener imagen auténtica | `GET /compaction/visual?...` | Ninguno; SVG o PNG binario |
| Seleccionar alternativa | `POST /compaction/select` | Ninguno |
| Aplicar la selección | `POST /compaction/apply` | Un commit oficial, o `no_change` para estado 0 |
| Revertir y guardar | `POST /undo`, `POST /redo`, `GET /project` | Historial oficial; `.trazo` válido |

`calculate` recibe `expected`, `tolerance` entre 0,1 y 2 píxeles y el alcance oficial `all`, `selected`, `lasso`, `zone`, `group` o `pass`; puede incluir `stroke_ids`, `zone_id`, `group_id` o `pass_id`. El servidor utiliza la fachada `StudioEditor.compaction.calculate`, no un cálculo en Python. La respuesta identifica `calculation_id`, R0, estados, motivo de parada (`exhausted`, bloqueo, falta de convergencia, etc.), advertencias y métricas de tiempo/memoria. El estado **0** es la geometría activa sin cambios; `-1` designa R0 solo para comparar. Un proyecto sin candidatos aprovechables devuelve un único estado y `reason: exhausted`, sin alterar el documento. Una máscara ausente o desactualizada debe leerse en `status` y en las métricas de verificación; no se presenta como certificada.

Ejemplo de selección y aplicación, después de inspeccionar los estados:

```json
{"expected":{"document_id":"...","revision":0,"fingerprint":"..."},"calculation_id":"...","index":1}
```

```json
{"expected":{"document_id":"...","revision":0,"fingerprint":"..."},"calculation_id":"...","index":1,"reference_id":"...","request_id":"decision-001","accept_warnings":true}
```

`accept_warnings` solo se utiliza tras revisar las advertencias reales; `false` exige rechazo previo de un indeterminado que precise aceptación explícita. Los candidatos `REJECTED` no son aplicables. `request_id` devuelve el mismo recibo al repetir exactamente la solicitud y rechaza contenido distinto. Una revisión, huella, referencia o cálculo obsoletos se rechazan. La identidad de la sesión es efímera al reabrir, por lo que hay que solicitar otra vez `expected`; R0 y las pasadas aplicadas sí persisten en `.trazo`. Los estados provisionales y recibos de solicitud son de sesión.

La vista binaria requiere `calculation_id`, `index` y `view`. Las vistas son `original`, `actual`, `current`, `proposal`, `overlay`, `nodes-original`, `nodes-current`, `nodes-proposal`, `mask`, `differences`, `newDifferences`, `color`, `side` y `curtain`. `compare_with=-1` compara con R0; en `curtain`, `position` va de 0 a 1 y `x`, `y`, `width`, `height` acotan una región. La región y `scale` (hasta 4) recortan/escalan la imagen oficial sin recalcular la compactación. `show_color`, `show_nodes` y `diagnostic` son opciones de la cortinilla. La respuesta tiene `Content-Type: image/svg+xml` o `image/png`, `X-Trazo-SHA256` del cuerpo y `X-Trazo-Metadata` como JSON UTF-8 codificado en base64url. Los metadatos contienen identidad, revisión, cálculo, R0, estado, vista, región, escala, capas, parámetros, dimensiones de origen/salida y backend. El binario **no** se anuncia como JSON.

El runtime Node de vida corta serializa las alternativas y las restaura en la sesión Python con sello de identidad, revisión, huella y R0. La operación `calculate` tiene un máximo efectivo de **600 s**; las demás, **60 s**. El límite de **256 MiB** se aplica a la carga serializada de entrada, no a la RAM del proceso; H1 admite cuatro sesiones con caducidad de 1800 s y serializa las solicitudes mediante un lock global. La cancelación cooperativa de `StudioEditor.compaction.cancelCalculation` **no se expone en H2.3**: una petición HTTP en curso no puede cancelarse conservando estados parciales con los trabajadores de vida corta. Se puede cerrar la conexión del cliente, pero el cálculo del servidor continuará hasta terminar o agotar el límite; ese cierre no equivale a cancelación oficial. Progreso y cancelación quedan pendientes de una infraestructura compartida de trabajos prolongados; no se anuncian como operaciones Headless. La parada normal por agotamiento y por bloqueos sí conserva su motivo y las alternativas disponibles.

La infraestructura estática reutiliza `structured-compaction.js` y sus SVG, máscaras, vectores y comparadores oficiales; `@napi-rs/canvas` aporta Canvas 2D real sobre Skia en Node, sin navegador ni DOM. El transporte Python no implementa matemática de compactación. El [expediente H2.3](closures/TS-080-HEADLESS-ADAPTIVE-COMPACTION/RESULTS.md) recoge la equivalencia focalizada con Studio, dependencias, recursos y límites. Esto adelanta únicamente el núcleo visual estático que podrá reutilizar H3; no habilita render audiovisual general.
