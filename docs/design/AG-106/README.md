# Negocio · Antes y después

Comparativa web de las pantallas de AG-105 (`eb6158f`) y AG-106. Para ampliar, abre cada captura. Los importes, productos y personas son ejemplos.

**[Resumen](#resumen) · [Análisis](#análisis) · [Equipo](#equipo) · [Invitaciones y permisos](#invitaciones-y-permisos)**

Se renderizaron las pantallas reales por separado con React Native Web y Chromium, usando los mismos datos simulados en ambas versiones. Se simularon también el enrutador, la sesión y los controles de menú y notificaciones. El ancho de escritorio corresponde al contenido sin la barra lateral. Se muestra la primera vista, sin desplazar.

## Resumen

La tienda y sus cifras comparten cabecera. Los avisos agrupan lo urgente y los accesos rápidos se ajustan a los permisos.

**390 px · claro**

| Antes | Después |
| --- | --- |
| ![Resumen antes · 390 px · claro](antes-resumen-390-light.png) | ![Resumen después · 390 px · claro](despues-resumen-390-light.png) |

<details>
<summary>390 px · oscuro</summary>

| Antes | Después |
| --- | --- |
| ![Resumen antes · 390 px · oscuro](antes-resumen-390-dark.png) | ![Resumen después · 390 px · oscuro](despues-resumen-390-dark.png) |

</details>

<details>
<summary>320 px · claro</summary>

| Antes | Después |
| --- | --- |
| ![Resumen antes · 320 px · claro](antes-resumen-320-light.png) | ![Resumen después · 320 px · claro](despues-resumen-320-light.png) |

</details>

<details>
<summary>1120 px · claro</summary>

| Antes | Después |
| --- | --- |
| ![Resumen antes · 1120 px · claro](antes-resumen-1120-light.png) | ![Resumen después · 1120 px · claro](despues-resumen-1120-light.png) |

</details>

<details>
<summary>1120 px · oscuro</summary>

| Antes | Después |
| --- | --- |
| ![Resumen antes · 1120 px · oscuro](antes-resumen-1120-dark.png) | ![Resumen después · 1120 px · oscuro](despues-resumen-1120-dark.png) |

</details>

## Análisis

El gráfico destaca el día de mayores ventas. Selecciona una barra o usa las flechas para consultar otra fecha. La tarjeta conserva la comparación con el período anterior y los importes por canal.

**390 px · claro**

| Antes | Después |
| --- | --- |
| ![Análisis antes · 390 px · claro](antes-analisis-390-light.png) | ![Análisis después · 390 px · claro](despues-analisis-390-light.png) |

<details>
<summary>390 px · oscuro</summary>

| Antes | Después |
| --- | --- |
| ![Análisis antes · 390 px · oscuro](antes-analisis-390-dark.png) | ![Análisis después · 390 px · oscuro](despues-analisis-390-dark.png) |

</details>

<details>
<summary>320 px · claro</summary>

| Antes | Después |
| --- | --- |
| ![Análisis antes · 320 px · claro](antes-analisis-320-light.png) | ![Análisis después · 320 px · claro](despues-analisis-320-light.png) |

</details>

<details>
<summary>1120 px · claro</summary>

| Antes | Después |
| --- | --- |
| ![Análisis antes · 1120 px · claro](antes-analisis-1120-light.png) | ![Análisis después · 1120 px · claro](despues-analisis-1120-light.png) |

</details>

<details>
<summary>1120 px · oscuro</summary>

| Antes | Después |
| --- | --- |
| ![Análisis antes · 1120 px · oscuro](antes-analisis-1120-dark.png) | ![Análisis después · 1120 px · oscuro](despues-analisis-1120-dark.png) |

</details>

## Equipo

La búsqueda admite nombres sin tildes, correo y rol entre los miembros cargados. En pantallas estrechas el formulario se abre con «Invitar». En escritorio aparece junto al directorio.

**390 px · claro**

| Antes | Después |
| --- | --- |
| ![Equipo antes · 390 px · claro](antes-equipo-390-light.png) | ![Equipo después · 390 px · claro](despues-equipo-390-light.png) |

<details>
<summary>390 px · oscuro</summary>

| Antes | Después |
| --- | --- |
| ![Equipo antes · 390 px · oscuro](antes-equipo-390-dark.png) | ![Equipo después · 390 px · oscuro](despues-equipo-390-dark.png) |

</details>

<details>
<summary>320 px · claro</summary>

| Antes | Después |
| --- | --- |
| ![Equipo antes · 320 px · claro](antes-equipo-320-light.png) | ![Equipo después · 320 px · claro](despues-equipo-320-light.png) |

</details>

<details>
<summary>1120 px · claro</summary>

| Antes | Después |
| --- | --- |
| ![Equipo antes · 1120 px · claro](antes-equipo-1120-light.png) | ![Equipo después · 1120 px · claro](despues-equipo-1120-light.png) |

</details>

<details>
<summary>1120 px · oscuro</summary>

| Antes | Después |
| --- | --- |
| ![Equipo antes · 1120 px · oscuro](antes-equipo-1120-dark.png) | ![Equipo después · 1120 px · oscuro](despues-equipo-1120-dark.png) |

</details>

## Invitaciones y permisos

| Invitar | Buscar y editar permisos |
| --- | --- |
| ![Formulario](invitar-light.png) | ![Selector de permisos](permisos-light.png) |
| ![Formulario](invitar-dark.png) | ![Selector de permisos](permisos-dark.png) |

## Alcance de las pruebas

Con datos simulados se abrieron los destinos de pedidos y análisis, se recorrieron días con flechas y pulsando una barra, se buscó «lucia» para encontrar «Lucía» y se abrieron los paneles de permisos e invitación. Ninguna prueba envió invitaciones, cambió permisos ni escribió datos en producción.

Las capturas no validan la fluidez, la recreación de la actividad al cambiar la escala de letra ni el arranque en Android. Esas pruebas requieren un binario actualizado.
