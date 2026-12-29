# Reproducción del dibujo

En la mesa de animación, **Animar · Reproducción** acopla el reproductor al visor y los controles al inspector. El formato de vista y el zoom de 20–300 % solo afectan a esta previsualización; el MP4 se configura en **Entregar**. El MP4 profesional incluye las capas disponibles del proyecto aunque se oculten temporalmente en el visor. El dibujo del editor,
su orden, grupos y zonas no cambian al reproducir. Duración de trazado, velocidad
y visibilidad/tamaño de la mano del modal son ajustes de esa reproducción. La
modalidad de microtrazos, presentación inicial, fundido del color y mantenimiento
final se guardan en el proyecto y se comparten con vista previa y exportación.

## Presentación inicial del resultado final (TS-005)

**Mostrar resultado final al inicio** presenta la composición terminada durante
0,5 s por defecto, sin mano. Después corta al lienzo inicial y continúa con el
dibujo y el color. La duración admite de 0,1 a 3 s. El control de duración queda
inactivo si se desmarca la casilla. Los proyectos nuevos la activan por defecto;
los históricos sin estas opciones mantienen la reproducción anterior y sus
opciones ausentes permanecen ausentes al guardarlos sin cambios. La fuente de
preferencias del producto es `studio/static/audiovisual-defaults.js`: distingue
`newProject` de `legacy` y fija también 30 FPS para exportación.

La presentación inicial se **suma** al tiempo de animación. En el diálogo MP4
profesional se muestran el tiempo solicitado de animación, el total solicitado,
los fotogramas y la duración efectiva cuantizada antes de exportar. Por ejemplo,
20 s de animación más 0,5 s de presentación y 2 s de mantenimiento son
**675 fotogramas y 22,5 s a 30 FPS**: 15 fotogramas de presentación y 60 de
mantenimiento. A 25 FPS se cuantiza según el plan efectivo. La vista previa muestra
el mismo orden de fases y permite pausar, reiniciar y desplazarse por la intro.

La API `StudioEditor.playbackSettings.get()` consulta `introEnabled`,
`introDuration`, `colorDuration` y `finalHold` (duraciones en milisegundos);
`set({introEnabled:true,introDuration:500,colorDuration:500,finalHold:2000})`
los modifica y los guarda en el proyecto. `StudioEditor.animationFrames.capture()`
hereda esos valores salvo que se indiquen otros; `durations()`, `evaluate(t)` y
`schedule(fps)` exponen la fase y el plan temporal. Para exportar por API,
`StudioEditor.professionalVideo.prepare({width,height,fps,duration,crf,background,
hand,introEnabled,introDuration,colorDuration,finalHold})` devuelve `settings`,
`duration`, `plan` y un trabajo iniciable con `start()`. `duration` expresa la
animación de dibujo y color en segundos; la intro y el mantenimiento se suman.
`getSettings()` y `setSettings(spec)` consultan y guardan la configuración MP4
del proyecto, incluida resolución, FPS, duración y mano. `prepare()` sin
argumentos usa esa configuración si existe. El diálogo presenta la configuración
guardada y el presupuesto de fases antes de exportar. Los proyectos históricos
sin estos campos conservan su ausencia hasta una selección explícita. Las
capacidades oficiales exponen las preferencias nuevas; `get()` y `getSettings()`
devuelven los valores efectivos del proyecto abierto.

## Tiempos independientes

- **Trazado a 1×:** segundos enteros, entre 1 y 3600.
- **Velocidad:** 1×, 2×, 3× o 5×. Solo afecta al trazado.
- **Fundido del color:** tiempo independiente, inicialmente 0,5 s. Se puede
  ajustar de 0 a 60 s; cero revela el color inmediatamente al terminar el trazo.
- **Mantenimiento final (TS-006):** fase configurable de 0 a 3600 s tras el color,
  sin mano ni nuevos cambios geométricos. El Owner aprobó **2 s por defecto para
  proyectos nuevos**; los proyectos históricos sin el campo conservan el valor
  de compatibilidad de 0 s.
- La duración y el contador de trazado excluyen el fundido. Cuando una velocidad
  produce una fracción de segundo, la interfaz muestra una aproximación entera;
  el motor conserva el tiempo exacto.
- La barra de avance recorre todas las fases y permite inspeccionar el fundido y
  el mantenimiento final.

Por ejemplo, 20 s de trazado a 2× duran 10 s. Después comienza el fundido de
color, con su propia duración, y el mantenimiento si está configurado. Sin capa
de color, el campo de fundido queda desactivado y el mantenimiento empieza al
completar los trazos.

## Responsabilidades reutilizables

### `animation-timeline.js` — reloj y fases

`AnimationTimeline.create({onUpdate, now, requestFrame, cancelFrame})` no depende
del DOM, SVG, imágenes ni del proyecto. Expone:

- `configure({drawingDuration, colorDuration, finalHold, rate, hasColor})`: duraciones en
  milisegundos. Conserva la fase y su progreso cuando cambian los tiempos.
- `play()`, `pause()`, `restart(autoplay)`, `seek(milliseconds)` y `dispose()`.
- `state()` y `onUpdate(state)`: tiempo transcurrido, duraciones efectivas,
  progreso total, `drawingProgress`, `colorProgress`, fase y estado de marcha.

