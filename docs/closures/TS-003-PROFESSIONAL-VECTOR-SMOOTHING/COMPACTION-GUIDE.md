# TS-003 — Compactación adaptativa en Studio

## Uso en la interfaz

1. Abrir un proyecto `.trazo` con recorridos y entrar en **Trazos**.
2. **Todo el dibujo** viene elegido por defecto. Para limitar el trabajo, selecciona recorridos con la herramienta normal o el lazo y cambia a **Solo trazos seleccionados en el editor**. La fachada también admite zona, grupo y pasada semántica.
3. Elegir la tolerancia de ajuste en píxeles de la imagen procesada (0,10–2,00; inicial 0,60). Es un parámetro de propuesta; la desviación medida se muestra aparte.
4. Pulsar **Simular una pasada**. Un modal muestra la etapa activa y el tiempo transcurrido; permite cancelar. Esta operación no altera el documento, el historial ni su estado de guardado.
5. La vista inicial **Nodos antes/después** dibuja círculos azules para los nodos actuales y cuadrados naranjas para los propuestos. El recuadro del candidato muestra ambos trazos ampliados y el recuento de nodos. Pulsa un ID para inspeccionarlo. También se ofrecen R0, Rn, propuesta, superposición, máscara, diferencias absolutas/nuevas y color. En las diferencias, azul indica tinta de máscara sin cobertura; rojo, tinta adicional; verde, cobertura recuperada; gris, coincidencia. El modo «Solo región del trazo» está disponible para un candidato enfocado; las diferencias raster locales se generan para los primeros ocho candidatos con cambio y máscara verificable.
6. Usa **Marcar todos** o **Desmarcar todos**, o marca candidatos individuales. Los rechazados por guardas estructurales no se pueden aplicar. Las advertencias o la evidencia insuficiente exigen aceptación explícita. **Aplicar cambios a N trazos** abre un modal con la etapa activa, revalida el subconjunto y produce una única entrada de historial. Al terminar, desaparecen la propuesta y sus advertencias; guarda o exporta para conservar el cambio en un archivo.
7. Se puede deshacer, rehacer, descartar una propuesta o restaurar la geometría R0 mediante una nueva operación reversible. Una nueva simulación ejecuta una sola pasada adicional; nunca se inicia automáticamente.
8. Guardar y reabrir el proyecto para conservar la geometría aceptada y R0. El historial de undo/redo es temporal; no se promete que sobreviva a la reapertura.

Una máscara ausente u obsoleta deja el resultado en evaluación geométrica limitada y requiere aceptación explícita. Un PNG inválido o de dimensiones incompatibles impide aplicar la propuesta. La huella identifica la codificación PNG guardada en el proyecto; la vigencia depende además de los metadatos de TS-072 y de la configuración activa. No se reemplaza la máscara estructural por un raster generado de los vectores.

## Contrato programático

`StudioEditor.compaction` es la fachada estructurada local. `getCapabilities()` describe versión, rango y efectos. `status()` devuelve `expected:{documentId,revision,fingerprint}`, referencia R0, identidad/estado de máscara, estadísticas, selección, historial y `proposalId` activo. La selección de recorridos también está disponible a través de `StudioEditor.organization.select` y la selección habitual del editor.

```js
const tool = StudioEditor.compaction;
const first = tool.status();
const simulation = await tool.simulate({
  scope: 'selected', strokeIds: ['stroke-0054'], tolerance: 0.6
});
// simulation: proposalId, expected, reference, mask, statistics,
// strokes[{id,status,candidate_d,reasons,warnings,metrics}], visuals
const chosen = simulation.strokes.filter(row => row.status === 'COMPACTED').map(row => row.id);
const receipt = await tool.apply({
  requestId: crypto.randomUUID(), expected: simulation.expected,
  proposalId: simulation.proposalId, acceptedStrokeIds: chosen,
  acceptWarnings: false
});
```

`simulate` admite los alcances `selected`, `lasso`, `all`, `zone` (`zoneId`), `group` (`groupId`) y `pass` (`pass`), además de `options.signal` para cancelar. `simulate` y `apply` aceptan `options.onProgress(stage)` para informar etapas sin inventar porcentajes. `apply` revalida el subconjunto, la revisión, la huella y la máscara antes del único `EditorDocument.commit`. Las operaciones de restauración reciben `{requestId, expected, strokeIds}`; una lista vacía restaura todos los recorridos compatibles. `discard({proposalId})`, `undo()`, `redo()`, `serialize()`, `hydrate(data)` y `validate(data,document)` completan el contrato. `getCapabilities()` y `GET /api/compaction` facilitan discovery; los dos endpoints `/api/compaction/simulate` y `/api/compaction/verify-subset` son servicios matemáticos de la fachada, sin facultad de mutar proyectos.

R0 conserva `d` y grosor de cada recorrido, la huella de la máscara y los `d` aceptados de cada pasada en `editor.compaction` del `.trazo` cuando se ha iniciado una sesión. Los proyectos históricos que no usan esta herramienta no reciben el campo nuevo. Rn es el `EditorDocument` activo; Cn vive en memoria hasta aplicación o descarte. Los recursos binarios no se duplican en la sesión. La restauración de R0 comprueba IDs, grosores y que cada geometría solicitada sea un estado conocido de la compactación; ante una edición posterior ajena a ella, informa un conflicto sin sobrescribirla.

## Medición y límites

El núcleo `svg_generator.compaction` remuestrea la geometría SVG existente, reutiliza `adaptive_fit`/`adaptive_verify` y conserva extremos, cierres y esquinas. Solo propone un `d` con menos segmentos. Un recorrido sin reducción útil queda byte a byte igual. Las propuestas se miden contra Rn y R0; las uniones y cruces exactos línea/línea nuevos se bloquean. Cuando intervienen curvas en vecinos, la topología continua queda `INDETERMINATE` y se presenta explícitamente. Los arcos `A` permanecen sin cambio en esta implementación.

La comparación de máscara usa el PNG estructural efectivo de TS-072, decodificado por el navegador y comprobado como imagen opaca binaria de tinta negra y fondo blanco, y Canvas 2D para rasterizar recorridos con caps y joins redondos. Se mide a resolución nativa; el umbral para la cobertura alfa del vector es 128. Se informan píxeles cubiertos, no cubiertos, añadidos, perdidos, recuperados, IoU, cobertura, precisión y regiones de pérdida en celdas de 64 px. La comparación aislada de cada candidato distingue su pérdida local de la pérdida ocultada por vecinos. Al aplicar un subconjunto se repite la verificación conjunta y se exige aceptación explícita ante pérdida nueva de cobertura o tinta nueva fuera de máscara. Estas medidas raster son discretas y no sustituyen una prueba de equivalencia continua, ni una evaluación visual de la capa cromática. El límite de evaluación raster interactiva es 16 millones de píxeles; fuera de él la evaluación queda indeterminada. El raster de lienzo completo es síncrono y puede tardar en proyectos grandes; la cancelación interrumpe el ajuste de red y los pasos posteriores, no una rasterización ya iniciada.

La protección documental compara todos los campos salvo `d` de los IDs autorizados. Se recalculan SVG renderizado, longitudes y programación temporal a partir del documento aceptado. El contrato de integridad del organizador semántico no se altera. `classic` sigue siendo el algoritmo predeterminado de extracción y `adaptive_bezier` continúa como opción experimental independiente.
