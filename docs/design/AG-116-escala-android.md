# AG-116 · Cambio de letra sin reiniciar la aplicación

En la ejecución 49091251776 los dos arranques al 130 % no coinciden: al cambiar
desde el 100 % quedan cortadas la marca en ambas apps y varias etiquetas de acceso
de Negocio. Un proceso en primer plano no acredita la legibilidad.

En React Native 0.81.5, ReactSurfaceImpl.getFontScale usa 1 si la opción interna
enableFontScaleChangesUpdatingLayout está deshabilitada (valor por defecto).
TextMeasureCache.h distingue letterSpacing. Como mitigación, al 130 % se añaden
0,03 unidades de separación y se fuerza una clave de medición distinta, sin
limitar la escala del sistema ni sustituir la conversión de SP de Android.
No modificamos flags internos. El cambio cubre marcas, entrada, recuperación y
Button compartido, no todos los Text de todas las rutas. Se retira el reinicio
JS de las dos raíces: no se debe perder el trabajo no guardado. La recreación
de la Activity por Android es un riesgo separado.

## Para aceptar los binarios privados

- En emulador limpio y sin datos reales, repetir el guion verify-android-stability.sh.
  Comparar en frío y en caliente 100, 115, 130 y 150 %, ida y vuelta, también con
  diseño RTL. Registrar modelo, API, densidad, hashes y revisión OTA.
- Verificar las dos marcas, subtítulo, Continuar, recuperación, alta y nota final,
  sin elipsis ni controles solapados; probar foco y pulsación. Comprobar también
  título de catálogo, filtros, pestañas y Agregar con catálogo de laboratorio.
- Con datos sintéticos, cambiar la escala con credenciales, dirección de compra y
  editor de producto a medio escribir; comprobar paso, campos, foto y ausencia de
  envíos o reintentos inesperados. Registrar recreación de Activity y proceso.
  No subir capturas de formularios con datos. Un fallo bloquea la versión pública.
