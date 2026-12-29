---
name: calibracion-mascaras
description: Inspeccionar y calibrar máscaras de tinta de TrazoStudio con detectores y herramientas oficiales existentes, comparar alternativas acotadas y exportar la máscara efectiva. Usar ante pérdidas de trazo o contaminación de rellenos; no genera ilustraciones ni modifica detectores.
metadata:
  version: "0.1.0"
---

# Calibración de máscaras de TrazoStudio

**Versión estable 0.1.0; cada máscara exige evaluación individual.** Actúa sobre una ilustración existente. Su resultado es una elección de configuración respaldada por una máscara oficial y, cuando convenga, una exportación con procedencia. No certifica por sí sola el SVG, el color ni la animación.

## Contrato de utilización

**Entrada:** original identificable, finalidad de extracción, modo de tinta conocido o por determinar, configuración actual si existe, regiones o rasgos que deben conservarse y presupuesto autorizado. Distingue la fuente original de la capa cromática reconstruida. Si faltan herramientas oficiales o la fuente, informa el alcance no verificado; no declara aptitud definitiva.

**Salida:** fuente y configuración efectiva; máscara inicial y, si fueron necesarias, alternativas comparables; regiones inspeccionadas; pérdidas, contaminaciones y blancos interiores; decisión y motivo; etapa y frescura de cualquier PNG exportado; límites y siguiente responsable. Separa observaciones de la fuente, defectos de selección y defectos posteriores. Usa los dictámenes de `validacion-boceto` cuando se esté evaluando aceptación artística; esta competencia no los sustituye.

**Dependencias operativas:** TrazoStudio con sus detectores y preview oficiales; para exportación tipada, TS-072 (`POST /api/masks` o resultados de generación y menú Exportar). `MagentaInspection` sirve para inspección y simulación magenta pura en memoria; no reemplaza la preview de etapas ni sirve para simular negro/gris. `trazostudio-magenta` y `validacion-boceto` son referencias del contrato artístico cuando apliquen, no requisitos para inspeccionar una máscara. La plantilla TS-073 es la referencia documental para producciones que lleven cuaderno. Consulta [controles y acceso verificados](references/controles-y-acceso.md) antes de ajustar o exportar.

## Operación

1. Examina el original a escala de uso y en regiones críticas. Identifica tinta magenta o negra/gris, detalles finos, contornos principales, rellenos protegidos y blancos interiores. Conserva fuente, dimensiones, configuración y estado aplicado/pendiente.
2. Obtén la máscara inicial con el detector apropiado y la preview oficial. Compara original, máscara y overlay; inspecciona detalles y regiones protegidas. Si conserva estructura sin contaminación significativa, **termina sin ajustar**.
3. Formula un problema observable antes de tocar un control: señal magenta débil, matiz desviado, gris claro, selección de color ajeno, hueco local o defecto surgido después de la máscara. Elige un ajuste que actúe sobre esa causa. Cambia una dimensión explicada y conserva la configuración anterior.
4. Simula o previsualiza la alternativa antes de una extracción completa. Compara añadidos y retirados en las regiones críticas, continuidad, remates, rellenos legítimos y blancos interiores. Los recuentos ayudan a localizar diferencias; más píxeles o menos componentes no prueban mejora. Descarta una recuperación que contamine significativamente colores legítimos.
5. Si un defecto es local y su significado gráfico es claro, considera pincel/goma de máscara; comprueba el resultado efectivo. Usa preprocesamiento solo ante una hipótesis concreta y evalúa si borra detalles o une trazos indebidos. No intentes reparar una selección ausente con simplificación, grosor SVG o longitud mínima.
6. Elige la opción más segura que conserve la información relevante. Genera capas únicamente para verificar la opción final cuando la tarea requiera extracción; comprueba máscara efectiva, SVG renderizado y color por separado según el alcance. Si se descarta un ajuste, restaura controles y confirma si las capas aplicadas necesitan regenerarse. Restaurar `MagentaInspection` cambia solo memoria, no el proyecto.
7. Exporta la máscara efectiva cuando aporte evidencia o sea entregable. Asegura que procede de la configuración aplicada y no es una instantánea obsoleta. Distingue `structural_effective` de `detector_original`; no presentes silueta o limpieza cromática como disponibles si el servicio las declara `unavailable`.

## Criterios de parada y presupuesto

Presupuesto **experimental y configurable**: máscara inicial, hasta dos alternativas motivadas y una generación final, con orientación de 1–3 minutos de operación; no es una garantía de duración integral. El mandato de producción puede fijar un límite menor. Detén pruebas al obtener máscara funcional, ante pérdida/contaminación sin beneficio suficiente o al agotar el presupuesto. No hagas búsqueda exhaustiva ni obligues a usar todas las herramientas.

Si una tinta relevante no puede recuperarse sin seleccionar rellenos legítimos, explica la causa y comunica al responsable artístico una regeneración correctiva específica **dentro del contrato y presupuesto ya autorizados**. No generes imágenes desde este skill. Si el presupuesto está agotado o ampliar el contrato resulta necesario, registra NO APTO o NO VERIFICADO según la evidencia y solicita la decisión correspondiente al responsable. No atribuyas a la ilustración un defecto que apareció en preparación, extracción o render sin comprobarlo.

## Evidencia de producción

En futuras producciones con cuaderno, usa la plantilla `docs/templates/TRAZOSTUDIO-PRODUCTION-LOG.md` (TS-073) para **operaciones significativas**: captura auténtica de la herramienta, motivo, acción, parámetros, resultado y decisión. Para operaciones programáticas sin interfaz, enlaza máscaras exportadas, comparativas y recibos reales. No fabriques capturas ni registres cada clic. Una validación ordinaria puede ser compacta; no inicies una campaña de producciones por aplicar este skill.
