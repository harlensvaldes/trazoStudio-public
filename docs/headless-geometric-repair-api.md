# Headless Core H2.2: reparación geométrica estructurada

**Estado:** implementación técnicamente consolidada en la rama TS-079. Depende de H1 y H2.1; aceptación definitiva del Owner pendiente.

Todas las rutas usan `/api/headless`. `GET /capabilities` enumera las rutas reales y OpenAPI publica sus esquemas. Cada operación actúa sobre la sesión y el `EditorDocument` compartidos con Studio. Para obtener `expected`, abrir el proyecto o consultar `GET /sessions/{session_id}/state`; usar siempre `document_id`, `revision` y `fingerprint` vigentes. La huella es opaca.

| Operación | Ruta | Efecto documental |
| --- | --- | --- |
| Inspeccionar y consultar trazos | `GET /sessions/{id}/organization/inspect`, `POST /sessions/{id}/organization/query` | Ninguno |
| Seleccionar trazos | `POST /sessions/{id}/organization/select` | Ninguno |
| Diagnóstico y evidencia de hallazgos | `POST /sessions/{id}/organization/diagnose`, `POST /sessions/{id}/organization/diagnostic-results`, `GET /sessions/{id}/organization/diagnostic-evidence/{finding_id}` | Ninguno |
| Buscar parejas fusionables | `POST /sessions/{id}/organization/repair/merge/candidates` | Ninguno |
| Simular inversión | `POST /sessions/{id}/organization/simulate` | Ninguno |
| Aplicar inversión | `POST /sessions/{id}/organization/apply` | Un commit si pasa la integridad oficial |
| Simular eliminación | `POST /sessions/{id}/organization/repair/deletion/simulate` | Ninguno |
| Aplicar eliminación | `POST /sessions/{id}/organization/repair/deletion/apply` | Un commit si pasa la integridad oficial |
| Simular fusión | `POST /sessions/{id}/organization/repair/merge/simulate` | Ninguno |
| Aplicar fusión | `POST /sessions/{id}/organization/repair/merge/apply` | Un commit si pasa la integridad oficial |
| Consultar recibo/simulación | `GET /sessions/{id}/organization/requests/{request_id}` | Ninguno |
| Deshacer/rehacer/guardar | `POST /sessions/{id}/undo`, `POST /sessions/{id}/redo`, `GET /sessions/{id}/project` | Historial oficial / exportación |

Los diagnósticos de H2.1 distinguen `coverage.complete`; `false` **no** certifica ausencia de otros hallazgos. Los candidatos y hallazgos son datos para decidir, no órdenes de limpieza. La selección por ID, región o lazo y la comparación geométrica siguen disponibles mediante H2.1.

## Propuestas tipadas

Inversión, con las rutas de organización ya existentes:

```json
{
  "request_id": "invertir-001",
  "expected": {"document_id": "...", "revision": 0, "fingerprint": "..."},
  "operations": [{"type": "reverseStrokes", "ids": ["stroke-0010"]}]
}
```

La inversión conserva ID, estilo, grosor y pertenencias; invierte los extremos mediante el servicio oficial. En proyectos cuya política de orden lo exige, el operador puede añadir explícitamente `{"type":"setOrderPolicy","policy":"manual"}` a **la misma** propuesta; la API no cambia la política silenciosamente.

Eliminación selectiva:

```json
{
  "request_id": "eliminar-001",
  "expected": {"document_id": "...", "revision": 0, "fingerprint": "..."},
  "ids": ["stroke-0010"],
  "reason": "Duplicado confirmado tras inspección",
  "finding_ids": ["hallazgo-vigente"],
  "config": {}
}
```

Fusión exacta o por proximidad, según las protecciones de Studio:

```json
{
  "request_id": "fusionar-001",
  "expected": {"document_id": "...", "revision": 0, "fingerprint": "..."},
  "ids": ["stroke-0010", "stroke-0011"],
  "reverse_ids": [],
  "reason": "Extremos coincidentes y estilo compatible",
  "finding_ids": [],
  "config": {"mode": "exact"}
}
```

Para proximidad, usar `"mode":"proximity"` y los umbrales oficiales aplicables, como `maxGap`. La simulación y el recibo exponen `connector`, `addedSegments`, integridad e impacto. Un conector de proximidad añade geometría explícita: su aceptación artística continúa `NOT_VERIFIED` hasta evidencia visual oficial H3. Ningún microtrazo se elimina automáticamente por tamaño; los diagnósticos de duplicados, contenciones, solapamientos, coincidencias aproximadas y microtrazos son de lectura.

Enviar **el mismo cuerpo** primero a `/simulate` y después a `/apply`. La simulación conserva su identidad en el estado operativo de la sesión, sin crear historial. La aplicación exige simulación previa, `expected` vigente, un ID de petición único y las protecciones oficiales de la operación. Repetir un ID con el mismo contenido recupera el recibo; reutilizarlo con otro contenido se rechaza. Si se indican `finding_ids`, deben pertenecer a un diagnóstico vigente del mismo documento. Los recibos y simulaciones duran mientras viva la sesión; el `.trazo` conserva el documento, no ese registro operativo.

## Integridad y límites

El impacto oficial de eliminación incluye referencias, secuencia, cobertura/conectividad y advertencias; la fusión devuelve la comparación y los datos del conector. Estos datos no sustituyen una inspección visual o raster. La respuesta de reparación marca `visualVerification: "NOT_VERIFIED"`. Una simulación con protección no satisfactoria no autoriza aplicación.

Una referencia `editor.compaction` persistida depende de IDs, geometría, grosor y máscara. La [política compartida](compaction-reference-coherence.md) conserva R0 si sigue siendo válido y **archiva el R0 íntegro** en `editor.compactionArchive` cuando una inversión, eliminación, fusión, edición de grosor o máscara lo vuelve inaplicable. La simulación devuelve `referencePlan`; la aplicación devuelve `reference` y el resumen del proyecto indica ID activo y cantidad archivada. Undo restaura conjuntamente documento y R0; redo vuelve al estado reparado. Una nueva simulación oficial de compactación puede establecer un R0 nuevo desde el dibujo reparado, sin regenerar recorridos. No se altera retrospectivamente el R0 archivado.

Los proyectos originales, imagen fuente, máscaras, capas cromáticas y preferencias audiovisuales se conservan; solo el documento y el `trazos.svg` derivado cambian cuando la operación se admite. La capa de color existente no constituye por sí misma evidencia visual de la reparación. El render visual Headless, compaction H2.3 y exportación audiovisual están fuera de H2.2.

La [evidencia y limitaciones](closures/TS-079-HEADLESS-GEOMETRIC-REPAIR/RESULTS.md) contienen casos HTTP, recibos, reapertura y compatibilidad real con Studio.
