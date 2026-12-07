# AG-78 · Plan de despliegue (doble moneda CUP/USD)

Preparado el 7 dic 2026 por claude. **Paso 1 (API) ejecutado el 7 dic 2026** con autorización de Ernesto; gateways, webs y Android siguen sin hacer y necesitan su autorización.

## Estado de partida
- Producción corre `5736a2c` (API GHCR `sha-5736a2cb…-run-47390020812`, digest `45bd60be…`). El worktree de despliegue `~/proyectos/agestyles-deploy` está en ese commit.
- AG-78 es lo único que hay en `main` después de `5736a2c` (`10d549b`…`10b6bfc`, 43 archivos). **Sin migraciones**: todo va en `metadata` (tienda base, vendedor, pedido).
- La prueba con API real (PostgreSQL/Redis desechables) pasó con `verify-ag78-currency.ts`. No está probado en navegador ni Android.

## Antes de empezar (puertas)
1. **Revisión legal B1** sobre mostrar y cobrar precios en CUP (bloqueante según el tablero). Sin ese visto bueno, desplegar solo si Ernesto decide asumirlo.
2. **Revisión cruzada de Codex** (aviso ya en `docs/CODEX_HANDOFF.md`).
3. **CI verde** para el SHA exacto que se publique (`Monorepo checks`).
4. **Disco**: el VPS está al 96 % (≈9 GB libres). La imagen de la API pesa ≈2,6 GB y cada web se recompila: liberar espacio antes (sin `docker system prune`; por ejemplo retirar etiquetas de rollback antiguas con permiso de Ernesto).
5. Decidir los valores por defecto del diseño: tasa propia con banda ±25 % y permiso de Administración, USD por defecto, vigencia 24 h, tolerancia 1 %.
6. Hay tasa de la plataforma (AG-54, elTOQUE) en la tienda base: sin ella el selector CUP no aparece.

## Orden
Desplegar de dentro hacia fuera para que ninguna pieza nueva llame a una ruta que aún no existe.

1. **API** (rutas nuevas `/store/orders/:id/settlement`, `/store/agestyles/currency-rates`, `/vendor/agestyles/currency`, `/vendor/agestyles/cup-prices`, `/admin/agestyles/currency`; cambios en comprobantes, verificación, entregas y analítica):
   - Ernesto lanza **Actions → Publish commerce API image** sobre `main` y copia el tag `sha-<commit>-run-<id>-attempt-<n>`.
   - En el VPS, según `docs/runbooks/commerce-production-vps.md`, actualizar solo `commerce-api` con ese tag. Comprobar `healthy` y `/health`.
   - Los gateways aún no dejan pasar las rutas nuevas, así que nada cambia para los usuarios.
2. **Gateways** (comprador, negocio, administración): `git -C ~/proyectos/agestyles-deploy checkout --detach <commit de main>` y recrear los tres servicios (`up -d --force-recreate buyer-gateway seller-gateway admin-gateway`, solo esos). Reglas nuevas: comprador `/store/orders/:id/settlement` y `/store/agestyles/currency-rates`; negocio `currency` y `cup-prices`; administración `/admin/agestyles/currency`. Comprobar `/healthz` de negocio y administración (el de comprador no lo tiene).
3. **Webs**, compiladas en el worktree de despliegue con la configuración de producción (como en AG-82): Tienda (`buyer-web`) y Negocio (`seller-web`). Catálogo (`storefront-web`) **no cambia**. Antes de compilar, etiquetar las imágenes actuales como `agestyles/{buyer,seller}-web:rollback-before-ag78`. Comprobar `/healthz` (18083 Tienda, 18085 Negocio).
4. **Android**: las APK 1.5.4/1.3.4 no traen AG-78. Hace falta una versión nueva (Tienda 1.6.0, Negocio 1.4.0) si se quiere en móvil; es un paso aparte.

## Comprobaciones después (solo lectura salvo lo indicado)
- `GET https://agestyles-api.eav-labs.com/store/agestyles/currency-rates` devuelve `platform` y `offer_prices`.
- Tienda: aparece el selector USD/CUP y los precios muestran las dos monedas; la ficha cita la tasa.
- Negocio: «Moneda y tasa» carga; Administración › Moneda carga.
- Con cuentas de prueba (escribe datos, pedir permiso): una tienda fija su tasa dentro de la banda, un comprador elige «Pagar en CUP» en un pedido de prueba y sube un comprobante, Administración lo verifica.

## Vuelta atrás
- **Webs:** `agestyles/{buyer,seller}-web:rollback-before-ag78` y `up -d --no-build` de cada servicio.
- **Gateways:** `git -C ~/proyectos/agestyles-deploy checkout --detach 5736a2c` y recrear los tres. Las rutas nuevas quedan inaccesibles.
- **API:** volver al tag `sha-5736a2cb…-run-47390020812` (`AGESTYLES_IMAGE_TAG`), `pull` y `up -d --no-build commerce-api`.
- **Datos:** no hay migraciones que deshacer. Un pedido ya pagado en CUP conserva su `metadata.agestyles_settlement`; la API anterior lo ignora y el comprobante en CUP quedaría pendiente de verificación manual por Administración, que debería comprobar el importe a mano.

## Riesgos conocidos
- Tarjeta y carrito usan la tasa de la plataforma (no el precio fijo ni la tasa propia de cada tienda); la ficha y el pago sí.
- Un descuento entra en la parte que se convierte a CUP.
- Sin tasa en la tienda base, las tarifas de entrega escritas en CUP dejan sin entrega a domicilio a esa tienda.
- No probado: conversión de entregas y panel en CUP sobre la API real, navegador, Android.
