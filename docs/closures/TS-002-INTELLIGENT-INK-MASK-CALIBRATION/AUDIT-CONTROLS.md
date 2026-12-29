# TS-002 — Auditoría focalizada de controles y acceso

5 de diciembre de 2026, Europe/Paris. Lectura del runtime local y pruebas del coordinador. Sin modificaciones de producto. El grafo MCP no devolvió `get_architecture(project="trazoStudio")` durante el intento acotado y se canceló; se recurrió a búsquedas y lecturas focalizadas. No se afirma que el índice esté actualizado ni que el proyecto no esté indexado.

## Qué hace cada control

Fuente común: [selección de tinta](../../../svg_generator/image.py), [validación de opciones](../../../svg_generator/models.py), [presets de UI](../../../studio/static/stroke-presets.js). Sea `x=R−G`, `y=B−G`, con RGB visible compuesto sobre blanco y alfa >0.

| Control real | Efecto y límites operativos |
| --- | --- |
| Magenta clásico, sensibilidad 0–100; inicial 50 | Exige ambos oponentes ≥mínimo y razón mutua ≥r. A 50: mínimo 20, r=0,30. A 65: mínimo 15,8, r=0,255. Subir sensibilidad amplía simultáneamente señal débil y matices; no equivale solo a recuperar bordes. No separa relleno e ink del mismo color. |
| V2, amplitud 0–60°, mínimo 0–255; inicial ±15°/20 | `q=1−amplitud/60`; exige x,y≥mínimo, y≥qx, x≥qy y señal cromática positiva. Amplitud mayor admite rojos/violetas más desviados. Mínimo menor admite señales débiles. Los iniciales son exploratorios. **V2 a 42°/20 reproduce algebraicamente el cono clásico a 50**; cambiar a V2 15° no es una comparación equivalente. No se recomienda 42° por esa identidad sin necesidad artística. |
| Luminosidad mínima V2 opcional, 0–255; desactivada | Exige `max(R,G,B)≥valor`. Es máximo de canales, no luminancia perceptual ni saturación. Subirlo puede excluir tinta oscura; no recupera remates pálidos por sí mismo. |
| Todos los tonos oscuros (`all`) | Luminancia RGB 0,299/0,587/0,114, redondeada a uint8, ≤umbral, <255 y visible. Puede incluir rojo/marrón oscuros. |
| Negro/gris (`neutral`), sensibilidad 0–100; inicial 50 | Añade dispersión RGB estrictamente menor que `10+0,5*s`: a 50 es <35. Subirla admite más matiz cromático; **el umbral separado controla claridad**. Rellenos negros siguen siendo ambiguos. |
| Umbral manual 0–255 o automático | Mayor valor admite tonos más claros. Auto usa Otsu y refinamiento de núcleo oscuro, dependiente de la imagen. No actúa en selección magenta; su 127 interno es soporte de preprocesamiento, no un umbral cromático oculto. |
| Grosor de salida, contorno exterior, simplificación, longitud mínima | Operan después de seleccionar tinta. No recuperan píxeles ausentes. Longitud mínima puede eliminar detalles legítimos; el preset «Líneas finas» también cambia modo y umbral. No aplicarlo a ciegas sobre una fuente magenta. |

El preset inicial de UI es negro/gris, umbral 90 manual, sensibilidad 50 y simplificación 3. Los defaults de `TraceOptions` son `all`, umbral automático y simplificación 0,65. Las producciones magenta leídas conservan clásico 50. No confundir estos tres puntos de partida. La composición sobre blanco reduce x,y proporcionalmente al alfa; RGB fuente y compuesto no son intercambiables.

## Preprocesamiento y edición

[`preprocess_stroke_mask`](../../../svg_generator/preprocessing.py) ofrece alternativas, no una cadena acumulativa. Para magenta convierte la máscara ya seleccionada en gris 0/255; esos filtros no encuentran colores de tinta que el detector haya rechazado. Para negro/gris se parte de luminancia y selección; su soporte neutral usa <35 fijo en ciertas ramas, que puede diferir de una sensibilidad neutral personalizada.

| Método | Comportamiento que debe conocer el operador |
| --- | --- |
| none | Conserva selección. Es el usado en las comparaciones de calibración. |
| hysteresis | Conserva candidatos seleccionados conectados a señal fuerte; intersección con selección previa, no recuperación exterior. |
| components | Retira componentes de menos de cuatro píxeles, incluidos posibles puntos artísticos. |
| median | Mediana 3×3; puede borrar líneas estrechas y unir vecindades. |
| closing | Añade cierre con cruz de un píxel dentro del soporte visible; puede crear uniones. |
| aligned_gaps | Une extremos mutuamente compatibles; distancia entre extremos 2–3 px (huecos de 1–2 px), no criterio semántico. |
| sauvola | Umbral local de ventana 31 y k=0,2, limitado por el umbral; no es una ampliación universal de sensibilidad. |
| ridge | Interseca selección con Meijering, escalas 1/2 y score≥0,1. Límite de cuatro millones de píxeles; no es mapa de confianza artística. |
| Reducción de textura oscura | Reconstruye interiores grises amplios y los excluye del trazado; puede perder líneas conectadas. UI desactivada y rama inoperante en magenta. |
| Pupilas circulares | Reconstrucción opcional posterior; afecta máscara y añade recorridos de pupila. La preview viva de UI fuerza `trace`, por lo que no siempre muestra la máscara final de este modo. |

[`apply_mask_edits`](../../../svg_generator/mask_edits.py) acepta añadir/quitar con coordenadas de píxel fuente, pincel 1–256, hasta 2000 gestos/200000 puntos. La UI tiene pincel/goma y deshacer/rehacer. Es una corrección autorizada con significado artístico, no una segmentación automática. No se editaron las máscaras de producción en esta auditoría. Una sonda en memoria añade tinta sobre fondo blanco para demostrar la separación de etapas; se conserva como sonda, nunca como mejora del dibujo.

