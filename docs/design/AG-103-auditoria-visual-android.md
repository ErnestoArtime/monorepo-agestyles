# AG-103 · Revisión visual de Android

12 de diciembre de 2026 · Pixel 9 Pro XL emulado, Android 16 (API 36), 1344 × 2992 y navegación por gestos. Tienda 1.6.3 (14) y Negocio 1.4.3 (13), x86_64 de AG-100. Las pruebas usan las sesiones autorizadas y actualizaciones firmadas del canal privado de pruebas. Las capturas se guardan fuera de Git porque contienen datos de cuenta.

## Qué se revisó

La unidad de recuento es un archivo de ruta de Expo Router, excluidos los archivos de disposición. Una redirección, una página de error y dos entradas al mismo catálogo cuentan como rutas. Las capturas de la vista inicial no acreditan todos los pasos, diálogos, estados ni el contenido fuera del área visible.

| Área | Rutas por tema | Estado observado |
| --- | ---: | --- |
| Tienda | 20 | Catálogo, tiendas, comparador, favoritos, ficha, cesta, cuenta, pedidos, acceso, registro, recuperación, avisos, compra, confirmaciones y página inexistente. |
| Negocio | 52 | Acceso, alta, invitación, resumen, pestañas, productos, inventario, ventas, equipo, métricas, personalización, plan, herramientas de administración, avisos, entradas alternativas y errores. |
| Compra dentro de Negocio | 19 | Rutas compartidas con Tienda. La página inexistente pertenece a la aplicación contenedora. |

Se alternó el tema del sistema con la preferencia de la aplicación en automático. Se comprobó el foco de la aplicación por ADB, se compararon las capturas por pares y se repitieron cargas lentas. La comprobación de contraste AA de las parejas semánticas de colores se complementó con revisión visual. No mide cada combinación sobre fotografías.

## Cambios

- En 898e2f1 se separaron los controles del carrusel del contenido de las promociones. El avance automático se puede pausar y se detiene al perder el foco o al reducir el movimiento. Las pestañas respetan el área de gestos. Comparar tiene un solo encabezado.
- En Negocio se ampliaron controles de administración, se permitió el salto de línea y se ajustó el pie de Nuevo producto. Se eliminó la segunda animación del menú lateral y se interrumpe la transición anterior al cambiar de dirección.
- Las listas comparten un observador de movimiento reducido. Se acortó la espera entre entradas y se detienen las animaciones de carga. Se adaptaron transiciones de navegación y ventanas superpuestas.
- En cf55b93 el botón de salida de la compra vacía queda a 16 puntos del aviso. En Android la cabecera de la ficha conserva «Detalles del producto» y el nombre completo figura junto al precio.
- En 78f1a7e se corrigió una incidencia encontrada durante la revisión. En la APK original, al abrir un enlace de confirmación con identificador de prueba, Tienda sustituyó la referencia local a un carrito con un artículo por la de un carrito vacío. También se visitó la ruta integrada. Se desconoce si el carrito anterior sigue disponible en el servidor. No se realizó ningún pedido ni pago. La vista de recibo ya no vacía el carrito al montarse. La confirmación agrupada requiere el resultado del servidor conservado en memoria durante la ejecución. Tras reiniciar, un enlace sin comprobante remite a Mis pedidos. Revisar el flujo de éxito con otra persona antes de publicar.

## Movimiento y rendimiento

Se midieron dos aperturas y cierres con Atrás desde Más y una serie de cuatro cambios de pestaña en Negocio. Se reinició la estadística de Android con dumpsys gfxinfo antes de cada serie. Estos datos corresponden a muestras con la aplicación ya cargada.

| Serie | Fotogramas tardíos | Mediana | Percentil 95 |
| --- | ---: | ---: | ---: |
| Menú original | 42/52 | 65 ms | 150 ms |
| Menú ajustado | 40/62 | 44 ms | 133 ms |
| Pestañas originales | 40/78 | 36 ms | 113 ms |
| Pestañas ajustadas | 83/142 | 48 ms | 93 ms |

**Fluidez pendiente.** El percentil 95 bajó en las dos muestras, pero la mediana de pestañas subió y siguen apareciendo saltos. En una muestra inicial del menú se alcanzaron 300 ms en el percentil 95. SwiftShader, la carga de datos y los tamaños distintos de muestra impiden atribuir las diferencias al código. Repetir en un dispositivo con GPU física y medir por separado montaje, desplazamiento, navegación en caliente y arranque en frío.

## Límites de la prueba

- La cuenta no tiene acceso al punto de venta ni a la configuración exclusiva del titular. La sesión abierta puede redirigir el acceso a otra pantalla.
- Se comprobaron pedidos vacíos, enlaces sin datos válidos y la salida de una compra vacía. No se simularon compras exitosas, recuperación con token válido, aceptación de invitaciones, cobros ni guardados de administración.
- Las versiones instaladas conservan su número de binario. Los cambios se distribuyeron solo al emulador mediante el canal privado descrito en [AG-100](./AG-100-auditoria-android.md). El piloto y producción quedan fuera de la prueba.

## Accesibilidad y tamaño de letra

