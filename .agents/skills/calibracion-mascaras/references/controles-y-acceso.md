# Controles y acceso verificados

Referencia operativa de la versión estable 0.1.0, basada en la auditoría TS-002, el detector V2 y la entrega TS-072 del 5 de diciembre de 2026. Comprueba los controles disponibles en la versión instalada antes de actuar. El detalle y los límites de evidencia están en `docs/closures/TS-002-INTELLIGENT-INK-MASK-CALIBRATION/AUDIT-CONTROLS.md`, `docs/detector-magenta-v2.md` y `docs/exportacion-mascaras.md` del repositorio TrazoStudio.

## Selección cromática

La selección usa RGB visible compuesto sobre blanco y excluye alfa cero. Los RGB crudos de un píxel semitransparente no equivalen a los evaluados. En magenta, `x=R−G` y `y=B−G`.

| Control real | Efecto | Cuándo probarlo y límite |
| --- | --- | --- |
| Magenta clásico, sensibilidad 0–100; inicial 50 | Exige x,y suficientes y una razón mutua; subir sensibilidad reduce el mínimo y ensancha el cono de matices a la vez. A 50: mínimo 20 y razón 0,30. | Para señales débiles, si rellenos vecinos no entran. No usarlo como aumento global automático. |
| Magenta V2, amplitud 0–60°; inicial ±15° | Cambia la razón cromática permitida sin cambiar el mínimo. Mayor amplitud admite matices más rojos o violetas. | Para variación de matiz con señal suficiente; compara en la fuente real. V2 inicial 15° no equivale al clásico 50. |
| V2, diferencia mínima entre canales 0–255; inicial 20 | Exige `R−G` y `B−G` al menos ese valor. Menor mínimo admite señal más débil. | Para antialias o tinta pálida con matiz adecuado; vigila rellenos del mismo color. |
| V2, luminosidad mínima opcional 0–255; inicialmente desactivada | Exige `max(R,G,B)` al menos ese valor; es máximo de canales, no luminancia perceptual. | Para excluir tinta oscura si la operación lo requiere; subirlo puede perder tinta válida. |
| Todos los tonos oscuros (`all`) | Selecciona por luminancia bajo el umbral, sin restricción de neutralidad. | Ante tinta oscura con matiz que deba incluirse; puede captar colores oscuros legítimos. |
| Negro/gris (`neutral`), sensibilidad 0–100; inicial 50 | Limita dispersión RGB; subirla permite más matiz, no más claridad. | Para tinta gris ligeramente cromática; evita admitir rellenos coloreados. |
| Umbral oscuro manual 0–255 o automático | Un valor mayor admite grises más claros. Auto calcula umbral según la imagen. No actúa en modo magenta. | Para trazos neutros claros; contrasta frente a texturas y rellenos. |

El preset inicial de UI para negro/gris (umbral manual 90, sensibilidad 50, simplificación 3), los defaults de `TraceOptions` (`all`, auto, simplificación 0,65) y las producciones magenta clásicas 50 son puntos de partida distintos. No sustituyas la configuración aplicada por un default supuesto. La relación algebraica V2 42°/mínimo 20 con clásico 50 es una comparación técnica, no un preset recomendado.

«Intensidad» no designa un control universal de Studio: en tinta oscura, el **umbral** gobierna la claridad admisible; en V2, la **luminosidad mínima** opcional excluye valores bajos de `max(R,G,B)`; en magenta clásico, la sensibilidad acopla intensidad de señal cromática y amplitud. Identifica el control y detector concretos antes de cambiarlo.

## Preparación y corrección

Los métodos de `preprocessing` son alternativas, no una cadena. `none` conserva la selección; `hysteresis` conserva señal seleccionada conectada a señal fuerte; `components` elimina componentes menores de 4 píxeles; `median` 3×3 puede borrar trazos finos; `closing` puede unir vecindades; `aligned_gaps` une extremos geométricamente compatibles a 2–3 px; `sauvola` aplica umbral local limitado; `ridge` intersecta la selección con crestas detectadas. Los filtros magenta no descubren colores ya rechazados por el detector. Para los límites y comportamiento de cada método, consulta la auditoría TS-002. Reducción de textura oscura no opera en magenta y puede perder líneas conectadas en tinta oscura. Pupilas circulares pueden modificar la máscara final; la preview viva de UI usa `trace` y puede no representarlas.

Pincel/goma de máscara añaden o quitan píxeles en coordenadas del original; `mask_edits` admite tamaño 1–256, hasta 2000 gestos y 200000 puntos. La UI ofrece deshacer/rehacer para ediciones. El retoque local no sustituye una decisión semántica sobre tinta y relleno. Grosor de salida, simplificación, contorno exterior y longitud mínima operan después de la selección; no recuperan píxeles ausentes y la longitud mínima puede eliminar detalles.

## Inspección, simulación y restauración

- `MagentaInspection` da `configuration`, `pixel`, `inspect`, `distribution`, `simulate`, `compare`, `mask_png` y `overlay_png`. `pixel` muestra RGBA fuente, RGB compuesto y alfa; las regiones usan `(x0,y0,x1,y1)` con límite superior exclusivo. `simulate` devuelve detector magenta puro, sin preparación ni ediciones. `compare` da recuentos, no un PNG de diferencias. `apply/restore` solo cambian la sesión en memoria; `restore` intercambia con la configuración anterior.
- `/api/mask-preview` calcula una máscara con preparación y ediciones para todos los modos. El overlay/zoom de UI permite comparación visual; no hay comparador A/B de producto. Conserva explícitamente cada PNG y su configuración si necesitas comparar.
- Los controles de UI pueden estar pendientes mientras las capas muestran la última generación. Antes de usar una máscara como prueba final, comprueba fuente, ajustes efectivos, edición, preparación y estado aplicado. Volver a poner un control no cambia retroactivamente la capa ya generada.

## Exportación y obsolescencia (TS-072)

`POST /api/masks` recibe `file` y la configuración efectiva completa: `threshold`, `ink_mode`, `magenta_sensitivity`, `neutral_sensitivity`, `preprocessing`, `suppress_dark_texture`, `pupils`, `magenta_detector`, `magenta_amplitude`, `magenta_minimum`, `magenta_luminance`, `mask_edits` y opcionalmente `ink_source`. No modifica el proyecto. Cada llamada nueva calcula una máscara `freshness: current`; conservar el PNG no conserva su vigencia si cambian fuente, controles o ediciones. `/api/convert` y `/api/jobs/{id}` entregan `mask_preview_png`, `mask_detector_png`, `mask_configuration` y `mask_availability` asociados a la generación.

`structural_effective` es la matriz que recibió el trazador después de preparación y ediciones; `detector_original` es la selección previa. PNG `L`, dimensiones del original, 0=tinta y 255=fondo, sin remuestreo. En el menú Exportar, ambas descargas son instantáneas de la **última generación**. Al cambiar opciones o ediciones la UI marca `freshness: stale` para ambas y conserva `status: original` para la del detector. Regenera capas para exportar una nueva instantánea aplicada. `silhouette` y `chromatic_cleanup_effective` se declaran `unavailable`; no las derives de la capa de color ni de diferencias RGB. No existe mapa de confianza exportable.