## Acceso disponible y fricción real

| Operación solicitada | Disponible actualmente | Dificultad / necesidad mínima |
| --- | --- | --- |
| Leer configuración | DOM y opciones de proyecto; `readProjectControls`, `StrokePresets.strokeRequestValues`; Python `configuration()` | No hay fachada de calibración versionada que reúna controles actuales, aplicados y pendientes. El estado organizativo no sustituye las opciones de detección. |
| Píxel / región / distribución | `MagentaInspection.pixel`, `inspect`, `distribution`; RGB fuente, compuesto y alfa | Reutilizables también para consultar fuentes negras; `simulate` solo magenta. No hay cuentagotas numérico específico en esta UI. |
| Simular | `MagentaInspection.simulate`; HTTP `/api/mask-preview` para todos los modos | El primero entrega detector puro; el segundo admite preparación/ediciones/pupilas. La UI pide base con `trace`, después aplica los gestos localmente. |
| Comparar / overlay | Python `compare` y `overlay_png`; UI Superponer original/opacidad/zoom | `compare` devuelve recuentos, no PNG de diferencias. No se encontró comparador UI A/B de configuraciones. Las láminas de este expediente son evidencia auxiliar, no una herramienta de producto añadida. |
| Aplicar / restaurar | UI controles y Generar capas; historial de ediciones/versiones; Python `apply/restore` | Python solo memoria y un estado anterior intercambiable. No aplica al documento UI. Restaurar controles requiere conservarlos y volver a generar si ya se aplicaron; no asumir que Undo cubre cualquier control de formulario. |
| Leer extracción y color | Resultado SVG/PNG, máscara, paths, warnings y tiempos; Studio con capas y exportadores existentes | Las salidas pueden corresponder a una configuración anterior mientras hay cambios pendientes. Antes de decidir, comprobar preparación, fuente cromática/original y estado aplicado. |

Evidencia operativa: [UI clásico→V2→clásico](../../../artifacts/evidence/TS-002/ui-audit.json), tres HTTP 200, hash PNG restaurado y serialización del editor iguales; cero errores JS. Se usó una pestaña aislada y una fuente nueva, sin regenerar ni guardar proyectos históricos. No certifica persistencia. Las once configuraciones evaluadas sin preparación/ediciones coinciden exactamente entre selección pura y preview oficial; siete simulaciones magenta coinciden además con `MagentaInspection`. En las siete extracciones realizadas, el PNG capturado por `_convert` coincide con su preview correspondiente. [Sondas de etapas](../../../artifacts/evidence/TS-002/stage-probes.json) muestran que esa igualdad deja de ser general al introducir preparación o gestos.

## Exportación real: insumo de TS-072, sin implementación

| Tipo / vía | Estado comprobado |
| --- | --- |
| Detector puro | `MagentaInspection.mask_png(mask)` serializa exactamente una matriz booleana magenta. No afirma ser máscara final con preparación. `PreparedImage.mask` existe para los demás modos, sin una fachada pública equivalente. |
| Efectiva de extracción | `_convert` captura el PNG mediante `_diagnostic` después de `_prepare_tracing_image` y antes de vectorizar; se devuelve en `mask_preview_png`, también en resultados de jobs/proyecto. `/api/mask-preview` permite obtener otra máscara efectiva si se envían **todos** los mismos ajustes. La longitud mínima posterior filtra paths, no cambia esa matriz. |
| Preview viva UI | `#view-mask` es el PNG base devuelto por el servidor. El canvas local añade/quita gestos; descargar la URL de esa imagen no incluye automáticamente esos cambios ni las pupilas circulares. Puede diferir también de `state.result.mask_preview_png`, que representa la última generación. |
| Silueta | `_foreground_mask` y `_color_selection` calculan una matriz real de primer plano; puede declarar fondo no detectado. No se encontró salida explícita de esa matriz en la API/UI. El alfa del color final no la sustituye: excluye también tinta. |
| Limpieza cromática | `_adjust_selection` conserva internamente `changed/recovered`, que puede incluir recuperación previa, relleno bajo tinta, transiciones y suavizado; devuelve selección y recuentos, no PNG público. **No equivale a máscara estructural ni a mapa solo de transiciones.** No reconstruirlo por delta RGB: una operación puede dejar el mismo valor. |
| Descarga gráfica | El menú ofrece resultados SVG/ZIP, color y animación; no una descarga explícita de máscaras tipadas. Pintado guiado consume una máscara real, pero su ZIP no constituye el contrato solicitado de exportación de máscaras. Recuperar un blob con código en DevTools acredita acceso técnico, no esa disponibilidad gráfica. |

Convención existente ensayada: PNG L, **0=tinta seleccionada, 255=no seleccionada**, mismas dimensiones que el motor, sin interpolación; se comprobó decodificación exacta. La matriz interna usa True=tinta. `mask_png` convierte a bool cualquier entrada, por lo que no debe emplearse para futuros mapas de valores no binarios. Overlays, thumbnails y capturas son vistas y no exportaciones exactas.

Propuesta para **TS-072 PENDING**: reutilizar el PNG capturado de extracción y añadir selección explícita de etapa, estado aplicado/pendiente y procedencia (hash fuente, dimensiones, configuración efectiva, revisión disponible). Exponer las matrices de silueta y limpieza solo donde ya existen realmente, con nombres que expliquen su alcance; declarar «no disponible» al faltar. Añadir descarga UI y acceso programático al mismo dato sin mutaciones. Confianza solo si existe representación real. No se ha añadido endpoint, botón ni fachada con este expediente.
