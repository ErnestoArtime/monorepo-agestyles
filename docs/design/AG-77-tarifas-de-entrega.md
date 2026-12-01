# AG-77 · Tarifas de entrega por municipio o distancia

Pedido de Ernesto (27 nov 2026): las tiendas y el marketplace definen cuánto cuesta la entrega,
según el municipio de La Habana o la distancia entre la tienda y la dirección. **Sin implementar:
falta elegir la opción.**

## Hoy

Cada tienda tiene opciones de envío de precio fijo («Entrega a domicilio», «Recogida en tienda»).
El precio no cambia con la dirección.

## Opciones

| | A · Por municipio (recomendada) | B · Por distancia |
|---|---|---|
| Dato necesario del comprador | Municipio (ya se pide en el checkout) | Punto exacto en el mapa en cada dirección |
| Dato necesario de la tienda | Tabla de 15 precios | Ubicación de la tienda, precio base y precio por km |
| Cálculo | Consulta en la tabla | Distancia en línea recta (la ruta real pide un servicio externo de pago o propio) |
| Lo que ve el comprador | Precio claro y predecible | Precio que cambia con cada punto |
| Riesgo | Municipios grandes con precio único | Puntos mal puestos y reclamaciones |

## Diseño propuesto (A)

- Tabla del marketplace (Administración) como valor por defecto y tabla propia opcional de cada
  tienda en Negocio. Un municipio sin precio significa «no entregamos ahí».
- Cálculo en el servidor con un proveedor de envíos propio de Medusa (`calculatePrice` sobre el
  municipio de la dirección del carrito), punto de extensión admitido; sin tocar el núcleo.
- La opción «Entrega a domicilio» pasa de precio fijo a calculado; «Recogida en tienda» sigue a 0.
- Pruebas: precio por municipio, prioridad tienda → marketplace, municipio sin cobertura, carrito
  de varias tiendas y cambio de dirección después de elegir envío.

## Decisiones de Ernesto

1. Municipio (A) o distancia (B).
2. ¿La tienda puede cambiar los precios del marketplace, o solo la administración?
3. Precios iniciales por municipio.
4. Moneda de la entrega (hoy USD).
