# Contrato de aceptación de producciones de TrazoStudio

**Fuente canónica de criterios de entrega artística. Decisión del Owner, 6 de diciembre de 2026.** Se aplica por encargo y por formato solicitado. El [procedimiento autónomo](produccion-autonoma.md) establece la secuencia de trabajo; la [política de tinta](politica-modalidades-tinta.md) establece la preferencia cromática; los skills enseñan el uso profesional de las herramientas. Este contrato determina qué debe comprobarse antes de presentar el resultado como satisfactorio. No crea un validador nuevo ni altera el producto.

## Aplicación y dictamen

Al iniciar el encargo, identificar contenido, estilo, complejidad, modalidad de tinta, formato, duración y demás requisitos expresos. Estos prevalecen sobre preferencias predeterminadas, salvo protecciones estructurales e integridad. Aplicar solo las filas pertinentes: un PNG aislado no exige proyecto, extracción ni vídeo; un SVG exige las comprobaciones vectoriales pertinentes; un vídeo exige además las audiovisuales. La compactación adaptativa es obligatoria para producciones vectoriales realizadas por IA según el procedimiento vigente, salvo excepción expresa del Owner; no se impone automáticamente al usuario humano.

Para cada criterio aplicable registrar uno de estos estados, con evidencia o límite concreto:

| Estado | Significado |
| --- | --- |
| `PASS` | Comprobación realizada y requisito satisfecho en el alcance observado. |
| `FAIL` | Incumplimiento confirmado. Corregir y volver a comprobar antes de declarar entrega satisfactoria. |
| `NOT_APPLICABLE` | El encargo no requiere esa propiedad o formato. |
| `NOT_VERIFIED` | Comprobación no realizada o evidencia insuficiente; nunca equivale a `PASS`. |

El operador humano o IA emite el juicio artístico y justifica las excepciones narrativas o las advertencias aceptadas. Los validadores deterministas aportan pruebas técnicas limitadas a su contrato: un `PASS` técnico no certifica por sí solo personalidad, composición o continuidad perceptiva. Si una limitación del producto impide corregir un defecto, declararlo junto a la entrega y no presentar conformidad plena. Conservar los `FAIL` literales de validadores de otra fase; explicar su alcance sin convertirlos en `PASS`.

## A. Imagen maestra y calidad artística

- La imagen corresponde al encargo, estilo y complejidad solicitados. Composición, encuadre, márgenes y personalidad son adecuados para el destino.
- En **Doodle avanzado**, aplicar la [decisión artística canónica](closures/ADVANCED-DOODLE-STROKE-HIERARCHY-001/DECISION.md): calidad, personalidad, expresividad, originalidad y riqueza compositiva primero. Los grosores 100 % / aproximadamente 85–90 % / preferentemente ≥75 % orientan el diseño robusto, sin actuar como umbral matemático de aceptación. No empobrecer anatomía, expresión, detalles, pose ni composición para cumplir un porcentaje. Ante una excepción local artísticamente justificada, comprobar que el detalle se recupera en la máscara oficial y registrar el motivo; no rechazar una obra excelente solo por esa desviación puntual. Mantener tinta estructural visible, opaca y contrastada en negro o magenta, sin extender estas proporciones a Doodle básico u otros estilos.
- Los colores son coherentes y los rasgos relevantes se distinguen a la escala de entrega. Conservar byte a byte la imagen maestra original; identificar por separado adaptaciones del lienzo y variantes.
- **Comprobación:** inspección visual del original y del arte final a escala de uso y en detalles críticos; dimensiones, formato y huella del archivo. En Doodle avanzado, valorar primero la calidad artística, después revisar jerarquía relativa y conservación de cada detalle estructural en la máscara oficial antes de extraer. Medir grosores solo con método y evidencia adecuados; una proporción desviada sin pérdida funcional no determina `FAIL` por sí misma. `validacion-boceto` y `formatos-boceto` orientan la revisión, pero no sustituyen el juicio del operador. La calidad nativa máxima solo se afirma si el generador expuso y permitió comprobar esos controles.
- **Comprobación del prompt:** registrar la salida de `candidate_integration.py resolve` y contrastarla con las cláusulas y el `payload.prompt` admitidos por `candidate_integration.py check`: tinta negra por omisión o magenta expresa, reserva de la banda efectiva y, para Doodle avanzado, prioridad artística junto a 100 % / 85–90 % / ≥75 % como referencias preferentes con posibles excepciones justificadas. Un prompt correcto acredita la transmisión del contrato, no el grosor obtenido en el raster.

