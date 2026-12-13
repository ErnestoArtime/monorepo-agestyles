# AG-113 · Menú de Tienda

## B+C · Implementación elegida

Componente real de Tienda en Chromium con datos simulados y sin versión nativa. El tema está en la cabecera y la moneda aparece debajo de la cuenta cuando hay conversión.

| Menú | Panel de categorías |
|---|---|
| ![Menú claro](bc-320-menu.png) | ![Categorías en claro](bc-320-categorias.png) |
| ![Menú oscuro](bc-336-menu.png) | ![Categorías en oscuro](bc-336-categorias.png) |

Se comprobó la vuelta con el botón y Escape, el retorno del foco, la posición de desplazamiento, la selección de una subcategoría y la apertura automática de la última subcategoría activa a 278, 320 y 336 px de ancho. A 278 px se activó movimiento reducido. Falta repetir con Atrás de Android.

## Propuestas iniciales

Prototipos para elegir distribución. El [HTML interactivo](menu.html) se puede descargar y abrir en el navegador. Permite cambiar tema y moneda, desplegar categorías y alternar entre Explorar y Mi cuenta en C. La búsqueda y las rutas comerciales son ilustrativas.

- **A · Lista compacta.** Conserva los destinos visibles y reúne los ajustes en el pie.
- **B · Accesos visuales.** Prioriza cuatro destinos con botones grandes y pone el tema en la cabecera.
- **C · Explorar y cuenta.** Separa las acciones personales y dedica un panel a las categorías.

![Menús en claro](menu.png)

![Categorías abiertas](categorias.png)

![Menús en oscuro](oscuro.png)

## Validación anterior al panel B+C

En React Native Web aislado con datos simulados a 320 y 390 px, el carrusel mantuvo 242 px y la segunda diapositiva durante la actualización simulada. La posición vertical de Tu cuenta pasó de 615 a 747 al expandir categorías, a 795 al abrir una subcategoría y volvió a 615 al cerrar el grupo.

En Android queda comprobar el contraste de la pestaña tras iniciar sesión y el gesto de refresco en la portada y en una tienda. Repetir con conexión lenta y con movimiento reducido.
