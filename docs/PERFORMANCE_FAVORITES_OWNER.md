# AG-335 · Favoritos: no cruzar propietarios ni confundir lectura fallida con lista vacía

## Fallos reproducidos antes de editar

Revisión cruzada con React Test Renderer 19.1.0 y fuente exacta de base `066ba54b` y luego `f27dd3d6` (AG334):
- Owner A tiene only-a, B tiene only-b. Se pide B, lectura B demora. El provider cambiaba la referencia de dueño sin vaciar el estado o deshabilitar el botón. Una pulsación escribe only-a y el nuevo favorito bajo B; al concluir lectura B pierde only-b. Reproducido en ambos commits, no introducido por AG334.
- Lectura B rechazada temporalmente se trataba como `[]`; la transferencia desde invitado escribía sobre B y borraba invitado aunque nunca se leyó B. Datos B perdidos en el fixture previo.
- La pantalla guardaba productos y quickview en estado propio, por lo que era necesario no dibujar ese estado para otro owner, incluso antes del efecto que lo limpia.

## Protección

- Distinguir restauración inicial (`restored`) de disponibilidad de lista del dueño actual (`ready`). En el observador CustomerProvider, solo este gate cambia y se sincroniza en layout effect; no cambia flujo de auth, tokens, carrito, login/logout o cuenta. Sesión desconocida/offline conserva último dueño como antes cuando se puede leer su lista.
- Al cambiar dueño conocido, vaciar lista y marcar no lista antes de nueva lectura. Una generación invalida respuestas y handlers anteriores; se bloquean pulsaciones durante transición, y handlers retenidos de una generación anterior tampoco pueden escribir después de nueva lista lista.
- Cola de almacenamiento compartida por el namespace de favoritos: escrituras de un toggle capturan explícitamente la clave del owner al iniciar; no dejan sobreescribir estado de otro owner cuando concluyen. Una transferencia invitado→owner que ya comenzó a persistir termina antes de lecturas siguientes; si se vuelve obsoleta antes de escribir, no consume invitado. Misma cola para olvidar favoritos de una cuenta eliminada.
- Lectura fallida o JSON no-array no implica vacío: no escribir ni consumir invitado si faltó leer datos. Si lectura o escritura de transición falla, lista no editable, mensaje y reintento. Reintentar relee, no vuelve a guardar una lista incompleta. Ausencia real de clave sigue siendo lista vacía editable. Mantener lista y orden de persistencia como arrays; Set AG334 para consultas.
- La pantalla de Favoritos muestra solo los productos cargados para el `ownerScope` visible y listo. Quickview capturado con el mismo scope no puede reaparecer en otro dueño; oculto durante transición. Error de almacenamiento ofrece Reintentar de lectura local, no la solicitud de catálogo; solicitudes existentes siguen sólo tras ready.

## Evidencia aislada

`tools/performance/favorites-owner-fixture.mjs`: React Test Renderer 19.1 real, ejecuta fuente exacta de FavoritesProvider y ruta FavoritesScreen/FavoriteProducts. AsyncStorage, SDK/RN/UI, datos, red y observador de sesión simulados; este último replica el gate de CustomerProvider. Se usaron solo identificadores sintéticos y renderer temporal.

5 escenarios, 44 operaciones de almacenamiento fijadas por el fixture:
1. A→B con lectura suspendida→C: no estado visible A/B, no escritura B, click durante transición y handler antiguo tras C listo ignorados; quickview anterior oculto, C recibe guest una vez y muestra únicamente sus productos.
2. Escritura C suspendida→D: clave capturada C; D no ve ni escribe C; al liberar escritura C, D carga su propio estado.
3. Dos cambios del mismo dueño se serializan; el segundo no comienza antes del primero. Fallo de última escritura revierte cambios optimistas sin tocar otro dueño.
4. Signout y nuevo favorito invitado, transferencia a B ya comenzada→C: B recibe invitado, luego C lee solamente su estado; invitado no se duplica.
5. Lectura D fallida: listo=false, error presente, pantalla sin productos/modal, toggle no escribe, disco D intacto; botón Reintentar recupera D. Owner verdaderamente ausente queda listo/vacío y acepta primer favorito.

Estado final: A=only-a; B=only-b,new-guest; C=only-c,guest,new-c; D=only-d,d1,d2; invitado vacío. Nuevo owner vacío acepta first-empty. Repetido fixture AG334: 0 renders de consumidores por 40 cambios ajenos ×9; 13 escrituras anteriores y lookup idénticos. Cross-test independiente confirmó ambas reproducciones resueltas.

Repetir en copia local con dependencias temporales (no añadidas al proyecto):

```sh
d=$(mktemp -d)
npm install --prefix "$d/deps" --no-save --no-package-lock react@19.1.0 react-test-renderer@19.1.0 esbuild@0.27.0
node tools/performance/favorites-owner-fixture.mjs "$PWD" "$d/deps"
node tools/performance/provider-render-fixture.mjs "$PWD" "$d/deps"
```

Límite: AsyncStorage no ofrece transacción durable multi-clave. El fixture comprueba concurrencia dentro del proceso, lecturas fallidas y rollback de escritura puntual; no reclama atomicidad de migración invitado ante apagado del proceso o fallo justo después de persistir owner y antes de borrar invitado. Esas pruebas de interrupción persistente deberán diseñarse por separado antes de afirmar resiliencia total. No se probaron navegador/Android real ni almacenamiento real de usuario. Sin datos, servicios externos, producción, OTA ni migración.
