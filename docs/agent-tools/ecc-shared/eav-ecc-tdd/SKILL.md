---
name: eav-ecc-tdd
description: Reproducir regresiones y construir cambios mínimos con pruebas en los proyectos EAV Labs.
---

# Flujo TDD EAV Labs

Adaptación de [ECC tdd-workflow](https://github.com/affaan-m/ECC/blob/e6e43109fa6c1226ccdfa479bb968d3fa311b21e/skills/tdd-workflow/SKILL.md), MIT.

- Identificar comportamiento esperado, invariantes y alcance; trazar un caso normal y un caso de regresión con datos ficticios.
- Reproducir RED, distinguiendo fallo de aserción de error de preparación. Implementar el menor cambio compatible, repetir el caso para GREEN y refactorizar sin perder la cobertura.
- Según el proyecto, incluir respuestas tardías, reintentos, datos ausentes, permisos, concurrencia e idempotencia. Mantener los controles y convenciones existentes.
- Aplicar eav-ecc-verification al terminar. No crear nuevas ramas, PR, commits o despliegues si no encajan con el flujo local autorizado. No introducir nuevas dependencias por defecto.
