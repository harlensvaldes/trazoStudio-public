---
name: estilos-coloreado
description: Select a TrazoStudio coloring treatment without redefining illustration style, line complexity or the structural ink.
metadata:
  version: "0.2.0"
---

# Estilos de coloreado

Lee [el catálogo](catalogo.json). Si no se solicita color, selecciona `sin-color`. En modo boceto, un acabado a color es incompatible: no apliques el relleno, no cambies el modo en silencio ni construyas un prompt contradictorio. En modo `ilustracion-color`, elige un perfil a color explícito; no lo infieras a partir de Toon, Anime ni otra estética de dibujo.

La modalidad de tinta se resuelve según [la política vigente](../../../docs/politica-modalidades-tinta.md): negra por defecto y magenta como alternativa. Reserva la banda de detección de la tinta activa para la geometría que debe convertirse en trazos; no la uses como relleno ni como borde de sombra. No agregues trazos estructurales para dibujar un efecto cromático. Si el encargo parte de un boceto existente, no lo regeneres ni invoques este catálogo como permiso para modificarlo; ese flujo requiere su propio contrato de preservación y verificación.

Consulta el [contrato de composición](../../../docs/hito-3-catalogos-estilos.md). Este catálogo no acredita separación de capas, extracción ni animación.

## Calidad y separación de color
En todos los acabados a color, incluido Cel Shading, separar bases, sombras, luces, reflejos, texturas, fondos y efectos de la banda de detección de la tinta activa. Con tinta negra, evitar rellenos negros o próximos a la banda oscura efectiva; con magenta, reservar su banda cromática para tinta estructural y las marcas expresamente autorizadas, evitando rellenos fucsias, rosas intensos, violetas y púrpuras confundibles. Transmitir al generador la condición aplicable también al condensar el prompt; MARK no la invalida ni amplía permisos. Consultar el contrato y detector reales, sin asumir seguridad por nombre o apariencia. Para color plano mantener regiones limpias y sin gradientes ni texturas; para cel shading usar base, sombra y luz de bordes definidos e iluminación coherente, sin contornos de tinta en transiciones tonales. Evitar sombras que oculten tinta o fusionen regiones independientes. El modo boceto conserva sus prohibiciones de relleno.
