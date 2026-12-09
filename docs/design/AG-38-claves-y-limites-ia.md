# AG-38 · Claves de IA disponibles y sus límites

**Fecha:** 9 dic 2026 · **Autor:** claude · Revisado en el VPS sin mostrar ningún valor. Los límites de las cuentas se consultaron a cada proveedor con las claves existentes (consulta gratuita) y las tarifas, en sus páginas oficiales ese mismo día. Las cifras de los proveedores cambian: volver a comprobarlas antes de fijar cuotas.

## Resumen

- **No hace falta crear ninguna cuenta nueva** para empezar AG-38. El Publicador ya tiene tres proveedores con clave y en uso muy bajo (4 textos y 2 fotos el 8 dic).
- Las claves de Lavía (Replicate y Runway) **no conviene usarlas**: son de pago, Runway tiene el saldo en 0 y AgeStyles no necesita generar imágenes de pago.
- Falta una pieza de código: AI Studio solo conoce Gemini, OpenRouter y Groq. Hay que añadir **NVIDIA** (y, para fotos, **Cloudflare**) como proveedores. Con eso AG-38 funciona con lo que ya existe.
- Mejor **claves propias de AgeStyles** (misma cuenta, clave nueva) que compartir las del Publicador: así un proyecto no gasta el límite del otro y se puede revocar una sin afectar a la otra.

## Cómo funciona el Publicador (mecanismo reutilizable)

Archivos: `ai-text.mjs`, `ai-image.mjs`, `ai-editor.mjs` en `eav-social-publisher`.

| Parte | Cómo funciona |
|---|---|
| Texto | Cadena de proveedores en el orden de las claves que existan: NVIDIA → Groq → OpenRouter → Gemini → Bynara. Cada uno con varios modelos; si uno falla se prueba el siguiente. Todos con API compatible con OpenAI. 15 s por intento, 60 s en total. |
| Reglas del texto | Solo reescribe: no inventa precios, estado, garantía, envío ni ofertas. Descarta variantes con números o contactos que no estén en el original y con afirmaciones típicas inventadas. Hasta 3 variantes de menos de 900 caracteres. |
| Fotos | Edición de la misma foto (`luz` y `fondo`) con **Cloudflare Workers AI** (FLUX.2 klein 4B y 9B, gratis hasta su asignación diaria). Respaldo opcional por OpenRouter, de pago y solo con modelo explícito. Cloudflare solo admite imagen de referencia de menos de 512 px; hay una copia reducida. JPEG de hasta 5 MB. El resultado se valida (tipo, tamaño, hasta 2048 px) y siempre se conserva la original. |
| Controles | Solo administración (`PUBLISHER_AI_ACCESS`). Cuota diaria con reserva previa: texto 12 por cuenta y 40 en total; fotos 3 y 8. Solo se guardan contadores, nunca textos ni fotos. Una petición a la vez por cuenta y dos en total. |

## Claves existentes y qué permiten

| Proveedor | Dónde está | Estado comprobado | Límites | Útil para AG-38 |
|---|---|---|---|---|
| **NVIDIA** (build.nvidia.com) | Publicador (`PUBLISHER_AI_NVIDIA_KEY`) | Válida; 33 modelos visibles, entre ellos `nvidia/nemotron-3.5-super-vl-120b-a12b` (lee imágenes), `nvidia/nemotron-3-ultra-550b-a55b` y `google/gemma-3-12b-it` | Gratuito para desarrollo, con límite por minuto. **No pude confirmar la cifra exacta**: la página de límites no es pública; se verá en la cuenta | **Sí**: títulos, atributos, redes y, con el modelo visual, texto a partir de la foto |
| **OpenRouter** | Publicador (`PUBLISHER_AI_OPENROUTER_KEY`) | Válida, **capa gratuita**, sin créditos, uso 0 | Modelos `:free`: **20 por minuto y 50 por día** (1.000 al día si se compran 10 USD de créditos). Los 50 diarios se comparten con el Publicador | Solo respaldo. Con 50 al día no sirve como proveedor principal |
| **Cloudflare Workers AI** | Publicador (`PUBLISHER_AI_CLOUDFLARE_TOKEN`) | Token activo, sin caducidad | **10.000 «neurons» al día gratis**, luego 0,011 USD por 1.000 (necesita plan de pago). FLUX.2 klein 4B: unas 5 neurons por mosaico de entrada y 26 por mosaico de salida de 512×512 → del orden de **100 neurons por foto de 1024×1024, es decir, unas 90 fotos al día** (por confirmar midiendo). Visión `llama-3.2-11b-vision`: ~4.400 neurons por millón de tokens de entrada, es decir, unos pocos neurons por foto | **Sí**: mejora de fotos generativa y, si hiciera falta, descripción desde foto gratis |
| **Replicate** | Lavía (`REPLICATE_API_TOKEN`) | Cuenta de usuario válida; el saldo no se puede consultar por API | Pago por uso (FLUX.2 pro, por imagen). Sin asignación gratuita | **No**: de pago y de otro proyecto |
| **Runway** | Lavía (`RUNWAYML_API_SECRET`) | Válida pero **saldo de créditos = 0** | Tope de gasto 10.000 créditos al mes; modelos de imagen (`gen4_image`, etc.): **200 generaciones al día y 2 a la vez**; vídeo: 50 al día y 1 a la vez | **No**: sin saldo y de pago |
| Gemini | — | **No hay clave** en el servidor | Texto de Flash: gratis con límites por minuto y día según proyecto (se ven en AI Studio) | Opcional, ver abajo |
| Groq | — | **No hay clave** | Plan gratuito, por ejemplo `gpt-oss-120b`: 30 por minuto, 1.000 al día, 8.000 tokens por minuto, 200.000 al día | Opcional |

