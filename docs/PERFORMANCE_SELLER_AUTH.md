# AG-319 · Diagnóstico de entrada a Negocio, laboratorio

Este trabajo continúa AG-315 sin lanzar otro build completo independiente.
Los tres pilotos previos verificaron API, PostgreSQL/seed, SQL de imágenes,
pasarelas y exports reales; Chromium llegó a portada poblada de Tienda, pero la
etapa amplia `seller-login` falló con TimeoutError. No hay línea base de UI.
El runner anterior terminó y el artefacto no contiene exports ni imagen API.

## Verificación HTTP de menor coste

La prueba se ejecuta contra el mismo API y las mismas tiendas ficticias
que ya levanta el CI normal, coordinada con AG-317. No se crea workflow adicional.
No usar URL de producción, ni claves, contraseñas o datos reales.

```sh
# Después de migrate, seed, arranque API y preparación de ofertas/roles de prueba.
# Cargar las variables sintéticas del laboratorio actual; el probe rechaza
# configuración que no marque explícitamente el entorno desechable.
AGESTYLES_CI_DISPOSABLE=true \
  node tools/performance/seller-auth-probe.mjs
node --test tools/performance/seller-auth-probe.test.mjs
```

El proceso exige `AGESTYLES_LAB_SEEDED_PASSWORD` de la semilla vigente y
`EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY` del laboratorio, nunca las imprime.
Solo permite:

- API directa `http://127.0.0.1:19081`.
- Pasarela local real `http://127.0.0.1:19183/negocio` (origen navegador
  `http://127.0.0.1:18085`), arrancada temporalmente por el diagnóstico
  y cerrada en finally.

Secuencia: confirmar vendedor ajeno ficticio, autenticación member de Sole Society,
GET memberships, POST selección de tienda (solo contexto de sesión desechable),
GET rol con is_owner/manage, GET products con datos, denegación de inventario ajeno.
La pasarela también debe aprobar los OPTIONS CORS de login/membresía/selección/rol
y devolver el mismo número de productos y membresías. Cualquier error invalida
la prueba. No hay mutación de inventario, pedido, precio, rol o pago. Se imprime
únicamente JSON con etapa, status HTTP, duración, conteos sintéticos y ok.
El token se conserva solo en memoria y no se serializan errores ni payloads.

Verificación inicial: tres pruebas Node con respuestas completamente ficticias
(orígenes restringidos, CORS y rol/denegación, error sin exposición). No equivale
a la aceptación HTTP real hasta concluir el CI compartido.

## Instrumentación de navegador (sin nuevo piloto)

El código de `apps/business-app/app/entrada.tsx` explica AG-202: `/` también
corresponde a Resumen, por eso existe `/entrada` explícita. El nuevo guion
`tools/performance/web-pilot-session.mjs` navega a `/entrada`, exige la ruta
real y separa las etapas del login:

1. Tienda lista con título auténtico del seed.
2. Entrada: ruta final y respuesta HTTP, captura **solo antes de introducir
   correo o contraseña**. Nunca trace ni captura después de rellenarlos.
3. Presencia visible de cada input y botón, llenado, submit por UI.
4. Selección de Sole Society (si hay selector) o apertura automática, luego
   esperar el dashboard autenticado; no basta con desaparecer el selector.
5. Productos: título del seed de la tienda, ruta `/products`, sin orígenes
   externos; solo entonces guardar storageState privado para el banco.
6. Emitir en `setup-diagnostic.json` tiempos y éxito/fallo de cada etapa,
   path permitido y status de las respuestas relevantes de member, admin y
   buyer. No guardar headers, cuerpos, credenciales, querystrings o valores
   de los inputs. El estado de sesión no se incluye en los artefactos.

El timeout anterior podía corresponder a navegación, locator, submit o
selección; `/entrada` es una hipótesis de diagnóstico, no un bug de producto
confirmado. La instrumentación no modifica la aplicación ni su autenticación,
no inyecta tokens y no relaja el usuario dedicado/firewall IPv4/IPv6 del runner.

No disparar el workflow pesado por cambios de este guion. Primero confirmar
el probe HTTP real y conservar la evidencia de CI normal. Si falla allí,
resolver el HTTP/fixture específico. Si pasa, la siguiente verificación de ruta
requiere un lab con exports reales o un único piloto controlado e instrumentado;
no existe imagen/exports reutilizable del runner anterior. No declarar capturas
o rendimiento antes de completar escenarios reales.
