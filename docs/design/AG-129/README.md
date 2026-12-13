# Compras y proveedores · Negocio

Desde **Más → Operación → Compras y proveedores**, el propietario puede dar de alta a un proveedor, preparar un borrador de varias líneas por almacén, confirmar su costo o cancelar la orden conservando el historial. No se envía al proveedor, no registra pagos y no modifica existencias.

## Galería web

Pantalla de Negocio en Chromium y React Native Web con sesión, navegación, datos y respuestas simuladas. El ancho de escritorio corresponde al contenido. No son capturas nativas ni registros de una tienda real.

| Órdenes | Nueva compra | Proveedores |
| --- | --- | --- |
| ![Órdenes](ordenes-390-light.png) | ![Nueva](nueva-390-light.png) | ![Proveedores](proveedores-390-light.png) |
| ![Órdenes en oscuro](ordenes-390-dark.png) | ![Nueva en oscuro](nueva-390-dark.png) | ![Proveedores en oscuro](proveedores-390-dark.png) |

- 320 px · [Órdenes](ordenes-320-light.png) · [Nueva compra](nueva-320-light.png) · [Proveedores](proveedores-320-light.png)
- 1120 px · [Órdenes](ordenes-1120-light.png) · [Nueva compra](nueva-1120-light.png) · [Proveedores](proveedores-1120-light.png)

## Integración y alcance

- Medusa 2.22.3 y Mercur 2.4.1. El módulo existente `@agestyles/inventory-movements` expone un método de servicio con `@InjectTransactionManager`. La migración `Migration20261214010000` añade dos tablas propias. El único SQL de escritura se limita a estas tablas. No se modifican los núcleos ni se registran recursos públicos.
- El gateway de Negocio admite GET y POST en `/vendor/agestyles/procurement`. GET con `?access=1` comprueba la disponibilidad. GET devuelve directorio, últimas 100 órdenes y niveles de inventario asociados a la tienda. POST admite `supplier`, `draft`, `confirm` o `cancel`. El servidor valida el miembro propietario en cada petición y comprueba las relaciones de vendedor, artículo, ubicación y nivel al guardar y confirmar. No acepta vendedor, autor ni total del cliente.
- Referencia de proveedor única por tienda. Un reintento de borrador con la misma clave, autor y contenido devuelve la misma orden. Cambiar el contenido con la misma clave produce conflicto. El cliente conserva la clave mientras se mantenga el formulario abierto. Si se cierra tras perder la conexión, revisar las órdenes antes de repetir. La edición de líneas es local antes de guardar. Para corregir una orden guardada hay que cancelarla y preparar otra.
- Confirmación y cancelación bloquean la fila en PostgreSQL. La confirmación conserva el nombre y el costo exacto calculado en unidades menores. Una cancelación es terminal. Antes de implementar recepciones hay que añadir estados y bloquear la cancelación total de mercancía ya recibida.
- Para respetar los 64 KiB del gateway, el piloto acepta hasta 100 líneas por orden con identificadores de inventario de Medusa. El piloto usa autorización exclusiva de propietario. Quedan fuera delegación de costos, edición y archivo de proveedores, paginación histórica, recepción física e integración contable. Los planes comerciales no conceden acceso.

## Verificación y activación

El piloto está cerrado por defecto. Tras revisión y solo en una instancia desechable con la migración aplicada, configurar `AGESTYLES_PURCHASE_SELLERS` con los identificadores exactos de tiendas separados por coma y compilar Negocio con `EXPO_PUBLIC_PURCHASES=1`. Retirar la tienda del listado de la API cierra el acceso. No revertir la migración para desactivar la función, pues su reversión elimina las dos tablas.

Desde la raíz, con Node 24, dependencias instaladas y Docker para la prueba de persistencia, ejecutar

```sh
pnpm --filter @agestyles/inventory-movements build
pnpm --filter @agestyles/inventory-movements test
node --test apps/commerce-api/test/purchase-owner.test.mjs
node --test packages/inventory-movements/test/procurement-lab/persistence.mjs
```

La última prueba crea PostgreSQL 17 temporal sin red, usa el servicio compilado con un adaptador de transacción de MikroORM y prueba migración, reversión, aislamiento y reintentos. Para aprobar una activación falta el recorrido HTTP autenticado con dos vendedores, el gateway real y una prueba nativa de Negocio. Verificar que cancelar y confirmar mantienen intactos inventario, reservas y pagos.
