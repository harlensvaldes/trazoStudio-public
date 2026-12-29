# Límites de la versión estable 0.2.1

- La fase de compactación es obligatoria como evaluación en producción IA, no como modificación geométrica. `REJECTED` conserva la geometría; `INDETERMINATE` puede aplicarse tras evaluación artística y aceptación explícita de advertencias permitidas. Una máscara no verificable limita el dictamen. Ningún estado certifica equivalencia continua o calidad artística por sí solo.
- El cálculo progresivo conserva alternativas solo durante la sesión activa. El estado 0 representa la geometría activa al calcular y puede diferir de R0; R0 (`-1`) es una referencia de comparación, no un estado seleccionable. La última alternativa no es automáticamente la mejor.
- Compactación TS-003 modifica nodos/segmentos internos; no elimina ni fusiona recorridos. No se repite extracción tras aplicar sin volver a compactar.
- 30 segundos/5 simulaciones son límites del acabado opcional de microtrazos; no limitan las pasadas de compactación adaptativa. Conservar todo es válido si la evaluación no encuentra candidatos satisfactorios.
- La geometría no identifica intención, detalle legítimo o redundancia artística. Cobertura/muestreo y raster local tienen límites; menos paths no prueban mejora.
- La sección opcional de eliminación/fusión solo trata microtrazos objetivo y sus vecinos; no habilita reordenación global, Drawing Units, regeneración, máscaras, detectores, nuevo color ni exportación audiovisual.
- Depende de capacidades reales y evidencia visual, Studio compatible y lectura/escritura existentes. No es headless/MCP/REST autónomo.
- El pulpo relojero constituye una validación operativa real favorable para compactación adaptativa, no una certificación artística universal ni una tolerancia obligatoria.
- Se conservan dictámenes históricos y resultados literales del validador. El genérico D0/Df puede marcar FAIL por cambios geométricos intencionales y metadatos `editor.compaction`; las pruebas específicas y la revisión artística tienen alcance diferente. No se modifica ni desactiva el validador.
