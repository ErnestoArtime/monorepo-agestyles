# AG-78 · Doble moneda CUP/USD

**Estado:** propuesta para decisión de Ernesto (2 dic 2026). Nada implementado.
**Origen:** análisis de TuMiPymeOnline (1 dic 2026): cada negocio fija su tasa, la web muestra los precios en dos monedas, el visitante elige en cuál los ve y en el pedido el cliente elige en cuál paga. Solo lo vimos en su web pública, no en su panel.

## 1. Lo que ya tenemos (no empezamos de cero)

| Pieza | Estado | Dónde |
| --- | --- | --- |
| Tasa CUP por USD de la plataforma, automática desde elTOQUE con respaldo manual y validaciones (rango, 48 h, salto del 25 %) | Desplegada (AG-54) | `lib/exchange-rate.ts`, `lib/eltoque-rates.ts`, `jobs/sync-eltoque-rate.ts`, `GET /store/agestyles/exchange-rate` |
| Equivalente «≈ 19.775 CUP» junto al precio en USD, con la fuente citada | Desplegada en Tienda y Catálogo | `packages/domain/src/exchange-rate.ts`, `use-cup-rate.ts` |
| Pago manual con `currency_code` libre por comprobante | Integrada (AG-73) | `packages/manual-payments` |
| Mensaje de pedido por WhatsApp | Existe en el checkout | `domain/src/whatsapp.ts`, `lib/order-whatsapp.ts` |

**Límite de fondo (AG-54):** Medusa 2.22.3 no tiene la moneda `cup`. Todo el dinero real (precios, carritos, pedidos, comisiones) está en USD. Esta propuesta no cambia eso.

**Lo que falta** es que CUP deje de ser solo informativo: que la tienda pueda fijar su propia tasa y precios en CUP, que el comprador elija en qué moneda paga con el importe cerrado, y que el panel hable en la moneda de la tienda.

## 2. Decisión de diseño

**USD es la moneda contable; CUP es una moneda de liquidación derivada.** El importe del pedido sigue en USD dentro de Medusa. Cuando alguien paga o ve precios en CUP, el importe se calcula con una tasa y esa tasa **se congela en el pedido**.

Se descarta registrar `cup` como moneda de Medusa: obliga a tocar el núcleo, duplica precios por región y rompe comisiones, comparación entre tiendas y el resumen global.

Todo se guarda en `metadata` (sin migraciones), como en AG-77.

## 3. Reglas

### 3.1 Tasa efectiva
1. **Tasa de la plataforma** (elTOQUE o manual de Administración). Es la base.
2. **Tasa propia de la tienda** (opcional), en `seller.metadata.agestyles_currency = { cup_per_usd, follow_platform }`.
   - Si `follow_platform` es verdadero o falta, se usa la de la plataforma, con un ajuste porcentual opcional (por ejemplo +2 %).
   - Si la tienda fija un valor fijo, debe estar dentro de una **banda de seguridad** respecto a la plataforma (propuesta: ±25 %, la misma que ya se usa contra saltos). Fuera de la banda se rechaza con un mensaje.
   - Administración puede desactivar las tasas propias: «Las tiendas pueden fijar su tasa» (igual que en Entregas).
3. Redondeo configurable (propuesta: a 5 CUP) aplicado **solo a importes a cobrar**, no a la tasa.

### 3.2 Precios en CUP por artículo (opcional)
Una tienda puede indicar un precio propio en CUP para una oferta. Se guarda en los metadatos de la oferta del vendedor (`cup_price`). Si existe, manda sobre `usd × tasa`. Si cambia la tasa, ese precio **no** se mueve: es el que la tienda quiere cobrar.

> Comprobar antes de implementar que la oferta de Mercur admite `metadata` y que `GET /store/offers` la devuelve. Si no, la alternativa es `variant.metadata` con clave por tienda.

### 3.3 Qué ve el comprador
- Selector **USD / CUP** (guardado en el dispositivo y, si hay sesión, en su cuenta). Por defecto USD hasta que Ernesto decida otra cosa.
- Con CUP elegido, la moneda principal de tarjetas, ficha, carrito y checkout es CUP y USD pasa a línea secundaria. La tasa usada se cita («Tasa de la tienda» o «Tasa informativa · Fuente: elTOQUE»).
- En carritos con varias tiendas, cada tienda usa su propia tasa efectiva. El total del carrito se muestra por tienda y la suma solo cuando todas usan la misma.

