# AG-77 · Tarifas de entrega por municipio o distancia

Pedido de Ernesto (27 nov y 1 dic 2026): las tiendas y el marketplace definen cuánto cuesta la
entrega según el municipio de La Habana o la distancia entre la tienda y la dirección; **las dos
maneras, configurables desde Administración**. Implementado en la rama `claude/ag77-revision-movil`.

## Cómo funciona

Administración elige para todo el marketplace uno de tres modos:

| Modo | Precio de la entrega a domicilio |
|---|---|
| **Precio fijo** | El de la opción «Entrega a domicilio» de cada tienda (como hasta ahora) |
| **Por municipio** | Tabla de los 15 municipios; un municipio sin precio significa «no se entrega allí» |
| **Por distancia** | `base + km × precio por km`, con distancia máxima opcional |

- La distancia es en línea recta (haversine) entre el punto de la tienda («Información de la
  tienda») y el punto que el comprador marca en el mapa de su dirección, redondeada a décimas de km.
- Administración decide si **las tiendas pueden poner sus propios precios**. Si sí, cada tienda
  elige «Usar mis propios precios» en Negocio → Entrega a domicilio; si no, cobra los del marketplace.
- Los precios están en US$ (la moneda del carrito).

## Piezas

- **Reglas puras** `packages/domain/src/delivery.ts` (+ `havana.ts` con los municipios), con prueba
  `test/delivery.test.ts`. La misma función calcula en la API y en las apps.
- **Proveedor de envíos propio** `apps/commerce-api/src/modules/delivery-fulfillment` (identificador
  `agestyles_delivery`, junto al manual). Punto de extensión admitido de Medusa 2.22.3: la opción pasa
  a `price_type: calculated` y el proveedor implementa `calculatePrice`. Sin tocar Medusa ni Mercur.
- **Contexto del cálculo** `workflows/hooks/delivery-pricing-context.ts`: un proveedor no puede leer
  otros módulos, así que el hook `setCalculatedShippingPricingContext` de
  `listShippingOptionsForCartWithPricingWorkflow` le entrega, por almacén, el modo, los importes y el
  punto de la tienda. Si falla, no bloquea el pago: solo deja sin precio las entregas calculadas.
- **Datos** sin migración: ajustes del marketplace en `store.metadata.agestyles_delivery`; precios
  propios de la tienda en `seller.metadata.agestyles_delivery`.
- **Rutas**: `GET/POST /admin/agestyles/delivery`, `POST /admin/agestyles/delivery/options`
  (`apply`/`restore`), `GET/POST /vendor/agestyles/delivery`; reglas en los gateways de
  administración y de tienda.
- **«Aplicar a las tiendas»** (Administración → Entregas) convierte todas las opciones «Entrega a
  domicilio» (código `delivery` o ese nombre) a calculadas, activa el proveedor en su almacén y
  guarda su precio fijo en `data.fixed_amount`; «Volver a precios fijos» lo restaura. Repetible; hay
  que repetirlo cuando entra una tienda nueva (la recogida nunca cambia).
- **Tienda**: `/store/agestyles/shipping-options` calcula el importe con las mismas reglas y, cuando
  una tienda no llega, devuelve el motivo (`delivery_unavailable`) en español para mostrarlo. Al cambiar
  la dirección, Medusa recalcula el método elegido o lo quita si ya no hay cobertura.
- **Dirección**: municipio de La Habana en lugar de país/provincia/código postal; punto en el mapa
  opcional (`MapPicker`) guardado en `shipping_address.metadata.location` y en las direcciones guardadas.

## Verificación

- Pruebas unitarias de las reglas (modos, tablas, validaciones, distancia, límites).
- Con PostgreSQL, Redis y la API reales en contenedores aislados (sin tocar el laboratorio ni
  producción): `scripts/verify-delivery-pricing.mjs` en los tres modos (precio por municipio con
  precio propio de una tienda, reprecio al cambiar la dirección, método quitado sin cobertura, entrega
  rechazada con 400, distancia con punto/sin punto/demasiado lejos, precio fijo) y `apply` → `restore`
  → `apply` de las opciones. Añadido a CI como paso «Verify delivery pricing…».

## Pendiente de Ernesto

1. Elegir el modo inicial y los precios por municipio (o base y precio por km).
2. Decidir si las tiendas pueden poner sus propios precios.
3. Autorizar el despliegue (API con el proveedor nuevo, gateways, webs) y, después, pulsar «Aplicar a
   las tiendas» en Administración → Entregas.
4. Que cada tienda marque su ubicación en el mapa si se usa «Por distancia».
