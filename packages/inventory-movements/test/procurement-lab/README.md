# AG-119 · Proveedores, compras y costo (AG-79.5)

Laboratorio ejecutable, no activado. No registra módulos, no llama a la API, no crea tablas ni cambia inventario. Ninguna aplicación lo importa. Desde la raíz, con Node 24:

```sh
pnpm --filter @agestyles/inventory-movements test
```

El ensayo reutiliza las reglas de alta de AG-03. No añade un segundo inventario. En la base revisada, framework Medusa 2.22.3 y Mercur 2.4.1, revisar antes de integrar los puntos de extensión oficiales para esas versiones y contrastarlos con `apps/commerce-api/src/lib/vendor-inventory-movements.ts` y `apps/commerce-api/src/workflows/record-inventory-movement.ts`. Un flujo con compensación no demuestra por sí solo exclusión mutua ni atomicidad.

## AG-122 · Contrato de dominio

El archivo `src/procurement.ts` contiene funciones puras sin exportación desde el módulo de Medusa. Las pruebas enlazan una orden de dos líneas con `previewReceipt`. La confirmación congela proveedor, costos y cantidades, sin generar altas.

- El servidor suministra el ámbito de permisos, los identificadores, el listado de proveedores y el inventario autorizado. La referencia se normaliza en mayúsculas y permanece reservada al archivar. `saveSupplier` recibe nombre y referencia completos. El adaptador de edición deberá combinar cambios con el proveedor actual antes de llamar.
- Una orden usa una moneda y hasta 500 líneas. El costo unitario se recibe como cadena de 1 a 18 cifras positivas en unidades menores, sin fracciones ni ceros iniciales. Son límites provisionales del ensayo. La posición de cada línea queda fija al confirmar. El índice interno empieza en cero y el identificador de recepción en uno dentro de cada orden.
- Resolver reintentos por vendedor y clave **antes** de comprobar si la orden sigue abierta, previa autorización. Solo una recepción nueva y validada puede pasar su cantidad a `applyReceiptQuantity`. Nunca aceptar ese incremento directamente del cliente. El estado `closed` conserva la parte recibida. `cancelled` exige cero recepciones.
- Faltan persistencia, índices únicos, control de versión, autorización real, pruebas de concurrencia y coordinación transaccional con el movimiento de stock. Estas funciones por sí solas no impiden repetir una escritura. Las aplicaciones y la API siguen sin activar Compras.

## Condiciones para pasar del ensayo a un piloto

Cerrar estabilidad Android (arranque, cambio de letra en caliente, animaciones), OTA obligatoria y reversión con sesión y carrito intactos. Verificar la compra de dos vendedores, permisos, entrega parcial y devolución en entorno desechable. Después, revisión cruzada, autorización de migración, ensayo de restauración y primera tienda de prueba con activación explícita. Desactivar la escritura si falla la conciliación; conservar el historial. No cambiar precios ni saldos históricos automáticamente.

## Contrato propuesto para Negocio

1. **Proveedor.** Lista y edición en Compras; alta con nombre obligatorio, referencia local única por vendedor y contacto opcional. Archivar impide nuevas órdenes pero no borra el historial ni altera la copia del nombre en órdenes confirmadas. Nunca confundir proveedor con vendedor del marketplace.
2. **Orden.** Borrador editable → confirmada (congela proveedor, moneda, líneas, costo y cantidades) → parcial → recibida. Confirmar no aumenta existencias: la acción «Recibir todo» puede acompañar la confirmación, pero solo suma lo entregado. Cancelar antes de recibir o cerrar solo el pendiente; corregir entradas ya asentadas mediante contramovimiento auditado, nunca borrado. Estado global derivado de todas las líneas. Una línea por artículo y ubicación en esta fase, unidades enteras.
3. **API futura.** Bajo /vendor/agestyles: POST suppliers, PATCH suppliers/:id, POST purchases, POST purchases/:id/confirm, POST purchases/:id/lines/:line/receipts con {receipt_id, quantity}, POST purchases/:id/close y GET purchases/:id. Importes como cadenas enteras de centavos en JSON, bigint en el ensayo. Rechazar campos inesperados. La recepción inicial es de una línea por solicitud; no presentar un lote como atómico.
4. **Permisos.** Resolver actor y vendedor de la sesión en cada intento, incluso reintentos. Consultar proveedor, orden, línea, artículo y ubicación dentro del vendedor. Exigir permiso específico de compras y edición de inventario para recibir; separar consulta de costo del permiso de inventario y proteger exportaciones. No incluir costos en tiendas públicas. 403 sin permiso, 404 recurso fuera de alcance, 422 datos inválidos, 409 conflicto de estado o clave.
5. **Registro.** Clave única (seller_id, receipt_id) reservada al registrar la operación. Bloquear línea y nivel físico, releer reservas y saldo valorado bajo el mismo control de concurrencia que ventas y ajustes. Comparar huella canónica: misma intención devuelve el resultado original sin nueva alta; distinta, conflicto. Persistir actor, fecha UTC, referencia, alta, costo y resultado en una unidad atómica demostrable. Si hay varias transacciones, exigir diario durable de pasos, deduplicación del efecto y reconciliación al reiniciar antes de repetir. No admitir dos claves distintas para el mismo documento y renglón de entrega. Probar dos recepciones simultáneas del último saldo, caída después del alta, respuesta perdida y cruce de tiendas. Estas garantías **no** las proporciona la función pura.
6. **Costo.** Ejemplo sintético: dos unidades valoradas en total en 1 USD y dos nuevas de 1,25 USD dejan cuatro por 3,50 USD. El promedio móvil propuesto asigna 0,88 USD a la primera salida y conserva 2,62 USD. Aplicar solo al entregar, no al reservar; guardar costo histórico por línea para devolverlo proporcionalmente. Margen bruto = ingreso neto de descuentos de mercancía menos costo de salida; no beneficio neto. Sin valoración inicial, mostrar «Costo pendiente», no cero. Bloquear la primera recepción valorada hasta conciliar el saldo anterior. No mezclar CUP y USD ni duplicar unidades por divisa: una moneda de valoración por nivel; compras y ventas cruzadas quedan pendientes de política de cambio y tasa histórica congelada. Validar promedio frente a FIFO, flete y redondeo antes de activar.

## Qué aprovechar después

- Gastos: comprobante, categoría, moneda, autor y reverso; no volver a cargar la compra como gasto. Caja: conciliar por tienda, moneda y medio contra pagos verificados, distinguiendo cobros parciales y devoluciones. No abrir POS (AG-74).
- Familias: auditar AG-71/28/42 y la propuesta existente en simulación antes de asignar atributos al legado. No recrear Codificadores.
- Personalización y conectividad: revisar AG-80, sus plantillas, reserva de subdominio y catálogo de solo lectura de 14 días. No asumir DNS activo. Mostrar antigüedad y refrescar existencias antes de confirmar; nunca mandar compras acumuladas sin validar versión e idempotencia.
- IA: ampliar AG-38 tras validar el piloto y las cuotas. Extracción de factura a borrador revisable, nunca recepción o pago automático. Sin remitir comprobantes reales a terceros sin autorización.
