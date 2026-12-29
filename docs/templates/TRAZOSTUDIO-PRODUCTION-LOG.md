# TRAZOSTUDIO — CUADERNO TÉCNICO ILUSTRADO DE PRODUCCIÓN

> Copiar una instancia por producción. Completar durante el trabajo; agrupar operaciones rutinarias con la misma finalidad. Registrar observaciones, acciones y decisiones verificables, nunca razonamiento interno privado. No fabricar capturas ni repetir trabajo solo para obtenerlas.

## Identificación de la producción

| Campo | Valor |
| --- | --- |
| ID de producción | `YYYY-MM-DD-nombre` |
| Fecha y zona horaria | |
| Encargo original del Owner | |
| Ilustración de referencia | `No aplica` / enlace |
| Especialistas y versiones | |
| Skills y versiones | |
| Runtime y versión | |
| Configuración inicial relevante | |
| Objetivos de entrega | |
| Ubicación de la instancia | `PRODUCTION-LOG.md` |

### Organización de archivos

```text
produccion/
  PRODUCTION-LOG.md
  screenshots/    # capturas auténticas originales, secuenciales
  evidence/       # recibos, simulaciones, medidas y evidencia de herramienta
  deliverables/   # entregables de la producción
```

Usar enlaces relativos desde este documento. Conservar capturas originales; no guardar copias redundantes si ya tienen una ubicación canónica y estable. Anotar cuándo la evidencia no está disponible. Antes de capturar, comprobar que no aparecen credenciales o información ajena.

## Objetivos y límites

- **Objetivos:**
- **Etapas aplicables:** seleccionar solo las necesarias: encargo, imagen maestra, validación artística, máscara, calibración, extracción, color, recorridos, organización global/individual, acabado, reproducción, exportación, validación final.
- **Fuera de alcance / restricciones:**
- **Criterio de parada:**

En una producción artística autónoma con IA, consultar el [procedimiento](../produccion-autonoma.md): registrar el uso de `calibracion-mascaras 0.1.0-rc.1`, la máscara inicial y su decisión funcional antes de la extracción. Si se exporta una máscara mediante TS-072, anotar tipo, configuración aplicada y frescura. La validación funcional real de esta candidata se documentará en el próximo encargo del Owner.

## Registro de operaciones

Crear una ficha por uso funcional significativo de herramienta. Registrar las fallidas o descartadas si explican una decisión. Marcar los datos que no estén disponibles; no inferirlos.

### OP-001 — [nombre concreto de la operación]

| Campo | Registro |
| --- | --- |
| Etapa | |
| Especialista responsable | |
| Herramienta y versión | |
| Acceso | UI / programático |
| Fecha y hora | Valor / no disponible |
| Motivo y problema concreto | |
| Acción realizada | |
| Parámetros y configuración | |
| Resultado verificable | |
| Medidas deterministas | |
| Decisión | Aceptar / rechazar / ajustar / restaurar / indeterminado |
| Justificación | |
| Coste de operación | Valor medido / no medido; método |

**Captura auténtica o evidencia de la herramienta:**

![Descripción de lo que muestra](screenshots/OP-001-nombre.png)

Si una operación exclusivamente programática no tiene representación gráfica disponible, sustituir la imagen por un enlace al recibo, salida o archivo real y escribir: `Sin representación gráfica; evidencia directa de la herramienta.` No usar imágenes generadas como evidencia de operación.

**Referencias:** [recibo](evidence/OP-001-receipt.json) · [resultado](deliverables/archivo.ext)

## Coste documental

- Capturas tomadas: cantidad y motivo; separar las reutilizadas de sesiones anteriores.
- Coste adicional medido de documentación: método y tiempo, o `no medido`.
- Iteraciones y herramientas de documentación añadidas:
- Observaciones sobre proporcionalidad:

## Estado y validación de entrega

- **Resultado final:**
- **Pendientes o evidencias ausentes:**
- **Validación y decisión:**
- **Entregables:**
- **Fecha de cierre / parada:**

## Ejemplo breve de ficha

### OP-EJEMPLO — Comparar máscara inicial con una alternativa

| Campo | Ejemplo |
| --- | --- |
| Etapa | Calibración de máscara |
| Especialista responsable | Operador IA |
| Herramienta y versión | Preview oficial de máscara; versión no disponible |
| Acceso | UI y consulta programática de medidas |
| Fecha y hora | 2026-01-15; hora no disponible |
| Motivo y problema concreto | Comprobar si una alternativa recupera un contorno débil sin incorporar el relleno vecino. |
| Acción realizada | Generar preview inicial y una alternativa; superponer ambas sobre el original y revisar la región crítica. |
| Parámetros y configuración | Sensibilidad inicial 50; candidata 60; resto de controles sin cambios. |
| Resultado verificable | La alternativa recupera un segmento y añade parte del relleno adyacente. |
| Medidas deterministas | Recuento de píxeles seleccionados y dimensiones; enlazar recibo real. |
| Decisión | Rechazar |
| Justificación | El borde recuperado no compensa la selección no deseada del relleno. |
| Coste de operación | Tiempo de las dos previews, si lo registra la herramienta. |

**Evidencia:** insertar aquí una captura auténtica de la interfaz y enlazar los PNG/recibos reales. Este ejemplo describe el formato, no acredita una operación real.
