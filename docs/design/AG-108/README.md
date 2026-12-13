# Tienda · Recorrido de compra

[Compartir](#compartir) · [Catálogo](#catálogo) · [Ficha](#ficha) · [Carrito](#carrito) · [Pago](#pago) · [Pedidos](#pedidos)

## Compartir

**Opción B aplicada en la vista rápida y la ficha completa.** El botón permanece a la derecha del título. Ejemplos con nombre largo a 320 px en [vista rápida](final-titulo-rapida-320-light.png) y [ficha completa](final-titulo-ficha-320-light.png).

Se conservan las tres propuestas para comparar. Son montajes en React Native Web a 390 px con el componente de compartir, la información de producto y controles simulados. Las fotos y los precios se mantienen iguales para poder comparar las posiciones.

- **A · Sobre la foto.** Deja todo el ancho al título. Puede tapar detalles del producto o quedar cerca del cierre de la vista rápida.
- **B · Junto al título.** Elegida para ambas vistas. Identifica el producto que se comparte, deja libre la foto y conserva el espacio de las dos monedas.
- **C · Junto al precio.** El texto «Compartir» explica la acción. En pantallas estrechas o con importes largos puede necesitar otra línea.

### Vista rápida · Claro

| A · Foto | B · Título | C · Precio |
| --- | --- | --- |
| ![Vista rápida · Claro · foto](compartir-foto-rapida-390-light.png) | ![Vista rápida · Claro · titulo](compartir-titulo-rapida-390-light.png) | ![Vista rápida · Claro · precio](compartir-precio-rapida-390-light.png) |

### Ficha completa · Claro

| A · Foto | B · Título | C · Precio |
| --- | --- | --- |
| ![Ficha completa · Claro · foto](compartir-foto-ficha-390-light.png) | ![Ficha completa · Claro · titulo](compartir-titulo-ficha-390-light.png) | ![Ficha completa · Claro · precio](compartir-precio-ficha-390-light.png) |

### Vista rápida · Oscuro

| A · Foto | B · Título | C · Precio |
| --- | --- | --- |
| ![Vista rápida · Oscuro · foto](compartir-foto-rapida-390-dark.png) | ![Vista rápida · Oscuro · titulo](compartir-titulo-rapida-390-dark.png) | ![Vista rápida · Oscuro · precio](compartir-precio-rapida-390-dark.png) |

### Ficha completa · Oscuro

| A · Foto | B · Título | C · Precio |
| --- | --- | --- |
| ![Ficha completa · Oscuro · foto](compartir-foto-ficha-390-dark.png) | ![Ficha completa · Oscuro · titulo](compartir-titulo-ficha-390-dark.png) | ![Ficha completa · Oscuro · precio](compartir-precio-ficha-390-dark.png) |

## Cambios implementados

Comparativa con `51daa14` en Chromium. Se renderizaron por separado los componentes de Tienda con datos de ejemplo y fotos del catálogo de demostración. La sesión, los servicios y la navegación se simularon. Las imágenes se muestran con React Native Web. No se creó ningún pedido ni se procesó un pago.

Se muestran la cuadrícula, el bloque de información de la ficha con dos ofertas, el carrito, el paso de pago y una composición con filas del historial y la cabecera del detalle. Se omitieron controles ajenos a la comparación, como el código de gestor, el seguimiento y el carrusel de imágenes. Las cifras en CUP son ilustrativas.

## Catálogo

Tarjetas con acciones diferenciadas. En pantallas pequeñas «Agregar» conserva el texto y prescinde del icono.

**390 px · claro**

| Antes | Después |
| --- | --- |
| ![Catálogo antes · 390 px · claro](antes-catalogo-390-light.png) | ![Catálogo después · 390 px · claro](despues-catalogo-390-light.png) |

<details>
<summary>390 px · oscuro</summary>

| Antes | Después |
| --- | --- |
| ![Catálogo antes · 390 px · oscuro](antes-catalogo-390-dark.png) | ![Catálogo después · 390 px · oscuro](despues-catalogo-390-dark.png) |

</details>

<details>
<summary>320 px · claro</summary>

| Antes | Después |
| --- | --- |
| ![Catálogo antes · 320 px · claro](antes-catalogo-320-light.png) | ![Catálogo después · 320 px · claro](despues-catalogo-320-light.png) |

</details>

<details>
<summary>1120 px · claro</summary>

| Antes | Después |
| --- | --- |
| ![Catálogo antes · 1120 px · claro](antes-catalogo-1120-light.png) | ![Catálogo después · 1120 px · claro](despues-catalogo-1120-light.png) |

</details>

<details>
<summary>1120 px · oscuro</summary>

| Antes | Después |
| --- | --- |
| ![Catálogo antes · 1120 px · oscuro](antes-catalogo-1120-dark.png) | ![Catálogo después · 1120 px · oscuro](despues-catalogo-1120-dark.png) |

</details>

## Ficha

El título tiene una línea independiente del precio. Una marca distingue la oferta elegida.

**390 px · claro**

| Antes | Después |
| --- | --- |
| ![Ficha antes · 390 px · claro](antes-ficha-390-light.png) | ![Ficha después · 390 px · claro](despues-ficha-390-light.png) |

<details>
<summary>390 px · oscuro</summary>

| Antes | Después |
| --- | --- |
| ![Ficha antes · 390 px · oscuro](antes-ficha-390-dark.png) | ![Ficha después · 390 px · oscuro](despues-ficha-390-dark.png) |

</details>

<details>
<summary>320 px · claro</summary>

| Antes | Después |
| --- | --- |
| ![Ficha antes · 320 px · claro](antes-ficha-320-light.png) | ![Ficha después · 320 px · claro](despues-ficha-320-light.png) |

</details>

<details>
<summary>1120 px · claro</summary>

| Antes | Después |
| --- | --- |
| ![Ficha antes · 1120 px · claro](antes-ficha-1120-light.png) | ![Ficha después · 1120 px · claro](despues-ficha-1120-light.png) |

</details>

<details>
<summary>1120 px · oscuro</summary>

| Antes | Después |
| --- | --- |
| ![Ficha antes · 1120 px · oscuro](antes-ficha-1120-dark.png) | ![Ficha después · 1120 px · oscuro](despues-ficha-1120-dark.png) |

</details>

## Carrito

Las variantes y los importes por unidad acompañan al producto. A 320 px el cupón y su botón caben en la misma fila.

**390 px · claro**

| Antes | Después |
| --- | --- |
| ![Carrito antes · 390 px · claro](antes-carrito-390-light.png) | ![Carrito después · 390 px · claro](despues-carrito-390-light.png) |

<details>
<summary>390 px · oscuro</summary>

| Antes | Después |
| --- | --- |
| ![Carrito antes · 390 px · oscuro](antes-carrito-390-dark.png) | ![Carrito después · 390 px · oscuro](despues-carrito-390-dark.png) |

</details>

<details>
<summary>320 px · claro</summary>

| Antes | Después |
| --- | --- |
| ![Carrito antes · 320 px · claro](antes-carrito-320-light.png) | ![Carrito después · 320 px · claro](despues-carrito-320-light.png) |

</details>

<details>
<summary>1120 px · claro</summary>

| Antes | Después |
| --- | --- |
| ![Carrito antes · 1120 px · claro](antes-carrito-1120-light.png) | ![Carrito después · 1120 px · claro](despues-carrito-1120-light.png) |

</details>

<details>
<summary>1120 px · oscuro</summary>

| Antes | Después |
| --- | --- |
| ![Carrito antes · 1120 px · oscuro](antes-carrito-1120-dark.png) | ![Carrito después · 1120 px · oscuro](despues-carrito-1120-dark.png) |

</details>

## Pago

El indicador muestra las tres etapas. El resumen de compra incluye las cantidades tanto en móvil como en escritorio.

**390 px · claro**

| Antes | Después |
| --- | --- |
| ![Pago antes · 390 px · claro](antes-pago-390-light.png) | ![Pago después · 390 px · claro](despues-pago-390-light.png) |

<details>
<summary>390 px · oscuro</summary>

| Antes | Después |
| --- | --- |
| ![Pago antes · 390 px · oscuro](antes-pago-390-dark.png) | ![Pago después · 390 px · oscuro](despues-pago-390-dark.png) |

</details>

<details>
<summary>320 px · claro</summary>

| Antes | Después |
| --- | --- |
| ![Pago antes · 320 px · claro](antes-pago-320-light.png) | ![Pago después · 320 px · claro](despues-pago-320-light.png) |

</details>

<details>
<summary>1120 px · claro</summary>

| Antes | Después |
| --- | --- |
| ![Pago antes · 1120 px · claro](antes-pago-1120-light.png) | ![Pago después · 1120 px · claro](despues-pago-1120-light.png) |

</details>

<details>
<summary>1120 px · oscuro</summary>

| Antes | Después |
| --- | --- |
| ![Pago antes · 1120 px · oscuro](antes-pago-1120-dark.png) | ![Pago después · 1120 px · oscuro](despues-pago-1120-dark.png) |

</details>

## Pedidos

La etapa acompaña al número de compra. El detalle comparte el estilo del total con el carrito y el pago.

**390 px · claro**

| Antes | Después |
| --- | --- |
| ![Pedidos antes · 390 px · claro](antes-pedidos-390-light.png) | ![Pedidos después · 390 px · claro](despues-pedidos-390-light.png) |

<details>
<summary>390 px · oscuro</summary>

| Antes | Después |
| --- | --- |
| ![Pedidos antes · 390 px · oscuro](antes-pedidos-390-dark.png) | ![Pedidos después · 390 px · oscuro](despues-pedidos-390-dark.png) |

</details>

<details>
<summary>320 px · claro</summary>

| Antes | Después |
| --- | --- |
| ![Pedidos antes · 320 px · claro](antes-pedidos-320-light.png) | ![Pedidos después · 320 px · claro](despues-pedidos-320-light.png) |

</details>

<details>
<summary>1120 px · claro</summary>

| Antes | Después |
| --- | --- |
| ![Pedidos antes · 1120 px · claro](antes-pedidos-1120-light.png) | ![Pedidos después · 1120 px · claro](despues-pedidos-1120-light.png) |

</details>

<details>
<summary>1120 px · oscuro</summary>

| Antes | Después |
| --- | --- |
| ![Pedidos antes · 1120 px · oscuro](antes-pedidos-1120-dark.png) | ![Pedidos después · 1120 px · oscuro](despues-pedidos-1120-dark.png) |

</details>
