# AG-339 · Comparación A/B de frontend Expo

## Qué mide y qué no

Compara **los clientes web reales de Tienda y Negocio** de dos revisiones de Git en un único runner efímero. Los dos clientes consultan **la misma API del candidato** y el mismo PostgreSQL/Redis sembrado; esto aísla el impacto frontend (bundle, navegación, búsqueda, render, heap JS). No mide el cambio de rendimiento integral del backend, memoria total del dispositivo, Android físico, consumo energético, FPS ni INP. Una prueba full-stack requeriría dos API y bases independientes con las mismas fixtures; las mediciones HTTP del backend se mantienen separadas.

Baseline histórico: `a9b9d075319aa8fb5251357263d9751a256ecdf7` (reserva AG308, antes de las reformas). El candidato debe ser un SHA completo verificado por CI y ancestro de `origin/main`. No usar «main» móvil ni resultados de ejecuciones distintas para atribuir porcentajes. El workflow se prepara **manual únicamente** (`workflow_dispatch`); no inicia trabajos pesados por commits normales ni despliega nada.

## Entorno e identidad

- Un Ubuntu 24.04 con Playwright 1.56.1/Chromium 141, Node y pnpm registrados, mismo navegador/runner, misma imagen Nginx exacta. PostgreSQL y Redis efímeros con puertos loopback. No VPS ni claves de producción.
- Dos Git worktrees exactas. El seed y ambos Nginx configs deben ser idénticos por bytes; el runner registra también SHA256 del lockfile y .node-version. No asumir compatibilidad por tener el mismo nombre de paquete.
- Se construye una API con SHA candidato y se migra/siembra una base desechable. Fixture de fotos/medios de AG313, diferencia de bytes o hash falla: `01b66e99b11ed49e26a9f5f66fe9d49cdb134955bff1710768a05dd227134eed`.
- Ambos exports reales se construyen bajo el mismo Node/pnpm y apuntan a ese API/gateways loopback. Se registra número de archivos, bytes totales de archivo y bytes JavaScript, sin confundir tamaño en disco con transferencia comprimida.
- Se mide primero baseline y después candidato, reutilizando el API; esto puede introducir calentamiento del caché/servidor y deriva del runner. Cada revisión hace su propia preprueba de navegación/login antes de medir. Cambios pequeños no deben interpretarse como causalidad fuerte; si se necesita aislar ruido, repetir en orden inverso en otro piloto autorizado. Entre contextos autenticados se esperan 3 s fuera de los tiempos medidos para respetar el límite de gateway de 300 consultas por sesión/minuto; no se aumenta ningún límite. No es una prueba de caché HTTP warm: Playwright routing la deshabilita.

## Escenarios y criterios

Dos app/scenarios de solo lectura:

| App                        | Ruta      | Identidad inicial y buscada | Elemento que debe desaparecer | Texto de búsqueda |
| -------------------------- | --------- | --------------------------- | ----------------------------- | ----------------- |
| Tienda                     | /         | Meridian Wire Buckle Clog   | Meridian Clog Slide           | Wire Buckle       |
| Negocio (login real, seed) | /products | Apex Pool Slides            | Cityline Canvas High Top      | Apex Pool         |

El login usa los datos efímeros sembrados, nunca almacenamiento de una sesión real. El resultado inicial y excluido deben estar renderizados antes de escribir; la búsqueda debe conservar el objetivo y ocultar el excluido en dos comprobaciones separadas por 100 ms. La ruta/origen y ausencia de overflow horizontal también se comprueban tras buscar. El tiempo incluye debounce y espera de estabilidad de 100 ms (aproximada). Esto mide una interacción reproducible de catálogo, no latencia de cada frame ni “velocidad de ejecución” genérica.

En Tienda, el contexto frío debe mostrar «Rechazar», se elige explícitamente (no aceptar analítica) y el contexto reutilizado debe mantener la decisión. No se escribe directamente el almacenamiento de consentimiento, ni se esconde la interfaz para engañar una prueba. Captura inicial y, únicamente en primera repetición, después de consentimiento/búsqueda. El texto y la disposición del aviso pueden cambiar entre revisiones; el estado de consentimiento debe ser equivalente.

Perfiles comparables: 360×800 táctil, 1440×900 desktop, tema claro, preferencia de movimiento normal y reducido (se verifica media query), contexto nuevo/reutilizado. 10 o 20 repeticiones por grupo: 16 grupos por revisión, 160 o 320 muestras con scope `both`; 8 grupos, 80 o 160 muestras en un dominio (`negocio` o `tienda`). El scope se exige y compara; solo se construyen, sirven y prueban los clientes seleccionados. Ambas revisiones necesitan matriz completa, mismo título/ruta/configuración/identidad, sin fallos de página, overflow, origen no permitido o errores de búsqueda. Un resultado faltante o distinto implica **no comparable**, no autoajustar filtros/contrato.

## Seguridad del navegador y resultados

UID exclusivo con firewall OUTPUT IPv4/IPv6 sin salida externa, contextos limitados a orígenes loopback, service workers/WS bloqueados. Preflight real antes de build: el pequeño GET exacto de metadata de la descarga Android de Negocio se satisface con JSON ficticio 0.0.0 por route.fulfill y CORS local; APK, POST y query diferente siguen rechazados. No hace ninguna petición a Descargas ni a otros servicios públicos.

