---
name: ecc-tdd-workflow
description: Desarrollar una funcionalidad o corregir una regresión verificable con pruebas y cambios pequeños.
---

# TDD para AgeStyles

Adaptado de [ECC tdd-workflow](https://github.com/affaan-m/ECC/blob/e6e43109fa6c1226ccdfa479bb968d3fa311b21e/skills/tdd-workflow/SKILL.md) (MIT).

- Registrar la tarea y su aceptación, alcance e invariantes. Convertir cada comportamiento en un caso comprobable. Identificar dependencias y no modificar otra tarea activa.
- Reproducir el problema en un fixture local y registrar RED: distinguir una aserción fallida de una prueba que ni pudo arrancar. Implementar el mínimo cambio compatible con Medusa/Mercur y los paquetes existentes; GREEN con el mismo caso, después refactorizar.
- Incluir casos normales, errores, concurrencia o respuesta perdida cuando sean relevantes. En inventario, pedidos y cobros verificar que un reintento no duplique efectos. Para perfiles de vendedor, comprador y administrador, comprobar rechazo de acceso cruzado además del camino válido.
- No introducir una obligación de cobertura distinta de la acordada en el proyecto. No modificar la infraestructura de producción, introducir librerías o alterar pagos como parte incidental de una prueba.
- Aplicar ecc-verification-loop y registrar evidencias, límites y cambios según el tablero. Seguir el flujo Git del proyecto; no abrir PR, cambiar ramas de otros agentes o desplegar salvo instrucciones autorizadas.
