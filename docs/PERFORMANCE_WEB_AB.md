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

Perfiles comparables: 360×800 táctil, 1440×900 desktop, tema claro, preferencia de movimiento normal y reducido (se verifica media query), contexto nuevo/reutilizado. 10 o 20 repeticiones por grupo: 16 grupos por revisión, 160 o 320 muestras. Ambas revisiones necesitan matriz completa, mismo título/ruta/configuración/identidad, sin fallos de página, overflow, origen no permitido o errores de búsqueda. Un resultado faltante o distinto implica **no comparable**, no autoajustar filtros/contrato.

## Seguridad del navegador y resultados

UID exclusivo con firewall OUTPUT IPv4/IPv6 sin salida externa, contextos limitados a orígenes loopback, service workers/WS bloqueados. Preflight real antes de build: el pequeño GET exacto de metadata de la descarga Android de Negocio se satisface con JSON ficticio 0.0.0 por route.fulfill y CORS local; APK, POST y query diferente siguen rechazados. No hace ninguna petición a Descargas ni a otros servicios públicos.

**Sin trace crudo de Playwright** ni siquiera público: puede contener bearer/headers. Las capturas corresponden solo a seed ficticio de productos/usuarios; el login se captura antes de llenar los campos. Estado autenticado privado temporal en el UID, nunca se sube. El artefacto permite únicamente PNG y report/setup-diagnostic/setup-failure JSON de la sesión, además de manifiesto fixture, versiones, revisiones y tamaños de bundle. El cleanup borra el archivo de estado y los servicios temporales; el runner efímero se destruye, sin contenedores/imágenes publicados.

## Informe A/B

El comparador exige la misma identidad del candidato API, baseline/candidato, fixture, browser/Node/runner, cachePolicy, tracePolicy, escenarios y N. No mezcla grupos; calcula mediana por grupo y cambio porcentual relativo al baseline solo si la base es >0. El p95 se omite con N<20. La mediana de 10 repeticiones es exploratoria. Transferencia hasta título listo (no toda página), heap JS CDP (no RSS), tiempo de búsqueda y conteo de solicitudes son métricas distintas. Los archivos de bundle se reportan aparte con bytes exactos. No extrapolar a red móvil real, producción ni a todas las pantallas.

Activación: desde el workflow manual, baseline exacto anterior, candidato exacto con CI verde, 10 o 20 repeticiones. Coordinar el runner con las pruebas Android; no lanzar a la vez. No hay trigger de push. Cualquier incompatibilidad de cliente histórico, seed, consentimiento o búsqueda impide la comparación y queda en diagnóstico seguro.

## Evidencia previa (AG327)

El piloto actual d5e99d7c/53270142305 pasó 24 muestras de dos apps y tres anchos, claro/oscuro, un ensayo por contexto. Es una medición de estado actual, no una comparación. A/B requiere esta nueva matriz equivalente. Para ficha de producto/galería (4/12/30 imágenes), preparar fixture adicional determinista y escenarios propios; no inferir resultados de galerías desde Home/Productos.