Al desactivar la escala de transiciones de Android, la promoción se mantuvo en 1 de 5 en dos capturas separadas por nueve segundos. Desapareció la pausa y siguieron visibles las dos flechas. La grabación del menú recoge dos ciclos de apertura y cierre mediante Atrás.

**AG-102 sigue abierta.** Cambiar del 100 al 130 % con Tienda en ejecución recorta la marca, el aviso, el contador del carrusel, Destacados y Agregar. El arranque en frío al 130 % con el catálogo cargado muestra esos textos completos. El ajuste de espacio no resuelve la medición en caliente. La recarga JS del binario actual resulta insuficiente. Se restauraron el tamaño al 100 %, las transiciones a 1.0 y el sistema al tema claro.

## Verificación

Pasaron TypeScript de ambas apps y paquetes afectados, ESLint y Prettier de los archivos cambiados, las 13 pruebas de comprador y las parejas de colores en ambos temas. Comprobación local con Node 22.19 y pnpm 10.34.9. El proyecto declara Node 24. La ejecución 48994918582 de CI para 898e2f1 terminó correctamente. Las pruebas del recibo comprueban la lógica local sin generar pedidos.

La entrada alternativa Comprar de Negocio seguía cargando a los 10 segundos y ya mostraba productos a los 20 en la prueba cronometrada. El componente espera las ofertas de todos los productos antes de terminar la carga. Es una oportunidad de mejora distinta del catálogo de Tienda. El acceso normal de Negocio se comprobó con arranque en frío porque el enlace raíz con la sesión activa podía conservar la pantalla anterior.

## Estabilidad y revisión complementaria

En un arranque de Negocio a las 16:19:04 UTC Android registró un cierre nativo con SIGABRT y Scudo durante la preparación de RNCAndroidDropdownPickerProps en Fabric. El proceso terminó antes del panel. La traza identifica la fase de registro del componente y deja abierta la causa. Los tres arranques en frío consecutivos de control alcanzaron la aplicación. AG-104 queda abierta para contrastar en ARM64 y en una compilación nativa de diagnóstico antes de publicar.

La galería privada incluye también la vista rápida y la ficha completa del mismo producto, y el formulario de información pública al entrar desde una tienda elegida en Administración. Se abrió sin guardar cambios. La pista del municipio se cortaba en el formulario estrecho. En 463f83d se redujo a «Buscar», manteniendo la etiqueta y la explicación inferior. En 4cd399f se limpiaron dos importaciones sin uso. La ejecución 48995882512 de CI para cf55b93 también pasó.

## AG-105 · Cabeceras y segunda revisión

La comparación original de Equipo y Análisis mostró una diferencia de 12 píxeles en el borde inferior y de 24 en el eje horizontal de la campana, en imágenes de 672 × 1496. Las pestañas delegaban la composición en un navegador distinto al de las pantallas apiladas. Ahora ambos y el selector de Administración usan BusinessHeader. El contenido tiene 60 dp de altura mínima después del área segura y puede crecer para títulos largos. El título empieza a 60 dp y ambos iconos se centran a 28 dp del borde correspondiente.

Se revisaron las dos pantallas en el mismo Pixel, en vertical y en ambos temas. Se cambiaron las densidades a 600, 480 y 360, equivalentes a unos 358, 448 y 597 dp de ancho. Se arrancó en frío en cada tamaño. Las cajas de píxeles del menú y la campana coinciden en las seis comparaciones. A 448 dp los centros horizontales están en x=42 y x=630 en las imágenes reducidas. Se verificó el área de invitación con teclado visible sin enviarla. El sistema quedó en claro, densidad física y letra al 100 %.

- Equipo muestra opciones de permiso con iconos, selección explícita y altura mínima de 48 dp. Las acciones de miembros pueden pasar a otra línea. Análisis da prioridad al importe y al desglose por canal, compacta los indicadores y explica períodos sin actividad. El último ajuste de estado vacío se volvió a comprobar a 448 dp en ambos temas.
- Comprar muestra el catálogo antes de recibir todas las ofertas. En una muestra la lista ya apareció a los 12,6 s y los precios visibles a los 22,6 s. El tiempo incluye la captura por ADB. Falta reducir la latencia total. Se descartó la composición adicional del menú tras medirla. En la última serie de gfxinfo hubo 32/33 fotogramas tardíos de menú y 150/172 en pestañas. No se aprueba la fluidez.
- AG-104. Se eliminó la dependencia sin uso del selector señalado en la traza. La resolución de módulos Android de ambas apps ya no lo incluye. Esto elimina esa ruta de registro de los próximos binarios. La causa inicial del fallo de memoria sigue sin confirmar.
- AG-102. La recreación de MainActivity ahora reinicializa DisplayMetricsHolder antes de crear la superficie. La generación local de ambas actividades contiene la llamada. Las dos correcciones nativas requieren APK nuevas y una prueba de cambio de letra y densidad en caliente.
- La integración continua 49060623642 de c51c2e5 pasó con datos desechables, incluida compra a varios vendedores, pertenencia de pedidos, justificantes de pago manual e inventario. Falta ejecutar el recorrido comercial completo en la interfaz Android de laboratorio y probar en teléfono físico. No se envió ninguna invitación ni se operó sobre pedidos reales.
