
## Parche de Mercur 2.4.1 (AG-198)

- **Fallo:** `complete-cart-with-split-orders` empareja cada línea del pedido con su oferta por posición, y Medusa devuelve las
  líneas en otro orden. Con dos productos distintos de una tienda se reservaban cantidades cruzadas y el pedido no se podía
  despachar (`create-shipment` no encuentra el artículo).
- **Por qué un parche:** ningún gancho del flujo actúa entre crear el pedido y reservar. `patches/@mercurjs__core@2.4.1.patch`
  toma solo el emparejado por identificador de línea que Mercur publicó en 2.5.0.
- **Vuelta atrás:** al subir a `@mercurjs/core` 2.5.x se borra el parche y su entrada en `pnpm-workspace.yaml`. No se sube ahora
  porque 2.5 cambia también comisiones, reservas por canal y grupos de pedidos.
