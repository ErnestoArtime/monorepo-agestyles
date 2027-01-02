# AG-328 — CPU de tarjetas de Tienda

Cambio acotado: reutilizar de forma perezosa Intl.Collator con el mismo locale es y numeric:true para etiquetas de opciones; construir URLs de tarjeta en una sola pasada hasta 12 URLs de visualización distintas. Se conserva portada, orden, deduplicación después de mediaVariant(400), URLs externas y etiquetas exactas; no se toca la identidad, disponibilidad, precio, carrito, galería, desplazamiento ni la resolución de las fotos de ficha.

## Medición reproducible

Node 24, 15 muestras alternadas tras tres calentamientos, datos inventados y mismas salidas. En el mismo entorno aislado se compararon ambas implementaciones: 1.036 casos de etiquetas y 1.000 tarjetas mixtas de 4, 12 y 30 fotos. Resultados de segunda ejecución, evidencia bruta en `card-cpu.json`:

| Ámbito | p50 anterior→nuevo (ms) | p95 anterior→nuevo (ms) |
|---|---:|---:|
| 1.000 resúmenes | 26,50→4,56 | 37,41→7,14 |
| 10.000 resúmenes | 289,14→37,07 | 475,11→84,39 |
| 10.000 preparaciones de URLs | 76,77→52,55 | 106,86→71,52 |

Reproducir en un checkout con dependencias workspace existentes (no instalar nuevas), Node 24:

```bash
git worktree add --detach /tmp/ag328-base 450d7a765d6923ee9b04a8a4f499f270fae67582
node packages/buyer-experience/benchmarks/card-cpu.mjs /tmp/ag328-base > card-cpu.json
```

El script usa la fuente real de etiquetas de la revisión de referencia y comparte la misma mediaVariant; el baseline de imágenes es la expresión exacta anterior de ProductCard. En laboratorio mínimo sin node_modules se resolvió el import del paquete media a su archivo fuente exacto. 7 pruebas locales de etiquetas/tallas/stock confirmado/URLs pasan; Prettier 3.10.1. El benchmark mide funciones CPU, no FPS ni arranque, transferencia de red o memoria de un teléfono. La galería de ficha monta imágenes con FlatList; no se ajustó windowing ni precarga porque requiere prueba real en navegador y Android. No se desplegó.
