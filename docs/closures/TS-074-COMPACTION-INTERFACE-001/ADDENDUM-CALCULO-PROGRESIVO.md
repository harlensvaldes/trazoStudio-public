# TS-074 — Cálculo progresivo y elección de alternativa

**Estado posterior:** el Owner probó y aceptó el rediseño funcional y ergonómico. El procedimiento vigente para IA quedó consolidado en [optimizacion-geometrica 0.2.0-rc.3](../TS-003-TS-074-PROGRESSIVE-COMPACTION-SKILL-001/RESULTS.md); las reservas de aceptación indicadas abajo describen el momento de esta implementación.

**Decisión del Owner, 6 de diciembre de 2026.** El flujo principal de «Simular una pasada» se sustituyó por «Calcular optimizaciones». La aceptación artística y ergonómica final corresponde al Owner. No se modificaron el ajustador matemático, las protecciones, los verificadores, los valores predeterminados ni la versión del skill. Sin commit ni push.

## Funcionamiento

La fachada compartida [`StudioEditor.compaction`](../../../studio/static/structured-compaction.js) establece R0 y conserva una copia del documento activo como estado inicial. Ejecuta la misma simulación oficial sobre copias sucesivas, una pasada cada vez, e incorpora los candidatos `COMPACTED` e `INDETERMINATE` que reducen segmentos. Los `REJECTED` y los recorridos sin cambio conservan su geometría. Cada salto usa el verificador estructural existente; desde la segunda pasada también verifica la consolidación directa del estado frente al documento activo. Un bloqueo impide incorporar ese estado. La reducción estricta y las huellas repetidas sirven para detectar falta de convergencia; el agotamiento de candidatos es la salida normal. El cálculo no llama a `EditorDocument.commit`.

Cada estado conserva geometría provisional, métricas, advertencias acumuladas, diagnóstico de máscara y recursos visuales. `calculate(request, {onProgress, signal})`, `calculationStatus()`, `cancelCalculation()`, `listStates()`, `getState(index, compareWith)`, `compareStates(from, to)`, `selectState(index)`, `applySelectedState(...)` y `discardAlternatives()` quedan anunciados en `getCapabilities()`. La simulación y aplicación de una sola pasada siguen disponibles para compatibilidad. La GUI usa esos mismos métodos.

El [panel](../../../studio/static/compaction-ui.js) muestra progreso y cancelación, y ofrece un slider discreto sin números sobre la escala. Navegar solo consulta estados calculados; no invoca el ajustador. La comparación puede usar R0, el estado inicial u otro intermedio. Nodos, color, máscara y diagnósticos se actualizan para el estado visible. Al terminar se muestra el estado inicial; ninguna alternativa queda preseleccionada como recomendación. Las advertencias acumuladas requieren aceptación explícita. Al aplicar, se verifica nuevamente el subconjunto elegido y se realiza una única transacción reversible. El estilo usa los tokens existentes en [`compaction-ui.css`](../../../studio/static/compaction-ui.css).

## Comprobaciones

| Caso | Resultado |
|---|---|
| Pulpo relojero, copia tras primera pasada, 2,0 px | Documento activo: 3404 segmentos durante todo el cálculo. Estados provisionales: 3404 → 3320 → 3302 → 3300. La siguiente pasada agotó propuestas. |
| Slider y comparación | Cambio 3300 → 3320 inmediato, sin nuevas solicitudes a `/api/compaction`; comparación con R0 y estado inicial. |
| Elección intermedia | Se eligió 3320, se aceptaron advertencias y la GUI aplicó 3404 → 3320 con una entrada de historial. Deshacer devolvió 3404. |
| Fachada programática | Siete pruebas focalizadas cubren selección intermedia, no mutación durante el cálculo, cancelación, exclusión de `REJECTED`, bloqueo estructural de consolidación y compatibilidad del contrato anterior. |

`node --check` de ambos módulos JS, las siete pruebas focalizadas y `git diff --check` terminaron sin errores. La sesión de navegador no registró errores de consola. La revisión visual se hizo a 1600 × 900 en tema claro y oscuro; a 390 × 844 se comprobó que no hay desbordamiento horizontal.

Capturas auténticas: [progreso y cancelación](../../../output/playwright/TS-074-COMPACTION-UI/progressive/03-progreso.png), [estado inicial sin aplicación automática](../../../output/playwright/TS-074-COMPACTION-UI/progressive/08-seleccion-inicial.png), [alternativa intermedia con nodos](../../../output/playwright/TS-074-COMPACTION-UI/progressive/05-intermedia-nodos.png), [comparación cromática con el estado inicial](../../../output/playwright/TS-074-COMPACTION-UI/progressive/06-intermedia-color.png), [superposición](../../../output/playwright/TS-074-COMPACTION-UI/progressive/10-superposicion.png), [diagnóstico de la pasada](../../../output/playwright/TS-074-COMPACTION-UI/progressive/07-diagnostico.png) y [tema oscuro](../../../output/playwright/TS-074-COMPACTION-UI/progressive/09-tema-oscuro.png). Las pruebas se ejecutaron sobre una copia `.trazo`; los archivos de producción originales permanecieron intactos.

