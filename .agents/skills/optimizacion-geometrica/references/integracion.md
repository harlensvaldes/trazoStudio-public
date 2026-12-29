# Contrato de integración · versión estable 0.2.1

En producción artística con IA: inspección → organización materializada → acabado selectivo opcional de microtrazos → **Adaptive Vector Compaction obligatoria** → validación final → guardado y reapertura. El coordinador puede realizar la compactación aunque delegue la organización al perfil `organizador-trazos 1.2.0-rc.6`; si la delega, encarga expresamente esta competencia y recibe su evidencia. El acabado de microtrazos no activa permiso en una misión de inspección/validación sola. La organización natural sigue teniendo prioridad. El contrato de compactación está en [su referencia específica](compactacion-adaptativa.md); este documento conserva el contrato de eliminación/fusión selectiva.

## Responsabilidades que no cambian

- `inspeccion-trazos 0.1.0`: lectura visual/estructural e IDs. Se reutilizan sus observaciones vigentes, no se repite la interpretación global.
- `organizador-estudio 2.1.0`: zona/grupo/pasada/orden/dirección autorizados; su prohibición de eliminación/fusión sigue aplicando a esa fase.
- `optimizacion-geometrica 0.2.1`: compactación progresiva posterior obligatoria en producción IA y, separadamente, única excepción del perfil para eliminar/fusionar microtrazos. El límite de 30 s/5 simulaciones corresponde solo al acabado opcional.
- `validacion-secuencia 0.1.0`: conserva su schema, reglas, dictámenes literal/documental, evaluación artística y reapertura real. No se convierte en validador de nuevas geometrías por cambio de etiqueta.

## Traspaso mínimo y evidencias

**Entrada:** referencia a D0 de organización y Dsemántico de inicio de acabado, estrategia materializada, huella y orden vigentes, IDs/contexto/articulaciones relevantes adquiridos antes, autorización de eliminación/fusión y límites. No se exige otra taxonomía o reconstrucción semántica. Si cambia documento o contexto, reconciliar solo lo afectado; sin evidencia suficiente, conservar.

**Salida:** Doptimizado real y su huella; decisiones de conservar/eliminar/fusionar con ID micro objetivo y vecinos; registro temporal y recuento por método (consultas, simulaciones con intentos incluidos, aplicaciones, commits y replays); propuestas/snapshots/recibos de las operaciones; orientaciones, mapping y recta añadida cuando proceda; condiciones de detención y límites. Puede ser una nota compacta más recibos, sin otro sistema de memoria o nuevo formato de proyecto.

## Tres comprobaciones separadas

1. **D0→Dsemántico:** reutiliza la evidencia de organización si continúa vinculada a las mismas huellas/dependencias. No atribuyas a acabado una organización nueva.
2. **Dsemántico→Doptimizado:** ejecuta/retén el resultado real del comparador general. Sin geometría modificada puede dar PASS literal; con una eliminación/fusión legítima puede dar FAIL de cardinalidad/IDs/geometría: **conservar ese FAIL y sus reglas**, sin cambiarlo a PASS ni rebajar el validador. Añade integridad específica real de cada operación y cadena de snapshots: no afectados y orden relativo exactos, segmentos orientados preservados en exacta, único L declarado en proximidad, referencias/contexto/color comprobados. Distingue «operación autorizada con prueba específica» de «conservación literal». No otorgues autoridad a un hash o un recibo por sí solo.
3. **Doptimizado→guardado/reabierto:** `validacion-secuencia` compara el estado resultante con la descarga y reapertura reales. Conserva contexto protegido completo (flatColor, colorEditor, assets, opciones, versiones, fuente, máscara), y la permutación/decisiones que realmente queden. Un PASS de este tramo no borra el resultado literal del tramo anterior ni prueba arte.

**Compactación intencional:** el validador genérico D0/Df de organización comprueba conservación literal de geometría y metadatos. Una compactación autorizada cambia `d` y puede añadir `editor.compaction`; por ello puede emitir FAIL entre R0 y el resultado compacto. Retener ese FAIL literal, sus reglas y alcance; no llamarlo PASS ni modificar el validador. Evaluar la operación con estados y diagnósticos de `calculate`/`getState`, comparación visual oficial, recibo y validación específica de `applySelectedState`, conservación de IDs/extremos/grosores y contexto, y persistencia tras guardado/reapertura. Un PASS de persistencia tampoco convierte el FAIL genérico en PASS de geometría inalterada.

Evalúa además prioridad semántica, apariencia antes/después y reproducción con configuración idéntica donde exista evidencia válida. No convertir cobertura binaria/raster de una región en conformidad artística global. Una dimensión sin evidencia suficiente queda INDETERMINADA; los fallos se mantienen identificados por alcance. No emitas un único PASS que oculte cambios autorizados, FAIL o pendientes.

El guardado independiente utiliza TrazoStudio, no edición JSON. La corrección aceptada TS-PROJECT-PERSISTENCE-INTEGRITY-001 separa defaults de ejecución y datos persistidos; no autoriza borrar opciones/registros existentes o normalizar evidencia. Conservar históricos y detenerse ante nuevos cambios protegidos injustificados.
