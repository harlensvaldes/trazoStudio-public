# Headless Core H2.1: inspección y organización

H2.1 amplía `/api/headless` de H1. Abre un `.trazo` en una sesión existente; consulta `/capabilities` y `/openapi.json` para descubrir las rutas y los esquemas vigentes. La fachada compartida es `studio/static/structured-organization.js`; su lógica valida y aplica cambios mediante el mismo `EditorDocument` que usa Studio. El trabajador Node no carga navegador ni DOM.

## Recorrido reproducible

1. `POST /api/headless/sessions` devuelve `session_id`.
2. `POST /api/headless/sessions/{session_id}/projects/open` con `{"project": <contenido JSON .trazo>}` devuelve la identidad H1 (`document_id`, `revision`, `fingerprint`).
3. `GET /api/headless/sessions/{session_id}/organization/inspect?offset=0&limit=100` devuelve el inventario oficial, zonas, grupos, orden, pasadas, problemas y una página de recorridos. `include_path=true` añade el `d` SVG literal a esa página. La geometría derivada, sus extremos (que indican el sentido), longitud y cajas están en cada registro.

El resumen H1 `GET .../state` también expone `geometry_length` como longitud geométrica real en píxeles, `geometry_length_unit:"px"` y `path_data_chars` para la longitud textual de `d`. El campo antes contaba caracteres; los clientes que dependían de ese comportamiento deben usar `path_data_chars`.
4. `POST /api/headless/sessions/{session_id}/organization/query` filtra con los criterios oficiales. Ejemplo: `{"criteria":{"zones":["zone-1"],"passes":["main"],"widthMin":2},"offset":0,"limit":100}`. Las listas son OR interno; los criterios se combinan con AND.
5. `POST /api/headless/sessions/{session_id}/organization/select` acepta `expected`, `criteria` y, opcionalmente, `region:[xMin,yMin,xMax,yMax]` o `polygon:[[x,y],...]` con `criterion:"touch"|"majority"`. Las coordenadas pertenecen al documento. La región usa intersección de cajas y el polígono reutiliza el selector geométrico del lazo de Studio. La selección no crea historial.
6. Construye una propuesta con `request_id`, `expected` y `operations`. La aplicación exige la identidad exacta y una revisión vigente. Los nombres de operaciones y referencias son los del [contrato de organización](organization-api.md), salvo `reverseStrokes`, que pertenece a H2.2.

```json
{
  "request_id": "organizacion-001",
  "expected": {
    "document_id": "<document_id de open>",
    "revision": 0,
    "fingerprint": "<fingerprint de open>"
  },
  "operations": [
    {"type": "createGroup", "as": "cabecera", "name": "Cabecera", "ids": ["stroke-0001"]},
    {"type": "setPass", "ids": ["stroke-0001"], "pass": "main"}
  ]
}
```

7. `POST .../organization/simulate` devuelve `status: simulated`, `integrity`, `changed` y la propuesta validada. No modifica documento ni revisión.
8. `POST .../organization/apply` con la misma propuesta realiza un commit explícito. El recibo incluye `status`, `historyEntries`, huellas anterior/posterior, operaciones, IDs afectados, referencias creadas, orden e integridad. `GET .../organization/requests/{request_id}` recupera simulación y recibo dentro de la sesión. El mismo `request_id` y contenido devuelve el recibo original sin nuevo commit; otro contenido con el mismo ID se rechaza.
9. `POST .../undo` y `POST .../redo` de H1 usan la identidad H1 actual. `GET .../project` devuelve el proyecto completo para guardarlo como `.trazo`; reabrirlo en otra sesión verifica la persistencia. El registro de recibos y el historial de undo/redo son de sesión, no se escriben en `.trazo`.

## Diagnósticos

`POST .../organization/diagnostics` acepta `{"config":{},"max_ms":2000}` y ejecuta el diagnóstico determinista oficial. El límite por defecto de Headless es 2000 ms; se admiten valores explícitos de 1 a 10000 ms. El trabajador tiene además un límite independiente de 60 s por petición. La fachada de Studio usa el mismo algoritmo y acepta `maxMs` opcional, sin límite temporal por defecto. Un límite puede producir `report.status:"partial"` y `report.reason:"time-limit"`.

En diagnóstico, consulta de resultados y evidencia, `response.coverage` indica `status`, `complete` y `certification:"NOT_VERIFIED"`. **No interpretes `response.status:"ok"` como diagnóstico completo**: solo indica que la llamada a la fachada tuvo éxito. Si `coverage.complete` es `false`, los hallazgos disponibles pertenecen únicamente al trabajo realizado. `stats.preparedStrokes` y `stats.evaluatedPairs` permiten ver el progreso, pero `candidatePairs` es solo el número conocido hasta ese momento; si la preparación quedó inconclusa, todavía no se conoce el total de pares candidatos. Incluso `candidateCountComplete:true` no acredita cobertura si el análisis terminó antes del barrido. Consulta siempre `coverage.complete` y `report.status`.

`POST .../organization/diagnostics/results` filtra hallazgos por `category` o `ids`; `GET .../organization/diagnostics/evidence/{finding_id}` devuelve su evidencia estructurada. `POST .../organization/compare-geometry` acepta `{"a":"<id>","b":"<id>","config":{}}`. Los informes se conservan durante la sesión y se rechazan al quedar obsoletos tras un cambio documental. `POST .../organization/reconcile` compara un recibo externo con la huella observada sin repetir operaciones.

La integridad documental oficial puede certificar que una organización conserva geometría y contenido protegido. La evaluación artística visual queda `NOT_VERIFIED` hasta H3, cuando exista render oficial headless. El diagnóstico espacial no certifica por sí mismo la naturalidad del dibujo o de la animación.

La [prueba HTTP](../scripts/ts078_http_probe.py) utiliza copias de un proyecto sencillo y del pulpo relojero; el [cotejo de compatibilidad Studio](../scripts/ts078_studio_compat.cjs) abre los proyectos exportados con la misma fachada de organización.
