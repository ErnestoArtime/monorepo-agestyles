# AG-118 · Contrato Cuba para laboratorio desechable

**Solo prueba en memoria.** Desde la raíz de la rama de QA, con Node 24:

```sh
node --test apps/commerce-api/scripts/verify-android-commerce-lab.test.mjs apps/commerce-api/scripts/verify-android-cuba-profile.test.mjs
```

No usa variables reales, base de datos, Docker ni red. Lee como texto las cinco fuentes fijadas en el test, aplica transformaciones con recuento exacto en memoria y comprueba el contrato. No ejecuta los scripts transformados. Si cambia un ancla se revisa el contrato, no se relajan las aserciones. Los dos tests de preflight siguen validando la referencia española.

## Perfil de una futura ejecución, no conectado ni autorizado por este ensayo

1. Requiere un runner nuevo y efímero por perfil. Nunca reutilizar la BD española, caché, red de producción, volúmenes o secretos. PostgreSQL 17 nuevo en loopback 15472, base agestyles_mercur_lab y Redis vacío 16392; tras migraciones, cero regiones. Verificar identidad y aislamiento reales antes de cualquier escritura: las constantes del test **no** son verificación de infraestructura. Bloquear salida de red a proveedores, medios externos, correo, OTA y push. No lanzar si no puede verificarse.
2. Trabajar solo en una copia temporal antes de construir la imagen de prueba. Orden lógico de ci.yml: migraciones → seed.ts con perfil CU → obtener clave pública efímera y enmascararla → API local → verify-multistore-memberships.mjs con vendedores USD → approve-lab-sellers.ts → seed-lab-multistore-offers.ts perfil CU. No mezclar con España: los seeds comparten identificadores de vendedor, ubicación y SKU y pueden reutilizar filas. La referencia de transformación se llama plan en la prueba; no hay script de escritura ni workflow nuevos.
3. Datos esperados: una región USD con cu, proveedores locales pp_system_default y manual_manual. Comprobar que la región realmente expone countries.iso_2 y que CU está disponible. Ambos vendedores A2/B2 deben ofrecer Meridian en el catálogo, con stock, precio calculado y zona cu propia. Verificar 3 × 49 + 51 = 198 USD y dos opciones de envío de 7 USD, 212 USD antes de otros ajustes; si impuestos o promociones alteran el total, informar el desglose. La moneda CUP es de liquidación, no otra región. No consultar tasas externas. AG-78 comprueba aparte el importe congelado con tasa sintética.
4. Tienda: compilar solo tras verificar el contrato del API, con EXPO_NO_DOTENV=1, EXPO_PUBLIC_MEDUSA_URL=http://127.0.0.1:19081, clave pública del mismo job y sin canales externos. Instalar en un AVD limpio, usar adb reverse para 19081 y permitir HTTP solo en loopback del build de laboratorio. Verificar /health desde el AVD. La APK estática con commerce.invalid no sirve.
5. Buscar Meridian, elegir las dos variantes, entrar a entrega, rellenar una dirección inventada de Playa, comprobar 100→130→150→100 % sin enviar, validar texto, campos, cesta y continuidad del borrador. Detenerse ante pérdida de datos. Solo en laboratorio plenamente aislado podrá probarse el checkout posterior con comprador sintético único. Comprobar opción por tienda, dos pedidos hijos, propiedad y cantidades. No enviarse mensajes ni recibos externos, no usar cuentas existentes ni realizar pagos o devoluciones. No exportar credenciales, XML de la UI, imágenes con datos ni APK. Descartar el runner completo al terminar.

El contrato no demuestra que Medusa haya creado la región ni que Android haya conectado. Esas comprobaciones requieren el runner con PostgreSQL, Redis, Docker y emulador.