## B. Tinta y separación cromática

- Aplicar la [política de modalidades](politica-modalidades-tinta.md): negra preferente, magenta alternativa. En tinta negra, negro puro reservado a estructura; en magenta, respetar el contrato cromático activo. Rellenos, sombras y luces no deben invadir la banda real de detección de tinta.
- **Comprobación:** contrastar fuente, configuración efectiva del detector, máscara original y efectiva, SVG de tinta y capa de color. Revisar visualmente áreas oscuras, límites de tonos, pupilas y blancos interiores. El detector efectivo determina el conflicto; no fijar umbrales cromáticos arbitrarios.

## C. Máscara estructural, antes de extraer

- Conservar siluetas, contornos secundarios, trazos finos relevantes, continuidad y huecos estructurales. Identificar y corregir antes de la extracción cualquier relleno capturado como tinta, especialmente los negros o casi negros en modalidad negra; no aceptar una máscara que conserve la silueta a costa de perder detalles estructurales finos. Una figura reconocible en conjunto no compensa la pérdida de un detalle estructural importante.
- **Comprobación:** preview y overlay oficiales de Studio, con original al lado; inspección de regiones críticas y, cuando aporte evidencia, PNG `structural_effective` vigente de TS-072. Distinguir la máscara original del detector de la efectiva tras ajustes. Una instantánea `stale` no acredita el estado actual. Si falla, calibrar o editar con controles oficiales, corregir color o regenerar la fuente dentro del presupuesto; repetir la evaluación antes de extraer. El dictamen operativo de máscara (`ACCEPTED`, `ACCEPTED_WITH_LIMITATIONS`, `REJECTED`, `INDETERMINATE`) es distinto de los cuatro estados de este contrato.

## D. Recorridos, compactación y correspondencia

- Extraer con herramientas oficiales y conservar integridad de recorridos. Tras organización y acabado opcional, evaluar la compactación adaptativa en toda producción vectorial IA. Comparar estados calculados, geometría, máscara, diferencias y apariencia; elegir profesionalmente un estado, incluso el estado 0 si ninguna mejora es satisfactoria. Conservar recorridos `REJECTED` y sin cambio; no aceptar modificaciones estructurales inadmisibles.
- **Comprobación:** recibos y validación específica de `StudioEditor.compaction`, vistas oficiales, referencia R0, proyecto guardado y reabierto y cotejo de IDs, orden, geometría, grosor y color entre proyecto y SVG exportado. `trazos-deterministas validate` comprueba su propio contrato de organización D0/Df; puede informar `FAIL` literal ante la compactación intencional y sus metadatos. Registrar ese resultado y la evidencia específica, sin reinterpretarlo.

## E. Organización narrativa

- En composiciones con varios personajes u objetos, establecer un orden coherente y completar cada elemento semántico antes de comenzar otro, salvo decisión narrativa justificada. Evitar fragmentos anticipados, detalles tardíos del elemento anterior y desplazamientos innecesarios de la mano. No fijar universalmente qué personaje debe ir primero.
- **Comprobación:** inspector de IDs reales, zonas, grupos y pasadas; simulación y reproducción oficiales; fotograma inmediatamente anterior y posterior a cada frontera narrativa. El validador determinista puede certificar asignación, orden e invariantes documentales; la comprensión por el espectador requiere revisión visual.

## F. Audiovisual, solo si se solicita vídeo

