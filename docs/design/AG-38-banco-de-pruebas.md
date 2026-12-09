# AG-38 · Banco de pruebas de textos y búsqueda en internet con fuentes

Fecha: 9 dic 2026 · Autor: claude · Estado: fase A hecha en código; búsqueda pendiente de una clave gratuita.

## Qué hay

- `packages/ai-studio/src/check.ts` — revisor puro de borradores. Marca como error lo que el texto añade y el vendedor no dio: números, precios, garantías, envíos, ofertas, estado, originalidad, materiales, medidas, tallas, relleno comercial («ideal», «perfecto», «cómodo»…), nombre de la tienda, enlaces o contactos, título largo, idioma. En fichas con foto, un número leído de la etiqueta es solo aviso.
- `packages/ai-studio/eval/cases.ts` — 24 productos (ropa, calzado, electrónica, hogar, herramientas, alimentos, belleza, accesorios, deportes, juguetes y ambiguos; con muchos datos y con casi ninguno) más hasta 6 fichas con foto real del catálogo.
- `packages/ai-studio/eval/run.ts` — ejecuta el banco contra los proveedores reales y escribe un informe Markdown. La clave se lee del entorno y no se imprime.
  `GEMINI_API_KEY=… [TAVILY_API_KEY=…] node eval/run.ts --out informe.md [--search] [--catalog URL --pk CLAVE]`
- `packages/ai-studio/src/research.ts` — «Buscar datos del producto»: un buscador devuelve páginas y el modelo solo extrae datos de ese texto, cada uno ligado a su página (se descarta el dato que cite una página inexistente o un número que la página no contiene). El resultado dice siempre **si se buscó en internet**, la consulta, y la lista de fuentes con enlace. Solo se envía al buscador el nombre, marca y tipo del producto, nunca las notas del vendedor.

## Resultados (Gemini `gemini-flash-lite-latest`)

| Ejecución | Textos | Sin infracciones | Infracciones más frecuentes |
|---|---:|---:|---|
| 1. Prompt original | 29 | 14 | «ideal/perfecto» (13), estado o calidad (4) |
| 2. Prompt endurecido | 27 | 24 | números leídos de una foto (9, ahora solo aviso) |

Ningún texto inventó precios, garantías, envíos ni contactos. Con datos escasos produce textos breves y genéricos. Había tres fallos de generación por límite por minuto de la cuota gratuita (429/503), no de contenido.

## Búsqueda: qué proveedores sirven

- **Gemini con Google Search (grounding):** con la clave gratuita responde 429 de cuota; no está en el plan gratuito. Descartado.
- **OpenRouter `:online`:** la búsqueda cuesta aunque el modelo sea gratuito (Exa). Descartado.
- **Tavily** (respaldo, probado con clave real: devuelve páginas y datos ligados a cada fuente): 1.000 créditos al mes gratis, sin tarjeta; una búsqueda básica = 1 crédito. Suficiente para las fichas de un mes en esta fase. Falta crear la clave (`TAVILY_API_KEY`).
- **Keenable** (principal por decisión del usuario, probado con clave real): `POST https://api.keenable.ai/v1/search`, cabecera `X-API-Key`, 100.000 peticiones/mes gratis con clave, 10 por segundo. Se usa primero; Tavily entra solo si Keenable falla, se queda sin cuota o no devuelve páginas (orden fijado en `searchEngines`).
- Otras alternativas: Serper (2.500 consultas una vez), Firecrawl (1.000 créditos/mes), Exa ($10/mes en créditos), Brave (ya sin plan gratuito). Los límites los dan webs recopilatorias: confirmar en cada página oficial antes de depender de ellos.

## Pendiente

- Claves `TAVILY_API_KEY` y `KEENABLE_API_KEY` guardadas en `api.env` del VPS (9 dic 2026); la API las leerá al recrear el contenedor.
- Aviso para nombres genéricos («Pro Max» sin marca): los datos pueden ser de otro producto; la nota lo dice. Los resultados mezclan a veces varios modelos de una misma marca: por eso cada dato lleva su fuente y la persona lo confirma.
- ~~Conectar el revisor y la búsqueda a la API y a «Sugerir con IA»~~ Hecho (9 dic 2026): `POST /vendor/agestyles/ai-studio/research` (mismo acceso titular/administración, cuenta como un uso del cupo mensual, solo envía nombre, marca y tipo al buscador); `GET /vendor/agestyles/ai-studio` añade `research`; `POST …/describe` añade `review` con lo que el texto añade a la ficha. En Negocio, «Buscar datos en internet» muestra consulta, aviso, datos con su fuente y enlaces; cada dato se añade a la descripción solo si la persona lo pulsa, y esa descripción ya viaja a «Sugerir con IA» como datos confirmados.
- Falta probarlo en el emulador/Negocio con un titular real tras el despliegue.
- Añadir el aviso de límite por minuto a la interfaz cuando el proveedor responde 429.
