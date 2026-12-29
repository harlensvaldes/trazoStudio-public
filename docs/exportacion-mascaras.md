# Exportación de máscaras de TrazoStudio

La exportación conserva matrices PNG `L` con los píxeles originales del lienzo. La convención es **0 = tinta seleccionada (negro), 255 = fondo (blanco)**. No se escala, interpola ni suaviza durante la exportación.

## Desde Studio

Genera las capas con los ajustes y las correcciones manuales que quieras aplicar. En la lista de descargas de la exportación aparecen:

- **Máscara estructural efectiva**: instantánea exacta que recibió el trazador después de preparación, tratamiento de pupilas, reducción de textura y ediciones manuales.
- **Máscara original del detector**: selección inicial de `PreparedImage.mask`, antes de esas operaciones posteriores.

Ambas incluyen dimensiones del lienzo. El nombre del archivo conserva el tipo. Los botones exportan instantáneas de la última generación; si después cambias la configuración o editas la máscara, vuelve a generar las capas para obtener una nueva instantánea. Descargar no cambia el proyecto.

La UI indica que silueta y limpieza cromática no están disponibles como máscaras independientes: el motor no conserva esas matrices como salidas exportables.

## Acceso programático

`POST /api/masks` acepta `multipart/form-data`: `file` y la misma configuración efectiva de máscara que utiliza el operador (`threshold`, `ink_mode`, `magenta_sensitivity`, `neutral_sensitivity`, `preprocessing`, `suppress_dark_texture`, `pupils`, `magenta_detector`, `magenta_amplitude`, `magenta_minimum`, `magenta_luminance`, `mask_edits` y opcionalmente `ink_source`). Devuelve `width`, `height` y `masks`; cada tipo disponible incluye `available`, `status`, `freshness`, `format`, dimensiones, polaridad, etapa, configuración y PNG Base64. Los tipos no disponibles incluyen una razón explícita.

Ejemplo:

```bash
curl -X POST http://127.0.0.1:8000/api/masks \
  -F file=@boceto.png \
  -F ink_mode=magenta \
  -F magenta_sensitivity=50 \
  -F magenta_detector=classic \
  -F preprocessing=none \
  -F pupils=trace \
  -F mask_edits='[]'
```

El endpoint calcula las máscaras con los valores que recibe y no modifica el proyecto. Para conservar una generación ya realizada sin recalcularla, consume `mask_preview_png`, `mask_detector_png`, `mask_configuration` y `mask_availability` devueltos por `/api/convert` o `/api/jobs/{id}`. En esa ruta la configuración acompaña a las mismas matrices generadas.

No se deben sustituir valores efectivos por defaults al pedir la máscara: el motor reproducirá exactamente los campos recibidos, pero no puede inferir ajustes que el cliente omita. Las ediciones manuales viajan en `mask_edits`.

## Disponibilidad

| Tipo | Estado | Significado |
| --- | --- | --- |
| `structural_effective` | `current` | Matriz efectiva para la extracción calculada con la configuración de esta solicitud. |
| `detector_original` | `original` | Selección original anterior a preprocesamiento y ediciones. |
| `silhouette` | `unavailable` | El motor no conserva una máscara independiente de silueta para esta operación. |
| `chromatic_cleanup_effective` | `unavailable` | El motor no conserva una matriz independiente con ese significado. |

La UI marca como obsoletas las instantáneas al cambiar opciones de máscara o ediciones manuales; el tipo de la máscara original se conserva y `freshness` pasa a `stale`. Cada respuesta nueva de `/api/masks` parte con `freshness: current`; un consumidor debe tratar un resultado guardado como obsoleto si sus ajustes fuente han cambiado. La exportación no crea mapas de confianza ni deriva máscaras de otros PNG.