- Para nuevas producciones humanas o IA con vídeo, usar las preferencias aprobadas por el Owner: **0,5 s de resultado completo al inicio, 30 FPS y 2 s de resultado final mantenido**. La apertura y el mantenimiento no muestran la mano y se suman a la duración de animación; la apertura corta directamente al comienzo del dibujo. Todos los valores son configurables y una instrucción temporal expresa del encargo prevalece. Preservar configuraciones explícitas y semántica de propiedades ausentes de proyectos históricos. Verificar tamaño proporcional de la mano respecto a composición y resolución, y coincidencia de su punta con el recorrido. No cambiar por esta decisión la duración predeterminada del revelado cromático.
- **Comprobación:** `StudioEditor.playbackSettings`, `animationFrames` y `professionalVideo` exponen configuración y plan temporal; comprobar primeros y últimos fotogramas, las fronteras narrativas y fotogramas reales decodificados del MP4. Usar metadatos y decodificación completa para resolución, duración, FPS e integridad. La presencia de mano o un ajuste de tamaño no demuestran por sí solos escala o alineación correctas: requieren inspección visual de fotogramas y movimiento.
- **Presupuesto temporal:** a 30 FPS, la apertura predeterminada ocupa 15 fotogramas y el mantenimiento 60. Declarar por separado duración de animación y duración total solicitada y efectiva. La aprobación de estas preferencias por el Owner no constituye aceptación visual definitiva de TS-005/006/076.

## G. Entrega y trazabilidad

- Entregar únicamente los formatos solicitados, íntegros y correspondientes a la misma versión final. Cuando se requiera proyecto, guardarlo y **reabrirlo realmente**; comprobar la correspondencia con SVG, raster o vídeo exportados según aplique. Declarar defectos conocidos y límites pendientes.
- **Comprobación:** existencia, tipo, dimensiones, huellas cuando se copian archivos, reapertura, comparación con el proyecto y decodificación del vídeo. Registrar de forma compacta decisiones y evidencia en el expediente de producción; usar [TS-073](templates/TRAZOSTUDIO-PRODUCTION-LOG.md) cuando corresponda documentación técnica, sin añadir un informe técnico a una entrega exclusivamente artística.

## Mecanismos existentes y límites de cobertura

| Área | Mecanismo reutilizable | Límite que exige juicio o trabajo posterior |
| --- | --- | --- |
| Imagen y tinta | `validacion-boceto`, contratos de modos, preview y detectores de Studio | La conformidad artística y la separación efectiva dependen de la fuente y configuración reales. Los contratos candidatos actuales se centran en magenta; la nueva preferencia negra se declara en la política de producto. |
| Máscara | Preview/overlay y edición oficiales; TS-072 exporta `detector_original` y `structural_effective` con frescura y configuración | No hay mapa de confianza ni máscaras independientes de silueta/limpieza; una cifra global no detecta por sí sola la pérdida de un detalle. |
| Organización y geometría | `StudioEditor.organization`, inspector, `trazos-deterministas validate`, `StudioEditor.compaction` y sus diagnósticos visuales/estructurales | El validador D0/Df no certifica la equivalencia de una compactación; el verificador de topología de curvas puede quedar `INDETERMINATE`. |
| Secuencia y vídeo | Evaluador temporal, captura de fotogramas, TS-005/006 y exportador MP4 profesional; `ffprobe`/decodificación del archivo entregado | La naturalidad, escala y alineación de la mano exigen revisión visual por producción. La validación final de TS-006/076 y reservas MP4 de TS-032 siguen abiertas. |
| Persistencia y entrega | Guardar/abrir proyecto, cotejar exportaciones y huellas; `validacion-secuencia` | El éxito en un caso no acredita todas las versiones históricas ni aceptación artística del Owner. |

Esta tabla describe capacidades existentes, no una certificación universal. Las reservas y decisiones de producto se siguen en el [backlog maestro](roadmap/TRAZOSTUDIO-MASTER-TODO.md).