### 3.4 Pagar en CUP (checkout y pago manual)
- En el paso de pago, por cada tienda: «Pagar en USD» o «Pagar en CUP».
- Al elegir CUP se crea en el pedido `metadata.agestyles_settlement = { currency: "cup", rate, amount, rounding, locked_at, valid_until }` con el importe ya calculado.
- Vigencia propuesta: 24 horas. Pasado ese plazo la tienda decide aceptar el pago a la tasa cerrada (por defecto) o pedir recálculo.
- El comprador sube su comprobante (AG-73) con `currency_code: "cup"` y el importe pagado. La verificación compara con `amount` del snapshot (tolerancia propuesta del 1 %) y avisa si no coincide. **Administración o la tienda siguen verificando a mano**: no se confirma ningún pago de forma automática.
- Las instrucciones de pago de cada tienda muestran el importe en la moneda elegida.

### 3.5 Panel de la tienda y administración
- Selector de moneda en Resumen y Estadísticas. Los pedidos pagados en CUP se convierten con **su tasa congelada**; los demás, con la tasa efectiva actual y la etiqueta «equivalente».
- Comisiones, planes y suscripciones siguen en USD.
- Entregas (AG-77): una tienda puede escribir sus tarifas en CUP. Se guardan en CUP y el proveedor `agestyles_delivery` las convierte a USD en cada cotización con la tasa efectiva (la opción de envío de Medusa ya se reprecia así). Fase 3.

### 3.6 POS (AG-74, aparcado)
Al retomarlo: moneda con la que se cobra, importe recibido y vuelto, usando la misma tasa efectiva. No requiere nada más.

## 4. Fases

| Fase | Entregable | Cierre |
| --- | --- | --- |
| 1 | Tasa de la tienda (con banda de seguridad y permiso de Administración) y selector USD/CUP del comprador con CUP como moneda principal | Pruebas del dominio; Chromium con tasa propia y de plataforma |
| 2 | Pago en CUP: snapshot en el pedido, instrucciones y comprobante en CUP, verificación con tolerancia | API real con pedido multitienda: dos tasas, dos importes |
| 3 | Panel en CUP, tarifas de entrega en CUP, precio en CUP por artículo | Comparación de totales y reprecio al cambiar la tasa |

## 5. Pruebas mínimas
- Dominio: tasa efectiva, banda, redondeo, conversión ida y vuelta sin pérdida visible, `cup_price` frente a `usd × tasa`.
- API real (PostgreSQL y Redis desechables): pedido multitienda con tasas distintas; el snapshot no cambia aunque cambie la tasa después; comprobante en CUP con importe fuera de tolerancia queda marcado.
- Aislamiento: una tienda no lee ni cambia la tasa de otra; Administración sí.
- Chromium: selector, carrito, checkout y tema claro/oscuro.

## 6. Riesgos
- **Tasa y cumplimiento:** mostrar y cobrar precios en CUP puede tener implicaciones fiscales o de normativa que no hemos evaluado. Pasa por la decisión legal B1; esta propuesta no da asesoramiento legal.
- **Volatilidad:** una tasa vieja puede perjudicar a la tienda o al comprador. Por eso hay vigencia, congelación y banda.
- **Tiendas que manipulan la tasa:** la banda y el permiso de Administración lo limitan, y la tasa usada siempre se cita.
- **Confusión de dos monedas:** una sola moneda principal visible en cada momento; la otra, en gris.
- **Suma de pedidos con tasas distintas:** nunca se suman CUP de tasas distintas sin decirlo.

## 7. Decisiones que necesito de Ernesto
1. ¿Las tiendas pueden fijar su propia tasa, o todas usan la de la plataforma con un ajuste?
2. ¿Moneda por defecto del comprador: USD o CUP?
3. Vigencia del importe cerrado (propuesta 24 h) y tolerancia del comprobante (1 %).
4. ¿Se permite `cup_price` por artículo en la primera versión o se deja para la fase 3?
5. ¿Se publica antes la revisión legal B1 sobre precios en CUP?

## 8. Archivos previstos (sin escribir aún)
`packages/domain/src/exchange-rate.ts` (tasa efectiva, redondeo, snapshot), `apps/commerce-api/src/lib/store-currency.ts`, rutas `/vendor/agestyles/currency` y `/admin/agestyles/currency`, selector en `packages/buyer-experience` y `apps/storefront-web`, pantallas `app/store-currency.tsx` y un apartado en Administración → Entregas o Tasa, y reglas en los gateways correspondientes (revisar **antes** de publicar: en AG-77 faltaron).