La velocidad se aplica únicamente a `drawingDuration`. Los progresos se
normalizan de 0 a 1. El reloj se puede utilizar con otro renderizador o controlar
desde una futura línea de tiempo de escenas.

La mano de reproducción y exportación se escala con la altura **ajustada de la
composición**, no con las bandas vacías de una salida con otra relación de
aspecto. La punta usa el mismo anclaje proporcional del recurso en ambas rutas.
Al ampliar a 4K, el PNG original de 916 × 1717 px se interpola; la evaluación
del recurso y la comparación visual están en el [expediente audiovisual](closures/TS-AUDIOVISUAL-CONSOLIDATION-001/RESULTS.md).

### `animation-renderer.js` — presentación del dibujo

`AnimationRenderer.create({drawing, color, hand, stage, handHeight})` recibe
elementos visuales; no conoce botones, proyectos, guardado ni velocidades.

- `load(sourceSvg)` prepara una copia de los trazos y sus longitudes.
- `render({drawingProgress, colorProgress}, {enabled, size})` aplica el progreso
  y coloca la mano opcional sobre el trazo activo.
- `clear()` descarta la copia visual.

Este adaptador espera el SVG plano de trazos que entrega `StudioEditor.svg()`.
No es un importador de SVG arbitrario con grupos o transformaciones. La imagen
de color se coloca bajo los trazos, conservando el tratamiento actual del editor.

### `animation-player.js` — interfaz y recursos

`AnimationPlayer.attach(options)` conecta los controles con el reloj y el
renderizador. Captura el SVG y el color al abrir, espera que la imagen esté
disponible, libera su URL al cerrar y cancela cualquier reproducción pendiente.
La captura de color utiliza `snapshotAnimationColor()` para respetar el color
vigente y rechazar un resultado pendiente de actualización.

La organización del dibujo sigue perteneciendo a `StudioEditor`. Ninguno de
estos módulos regenera trazos ni escribe en el documento. Una futura función de
escenas puede reutilizar el reloj y el renderizador sin abrir este modal; la
animación de personajes y la coordinación entre escenas todavía no forman parte
de esta implementación.

## Verificación

Las pruebas `animation_timeline.test.cjs` y `animation_player.test.cjs` cubren
fases, velocidades, cambios durante la reproducción, pausa, avance, recursos,
mano y cierre durante la carga. La comprobación de navegador con el dibujo del
dragón está en `output/validation/animation-modal-20261203/browser_probe.py`.

## Animación de microtrazos

En la configuración existente del reproductor, **Animación de microtrazos** ofrece
**Dibujar con la mano** (`draw`) y **Revelar sin
desplazamiento de la mano** (`reveal`). La segunda modalidad usa exclusivamente
la clasificación existente `pass === 'micro'`: conserva todos los recorridos,
sus colores, grosor y orden. Los detalles aparecen completos al llegar a su
posición semántica y no crean un destino para la mano. El tiempo de trazado se
reparte entre los recorridos que se dibujan, proporcionalmente a su longitud.
Cambiar de modalidad conserva el progreso normalizado y no regenera la extracción.

Los proyectos históricos sin propiedad se reproducen con `draw` y conservan la
ausencia al guardarse sin elegir una modalidad. Los proyectos nuevos empiezan
con `reveal`. El selector **Animación en proyectos nuevos**, en la configuración
existente, permite cambiar esa preferencia general del navegador. Se guarda
localmente y solo se aplica a la siguiente creación: nunca cambia un proyecto
actual o abierto, ni su estado de guardado. Las elecciones explícitas del
proyecto siempre tienen prioridad y persisten en su archivo.

Los microtrazos iniciales aparecen al empezar; los finales, al terminar. Varios
microtrazos consecutivos se revelan en el mismo instante. Sin microtrazos, ambas
modalidades coinciden. En un documento compuesto solo por microtrazos no hay
mano: los instantes de revelado usan las posiciones acumuladas iniciales de la
secuencia convencional durante la duración de trazado, para evitar revelarlos
todos de golpe. Es una política explícita para ese caso sin recorrido dibujable.

`AnimationRenderer.prepare(items, {microstrokes, passesById}).sample(progress)`
calcula una única secuencia determinista de fracciones y posición activa. Los
adaptadores SVG y Canvas consumen esa misma secuencia, incluso al retroceder.
`createCanvas({svg,width,height,includeHand,hand,size,colorImage,microstrokes,passesById})`
expone `{canvas,draw(progress,colorOpacity)}`. La clasificación se consulta por ID,
sin añadir atributos al SVG ni modificar el documento.
Para poder retroceder sin conservar tinta obsoleta, Canvas redibuja las
trayectorias visibles en cada fotograma: coste O(n) por fotograma. Esta
integración no demuestra una mejora del coste de renderizado.

GIF y MP4 usan la modalidad seleccionada con sus controles existentes de duración
y resolución. GIF conserva su cadencia histórica (inicio avanzado, 0,8 s de
fundido y 0,5 s de imagen final); MP4 conserva su avance convencional sin color y,
si existe una capa de color, reserva los últimos 0,5 s de la duración elegida
para el fundido. La tinta final es idéntica entre modalidades; los tiempos de
exportación siguen siendo independientes de los ajustes temporales del modal.