**Sin trace crudo de Playwright** ni siquiera público: puede contener bearer/headers. Las capturas corresponden solo a seed ficticio de productos/usuarios; el login se captura antes de llenar los campos. Estado autenticado privado temporal en el UID, nunca se sube. El artefacto permite únicamente PNG y report/setup-diagnostic/setup-failure JSON de la sesión, además de manifiesto fixture, versiones, revisiones y tamaños de bundle. El cleanup borra el archivo de estado y los servicios temporales; el runner efímero se destruye, sin contenedores/imágenes publicados.

## Informe A/B

El comparador exige la misma identidad del candidato API, baseline/candidato, fixture, browser/Node/runner, cachePolicy, tracePolicy, escenarios y N. No mezcla grupos; calcula mediana por grupo y cambio porcentual relativo al baseline solo si la base es >0. El p95 se omite con N<20. La mediana de 10 repeticiones es exploratoria. Transferencia hasta título listo (no toda página), heap JS CDP (no RSS), tiempo de búsqueda y conteo de solicitudes son métricas distintas. Los archivos de bundle se reportan aparte con bytes exactos. No extrapolar a red móvil real, producción ni a todas las pantallas.

Activación: desde el workflow manual, baseline exacto anterior, candidato exacto con CI verde, scope explícito `negocio` (predeterminado), `tienda` o `both`, 10 o 20 repeticiones. Coordinar el runner con las pruebas Android; no lanzar a la vez. No hay trigger de push. Cualquier incompatibilidad de cliente histórico, seed, consentimiento o búsqueda impide la comparación y queda en diagnóstico seguro.

## Evidencia previa (AG327)

El piloto actual d5e99d7c/53270142305 pasó 24 muestras de dos apps y tres anchos, claro/oscuro, un ensayo por contexto. Es una medición de estado actual, no una comparación. A/B requiere esta nueva matriz equivalente. Para ficha de producto/galería (4/12/30 imágenes), preparar fixture adicional determinista y escenarios propios; no inferir resultados de galerías desde Home/Productos.

## Resultado real AG339, 2 ene 2027 UTC

El disparo único `de409a1e6b2d249dca01e61f88f641a0f703a7ad` de [53273420522](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53273420522) comparó exportaciones exactas baseline `a9b9d075319aa8fb5251357263d9751a256ecdf7` y candidato `e0f883a674005b7b9aa7ab8ef988aaeae7d50e8d` (CI 53271881677 verde), usando API candidato. Arnés CI 53272414763 verde. El trigger se retiró en `fdf8a73f`, manual-only. Los dos worktrees, dependencias, hashes de seed/lock/.node-version/Nginx, preflight, API, fixture y ambos exports pasaron. El artefacto 18455994861 SHA256 d4ef733acf82bd8b384abf1e213cd4f7b8f0040921dc0a803861fea3506e4705 no contiene files ZIP trace.

| Export estático | Baseline bytes | Candidato bytes | Diferencia | Variación |
| --------------- | -------------: | --------------: | ---------: | --------: |
| Tienda total    |      3.170.050 |       3.174.653 |     +4.603 |   +0,145% |
| Tienda JS       |      3.098.171 |       3.102.774 |     +4.603 |   +0,149% |
| Negocio total   |      4.598.172 |       4.607.605 |     +9.433 |   +0,205% |
| Negocio JS      |      4.337.915 |       4.347.348 |     +9.433 |   +0,217% |

El tamaño de bundle es comparable en ambos exports, no transferencia/red. **No existe A/B de tiempos**: la revisión baseline tuvo 40/40 `interaction-search` timeout en Tienda, en todos los perfiles fríos (360/1440, movimiento normal/reducido, sin egress ni pageerror). Negocio baseline sí completó 80/80 muestras (normal/reduce, frío/reutilizado, cero overflow pre/post), pero el candidato no se midió porque la primera revisión era incompatible. No mezclar piloto AG327 (otro SHA/runner) con este baseline. Informe parcial y tres PNG de baseline guardados en privado; no antes/después equivalente.

Diagnóstico AG348: reglas exactas de candidato `catalog-search-rules.ts` ejecutadas localmente con títulos/categoría/brand/colores/seller/talla del seed: q «Wire Buckle» objetivo rank0, excluido null; título completo igual. El cliente baseline `fetchCatalog` incluye q, gateway candidato reenvía `path + url.search` y parseCatalogQuery reconoce q. Blobs de reglas/catálogo/route/gateway/seed coinciden con main al preparar probe real. Esto no demuestra respuesta HTTP ni causa de fallo del navegador. Probe disposable AG348, 3/3 tests, integrado en gate compartido por propietario CI. No modificar criterio de exclusión para hacer pasar el ensayo.

## AG349 · Siguiente ejecución manual acotada

Nuevo parámetro scope por dominio, por defecto Negocio. Si solo Negocio, no se construye/abre Tienda: misma API/fixture y revisiones exactas, 80 muestras por revisión con N10. Tienda solo cuando se entienda el fallo; si selecciona ambos, cualquier perfil incompatible aborta la matriz en su primera aparición. El diagnóstico de búsqueda, únicamente tras fallo, registra si input coincide después del fill y al fallo, presencia DOM de objetivo/excluido, conteos de solicitudes al endpoint local exacto y coincidencia de q, status y booleans de los resultados de hasta diez respuestas coincidentes. No conserva URLs, valores de input, IDs, cabeceras, bodies ni errors originales. Si la respuesta HTTP es correcta pero el DOM muestra excluido (o al contrario), sigue fallando, no relajar el predicado. La captura sintética de búsqueda incompatible ayuda visualizar el estado final sin exponer credenciales. No ejecutar otro build sin CI y coordinación/decisión.
