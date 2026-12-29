# Contrato compartido de referencias de compactación · TS-079

## Invariantes

`editor.compaction` es una **referencia activa R0**, no una copia mutable del dibujo actual. Incluye dimensiones, huella inicial, geometría y grosor de cada ID, huella de máscara, parámetros y `appliedPasses` Rn. La validación oficial exige que la cantidad e identidad de esos IDs correspondan al `EditorDocument` activo. La restauración oficial solo admite el `d` de R0 o de pasadas registradas, y rechaza grosor diferente. La comparación raster usa R0, documento vigente, candidato y máscara; cambiar grosor o máscara altera ese significado aunque los IDs permanezcan.

Una edición semántica que conserva IDs, `d`, grosor y `maskEdits` puede mantener R0. Una inversión cambia `d`; la eliminación/fusión cambia cardinalidad e IDs; el grosor modifica cobertura; la máscara cambia la referencia raster. En estos casos se archiva **la referencia completa anterior** en `editor.compactionArchive` y se elimina solo su condición activa. No se altera R0 para simular una continuidad falsa. El documento reparado retiene las optimizaciones aplicadas. El archivo histórico no participa en cálculos posteriores ni restaura automáticamente trazos suprimidos.

| Operación | Plan de referencia | Historial |
| --- | --- | --- |
| Reordenar/organizar sin cambiar tinta | `preserve` | Documento y R0 continúan |
| Invertir, eliminar o fusionar | `archive` si hay R0 activo | Un commit; R0 pasa íntegro al archivo |
| Cambiar grosor (H1 o Studio) | `archive` si hay R0 activo | Un commit; motivo `stroke_width_changed` |
| Modificar máscara | `archive` si hay R0 activo | Un commit; motivo `mask_changed` |
| Pasada oficial de compactación | `preserve` | R0 sigue activo; el servicio agrega Rn |
| Solicitud inválida, obsoleta o rechazada | Ninguno | Sin commit ni cambios de referencia |

`CompactionReferenceCoherence.impact` detecta por ID modificaciones de `d` y grosor, IDs añadidos/suprimidos y cambios en `maskEdits`. `plan` se ejecuta en simulación. `commit` valida la referencia que se archivará **antes** de llamar a `EditorDocument.commit`; al aceptar, adjunta el snapshot anterior a la única entrada de historial y actualiza la referencia en la misma llamada sincrónica. Undo/redo mueven el documento mediante el historial oficial y restauran el snapshot de referencia correspondiente. La referencia activa y el archivo se serializan en `.trazo`; el historial no.

La referencia histórica preserva `initialFingerprint`, `maskSha256`, `strokes`, `appliedPasses`, parámetros y advertencias originales. El archivo se valida al abrir y se limita a 1000 entradas; alcanzado ese límite, una nueva invalidación se rechaza antes del commit. No se recalculan métricas históricas. La referencia nueva se crea solo cuando el usuario inicia otra simulación de compactación desde el dibujo reparado. Entonces R0 corresponde a **ese** documento y tiene ID propio; no reescribe el R0 archivado ni requiere «Actualizar trazado».

## Superficies

Studio y Headless usan el mismo módulo y los mismos servicios oficiales de organización. `StudioEditor.organization` devuelve `referencePlan` en simulaciones y `reference` en recibos; `StudioEditor.compaction.status()` expone la referencia activa y un resumen de archivadas. Headless expone esos campos en sus respuestas tipadas y, en `GET /state`, `compaction_reference_id` y `compaction_archived_count`. El cambio de grosor H1 comparte el coordinador y devuelve el estado en su recibo. El formato `.trazo` añade `editor.compactionArchive` solo cuando contiene referencias; los proyectos anteriores permanecen legibles.

La comparación geométrica y de cobertura previa a aplicar una reparación sigue perteneciendo a los servicios oficiales. Archivar R0 resuelve coherencia **documental**, no certifica el aspecto artístico ni el raster del resultado. Si la fachada rechaza la operación por sus protecciones, la referencia tampoco cambia. El render visual programático oficial queda para H3.
