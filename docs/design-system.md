# Sistema visual y de iconos AgeStyles

La tienda, la app compradora, la app de negocio y los paneles web comparten una sola dirección visual y una sola biblioteca de iconos.

## Tokens compartidos

- Los valores canónicos viven en `@agestyles/design-tokens`: paleta semántica claro/oscuro, tipografía, espaciado, radios y objetivo táctil mínimo.
- Las apps Expo importan los tokens TypeScript; las webs cargan `@agestyles/design-tokens/tokens.css` y usan variables `--as-*`.
- Los temas de plataforma pueden adaptar nombres a sus componentes existentes, pero no deben volver a definir colores base de forma independiente.
- Comprador Expo, app de negocio y storefront web ya consumen el paquete. Al añadir otra app/panel, conectarlo antes de crear estilos propios.
- Todas las interfaces deben ofrecer tema claro y oscuro. Expo sigue `useColorScheme()` del dispositivo; Next/web sigue `prefers-color-scheme` y mantiene una paleta semántica derivada de los tokens.
- No fijar `Colors.light` ni colores hexadecimales para superficies o texto en pantallas que deban cambiar de tema. Usar tokens para superficie, texto, borde, acción y contenido sobre acción; comprobar contraste, foco, estados vacíos y errores en ambos temas.
- Los pares semánticos de texto/acción/éxito/error deben mantener contraste WCAG AA; `@agestyles/design-tokens` valida los pares y la paridad con sus variables CSS.
- Las superficies auxiliares y de selección (`quietSurface`, `selectedSurface`) también son tokens compartidos y deben mantenerse en paridad con CSS; las pruebas verifican contraste de texto sobre ambas superficies en los dos temas.
- Si se añade un selector manual, debe persistir `system`, `light` o `dark`; hasta entonces, el sistema operativo o navegador es la fuente de preferencia.

## Iconos

- Importar iconos siempre desde @agestyles/icons.
- La biblioteca base es Lucide; sus versiones web y React Native mantienen las mismas formas, nombres semánticos y trazo.
- Web usa SVG en línea; Android y iOS usan React Native SVG. No depender de fuentes de iconos que aparezcan después de cargar la pantalla.
- No importar lucide-react, lucide-react-native, @expo/vector-icons ni otra colección directamente en una app. Si falta un icono, añadirlo a las dos entradas de packages/icons y usar el nombre semántico común.
- Usar 20–24 px para controles interactivos, 12–16 px para iconos en línea junto a texto y 18–20 px para adornos de campos como la lupa de búsqueda. Los iconos de estado o ilustración pueden llegar a 28 px cuando no son controles. Mantener trazo de 1.8 por defecto y el color activo/inactivo del control. Todo icono dentro de un botón debe tener una etiqueta accesible en el botón.

## Dirección visual

- Modern Luxury claro: fondos blancos o marfil, grafito para texto, azul noche para acciones y acentos cálidos discretos.
- El símbolo AgeStyles se conserva en las cabeceras y assets de marca.
- Catálogo con fotografía amplia, títulos y precios legibles, filtros visibles y comparación de vendedores en la ficha de producto.
- Las pantallas nativas y web siguen la misma jerarquía y vocabulario; cada plataforma adapta navegación y densidad sin cambiar el lenguaje visual.

## Referencias funcionales

- https://agestyles.eav-labs.com: estructura que ya conocen los clientes: catálogo, novedades, tiendas, categorías, búsqueda, filtros y comparación.
- references/mobile/medusa-examples/react-native-expo: Store API, carrito y flujo comprador Medusa.
- references/mobile/medusa-pos-starter: organización clara de tareas y controles de operación; su Admin API no se usa con credenciales globales en apps móviles.
- references/mobile/ecommerce-mobile-template: inspiración de catálogo, producto y presentación visual; no fuente de lógica comercial.
- Las referencias se adaptan a los contratos y controles de AgeStyles. No se mezclan sus sistemas de identidad, tokens administrativos o bases de datos.

## Componentes compartidos de React Native (`@agestyles/ui-native`, AG-24)

Tienda (`apps/buyer-app`) y Negocio (`apps/business-app`) comparten un paquete de componentes inspirado en la experiencia de [medusa-pos-starter](https://github.com/Agilo/medusa-pos-starter) (MIT), reimplementado con nuestros tokens, iconos y textos en español. Ver [la propuesta](./design/AG-24-ui-ux-pos.md).

- **Tema:** cada app envuelve su raíz con `<UiThemeProvider scheme={…}>` usando el esquema que ya decide (en Tienda, la preferencia «Apariencia» del menú; en Negocio, el del dispositivo). Los componentes solo leen tokens semánticos con `useUiTheme()`.
- **Componentes:** `LargeTitle`, `SearchField`, `Button` (`primary`, `secondary`, `danger`), `PillGroup`, `Stepper`, `StatusBadge` (`success`, `error`, `warning`, `neutral`), `Card`, `KeyValueRow`, `ProductTile`, `BottomSheet` y `ConfirmDialog`.
- **Insignias de estado:** usan los tokens `successSoft`, `errorSoft` y `warningSoft`; el test de `design-tokens` exige contraste AA del texto de estado sobre ellos en claro y oscuro.
- **Accesibilidad:** objetivos táctiles de 44 px como mínimo (botones de 48 px), roles y estados (`radio`/`selected`, `adjustable`, `busy`) y etiquetas en español.
- No se usa NativeWind/Tailwind: un solo sistema de estilos (`StyleSheet` + tokens).

## Movimiento de interfaz (AG-159)

- Las duraciones compartidas se definen en `@agestyles/design-tokens` y en `tokens.css`: 120/180/220 ms. Las transiciones animan opacidad o transformación, no el tamaño ni las posiciones de la lista. Solo las primeras tarjetas se escalonan; las posteriores no esperan a una animación.
- Catálogo usa una transición compartida de la foto en el mismo documento al abrir la vista rápida desde su imagen, si está cargada y el navegador ofrece View Transitions. No se interceptan enlaces modificados ni navegación sin conexión. Si no es posible, se abre el diálogo normal en el acto. El detalle completo tiene una entrada discreta.
- Tienda (Expo web y Android/iOS, incluida su versión en Negocio) conserva la foto pulsada al pasar de una tarjeta a la ficha rápida, muestra la miniatura durante la carga y la sustituye por la resolución adecuada. No se afirma una transición geométrica nativa compartida: no se ha introducido código nativo ni una dependencia nueva.
- Aperturas ligeras de hojas y rutas del producto; interacción de botones con magnificación contenida. Los modales web desenfocan estáticamente el fondo, sin animar filtros ni aplicarlos a superficies que se desplazan. En nativo se conserva el fondo atenuado.
- Con «reducir movimiento» activo, no hay animación de entrada ni de zoom y los desplazamientos de galería son inmediatos. La web sigue la consulta del navegador (incluidos cambios durante la sesión) y nativo consulta la accesibilidad del sistema. El flujo, los datos y los controles nunca dependen de que finalice una animación.

La prueba Chromium `apps/storefront-web/test/motion-browser-smoke.mjs` abre el Catálogo real contra una API local sintética (dos fotos, sin carrito) y comprueba foto seleccionada, transición compartida, foco al volver, movimiento reducido y fallback sin View Transitions. Se ejecuta en el workflow independiente `ag-motion-browser-smoke.yml`; no sustituye los controles de seguridad ni las pruebas del monorepo.