## Límites

Los estados provisionales viven en la sesión de Studio y se descartan al cambiar el documento, restaurar, deshacer/rehacer, iniciar otro cálculo o cerrar la página. El proyecto persistido contiene únicamente la geometría elegida después de aplicar. Las representaciones raster mantienen el límite preexistente de 16 millones de píxeles. La aplicación final puede descubrir una advertencia o un bloqueo al verificar nuevamente el subconjunto; en ese caso conserva el documento. Una cancelación conserva los estados ya completados para inspección.

A 390 px, el panel no desborda horizontalmente, pero la disposición general de Studio apila el inspector por debajo del lienzo y exige desplazarse hasta él; esa limitación del espacio de trabajo pertenece a [TS-075](../TS-075-STUDIO-UX-DIRECTION-001/PROPOSAL.md).

En el momento de esta implementación, el skill `optimizacion-geometrica 0.2.0-rc.2` aún describía el procedimiento manual compatible. Esa reserva quedó resuelta por la [consolidación rc.3](../TS-003-TS-074-PROGRESSIVE-COMPACTION-SKILL-001/RESULTS.md), que actualizó la guía y los pines de fuentes. El presente expediente conserva las comprobaciones y límites observados antes de dicha consolidación.

## Comparación mediante cortinilla

La tercera modalidad **Cortinilla** es ahora la vista inicial de comparación. Referencia y alternativa usan el mismo espacio de coordenadas y el mismo zoom y desplazamiento. La referencia aparece a la izquierda y el estado elegido a la derecha de una línea vertical arrastrable con asa; la línea llega a ambos extremos del visor. Las capas de nodos, color y diagnóstico se controlan por separado y se recortan junto a su geometría. Mover la línea cambia únicamente el recorte de las imágenes ya calculadas. El slider de estados conserva su propia posición. **Lado a lado** y **Superposición** siguen disponibles.

La interfaz oficial `StudioEditor.compaction.renderCurtain({fromIndex, toIndex, position, region, showNodes, showColor, diagnostic})` devuelve una representación SVG auténtica en `visuals.curtain`, junto con métricas, advertencias y huellas. `fromIndex: -1` identifica R0; los demás índices identifican estados calculados. `position` va de 0 a 1 dentro de `region`, cuyas coordenadas se expresan en píxeles de la imagen procesada; si se omite, se usa todo el lienzo. El SVG reutiliza los recursos del renderizador de estados y recorta ambos lados sin invocar otra pasada ni modificar el documento. `getCapabilities()` anuncia la modalidad y sus parámetros.

En una copia del proyecto del pulpo relojero se volvieron a calcular los estados 3404 → 3320 → 3302 → 3300 a 2,0 px. La GUI abrió **Cortinilla** por defecto y mostró R0 frente al último estado con color. Se comprobó el arrastre hasta los extremos 0 % y 100 %, el control por teclado, el zoom idéntico en ambas capas y la independencia del slider de estados. Cambiar a **Lado a lado** y **Superposición** y regresar conservó la posición de la cortinilla. Durante navegación, arrastre y zoom no hubo solicitudes a `/api/compaction` ni cambio de huella del documento. La API devolvió y el navegador decodificó un recorte de 800 × 500 px con color y máscara; la prueba focalizada de Node verifica límites, coordenadas, recursos y no mutación. `node --test tests/test_structured_compaction.cjs`: 8/8 correctas; `node --check` de los dos módulos JS: correcto.

Evidencia visual auténtica: [cortinilla completa al 50 %](../../../output/playwright/TS-074-COMPACTION-UI/curtain/cortinilla-pulpo-50.png), [nodos y máscara](../../../output/playwright/TS-074-COMPACTION-UI/curtain/cortinilla-nodos-mascara.png) y [recorte renderizado por la API](../../../output/playwright/TS-074-COMPACTION-UI/curtain/cortinilla-api-roi.png). La prueba se hizo sobre una copia `.trazo`; no se aplicó ningún estado.

## Archivos de esta actualización

- Runtime y pruebas: [`structured-compaction.js`](../../../studio/static/structured-compaction.js), [`compaction-ui.js`](../../../studio/static/compaction-ui.js), [`compaction-ui.css`](../../../studio/static/compaction-ui.css), [`test_structured_compaction.cjs`](../../../tests/test_structured_compaction.cjs).
- Integración y seguimiento: [`AGENTS.md`](../../../AGENTS.md), [`produccion-autonoma.md`](../../produccion-autonoma.md), [`guia-studio.md`](../../guia-studio.md), [backlog maestro](../../roadmap/TRAZOSTUDIO-MASTER-TODO.md) y el [expediente anterior](RESULTS.md).