Cuotas propias de Lavía (para no pisarlas si algún día se comparten): prueba 10, Essential 50 y Studio 100 solicitudes al mes por negocio; los fallos también cuentan.

## Qué cubre cada herramienta de AG-38

| Herramienta | Qué necesita | Con lo que ya hay |
|---|---|---|
| Mejora de fotos (recorte, fondo blanco, luz) | rembg (ya instalado) + sharp | Sin IA externa ni coste. Opcional: edición generativa con Cloudflare FLUX |
| Títulos optimizados | Texto a partir de título y datos del producto | NVIDIA (principal), OpenRouter (respaldo) |
| Atributos | Texto sobre la ficha + familias (AG-28, aún sin hacer) | Igual; la parte de IA se puede hacer ya, la de familias no |
| Textos para redes | Texto con precio y tienda reales | NVIDIA / OpenRouter |
| «Sugerir con IA» desde la foto | **Modelo que lea imágenes** | NVIDIA `nemotron-3.5-super-vl` o `gemma-3-12b-it`; o Cloudflare `llama-3.2-11b-vision` |

## Capacidad con la cuota propuesta

Cuota por tienda: 100 textos y 200 fotos al mes. Con 10 tiendas serían como máximo 1.000 textos y 2.000 fotos al mes, es decir, unos 33 textos y 67 fotos al día de media. Eso cabe en NVIDIA y Cloudflare, **no en OpenRouter gratuito** (50 al día en total). Las fotos de mejora local no consumen IA. Si todas las tiendas usan la cuota entera, las ediciones generativas (~90 al día en Cloudflare gratis) serían el primer límite: habría que dejar la generativa para pocas tiendas o pasar a Cloudflare de pago (unos 0,0011 USD por foto, estimado).

## Qué falta

1. **Código:** añadir `nvidia` a `packages/ai-studio` (misma API compatible con OpenAI, con imagen en `image_url`) y un adaptador de Cloudflare para foto y visión. Sin claves, las herramientas siguen ocultas.
2. **Claves propias de AgeStyles** en `~/.config/agestyles-commerce-production/api.env` (permisos 600), creadas con las mismas cuentas: `NVIDIA_API_KEY`, `CLOUDFLARE_ACCOUNT_ID` y `CLOUDFLARE_AI_TOKEN` (permiso Workers AI) y, como respaldo, `OPENROUTER_API_KEY`. Copiar las del Publicador funciona, pero comparte límites. Solo con autorización de Ernesto.
3. **Decisiones:** cuota por defecto por tienda y si alguna paga por más; redes solo copiar y compartir.
4. **Opcional:** una clave de Gemini (gratuita) como proveedor visual de más calidad; no es imprescindible.
5. **AG-28** para las sugerencias de atributos con datos reales.

## Seguridad

- Las llamadas salen siempre del servidor, nunca del móvil: los proveedores bloquean Cuba y las claves no deben llegar a la app.
- Nunca guardar claves en el repositorio ni mostrarlas en registros. Al comprobar los límites no se imprimió ningún valor.
- Antes de usar cada proveedor con fotos de clientes, revisar sus condiciones de retención y de uso de datos.
