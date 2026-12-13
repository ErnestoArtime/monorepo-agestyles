# AG-120 · Revisión de las ramas de Dot

La copia local partía de `fd51cdd`. Los diez commits nuevos de `main` hasta `62a0dfd` documentaban AG-115 a AG-119. [CI anterior](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/49097729266). Se conservaron los commits originales de nueve ramas mediante cuatro fusiones.

| Fusión | Rama y punta | Contenido |
|---|---|---|
| e3389f6 | qa/android-capturas-20261212 · 56ebcfa | [Capturas Android](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/48995645276) |
| cb8e14f | lab/ag79-recepcion-costos-20261213 · 4411ef9 | [Recepción parcial, inventario valorado y margen](../../packages/inventory-movements/test/procurement-lab/README.md) solo en pruebas |
| 2809148 | qa/ag-118-cu-http-20261213 · fa16d5f | Incluye qa/ag-118-comercio-aislado (07ae6dc) y qa/ag-118-cu-dry-run (8fd83c3). [Compra cubana HTTP](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/49111850157) |
| f81e69e | qa/ag116-android-cuba-form-20261213 · 8b8c4ad | Incluye fix/ag-116-android-motion (16ef76e), qa/agestyles-ota-rollback-20261213 (dc6105c) y qa/android-lab-ag117-20261213 (92a3f7c). [Android 16 y OTA en laboratorio](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/49095280626) |

Los conflictos afectaron solo al registro de turnos. Se conservaron ambos lados. En `e69dd79` se corrigió el formato de cinco archivos. El tablero recuperó el título y conserva una sola fila de AG-117. La rama antigua de Claude `claude/ag77-revision-movil` contiene únicamente notas de publicación 1.5.4 y 1.3.4 y queda fuera de esta integración.

## Hallazgos y límites

- AG-116 comparte la animación de carga y ajusta las mediciones del texto en Android sin recargar JavaScript. Sigue pendiente verificar por qué se vuelve de Entrega a Catálogo al pasar al 115 % y si se conserva el borrador. El registro original anotó un 429 de Maven. El [job posterior consultado](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/49118942952/job/151137597402) se detuvo al comprobar el aislamiento del emulador, antes de instalar las APK. No se relajaron los controles.
- AG-117 cubre reversión firmada y retirada de mínimos por HTTP. Falta validar en binario el mínimo obligatorio, la sesión y el carrito. No promover las candidatas basándose en el ensayo x86_64.
- AG-118 rechaza comprobantes nuevos y verificaciones pendientes en pedidos cancelados. Repetir la verificación ya completada devuelve el resultado previo sin volver a emitir el evento. Dos solicitudes simultáneas aún podrían leer el estado pendiente antes de escribir. Antes del despliegue, probar revisión concurrente, cancelación entre lectura y escritura, deduplicación del aviso y devoluciones. El ensayo HTTP no cubre el formulario Android.
- AG-119 ensaya el coste medio ponderado y separa CUP de USD. Para activar compras faltan reglas aprobadas, persistencia, permisos y atomicidad con inventario. No se activaron módulos ni el punto de venta.
- AG-115 sigue pendiente. La lectura directa del VPS confirmó el 98 % de ocupación. Sin limpieza de datos, copias ni versiones de reversión.

## Comprobaciones sobre la integración

- 27 pruebas de actualizaciones, interfaz, inventario, compra y perfil Cuba. 93 de API y perfil Cuba, cuatro compartidas con la primera tanda. Total de 116 pruebas distintas aprobadas.
- La instalación local de Medusa tenía un enlace roto. La API se comprobó con Node 24 y Medusa 2.22.3 de una imagen local en un contenedor desechable de solo lectura y sin red, montando el código y las pruebas integradas. La prueba de configuración se repitió con los dos archivos .env.example que no incluía la imagen. Se validó TypeScript de la API con 1320 MiB de memoria de Node.
- TypeScript de Tienda, Negocio, buyer-experience, ui-native e inventory-movements. ESLint y Prettier en los archivos de código modificados. YAML y sintaxis Bash de cinco workflows, sintaxis de Python, Bash y adaptador de Expo.
- No se ejecutó el formulario nativo ni se modificaron producción, los mínimos activos o las APK públicas. Queda revisión cruzada según el tablero.

[Monorepo checks de main en c3c99c2](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/49170380564) terminó en verde. Incluyó las comprobaciones del código integrado, la API con PostgreSQL desechable, los comprobantes manuales, Lighthouse y las exportaciones web de Tienda y Negocio. El ensayo del formulario nativo de AG-116 se ejecuta por separado.
