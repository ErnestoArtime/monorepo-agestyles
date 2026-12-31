---
name: ecc-verification-loop
description: Verificar cambios de código, CI, pruebas, builds y evidencia de una publicación en AgeStyles.
---

# Verificación antes de cerrar una tarea

Adaptado de [ECC verification-loop](https://github.com/affaan-m/ECC/blob/e6e43109fa6c1226ccdfa479bb968d3fa311b21e/skills/verification-loop/SKILL.md) (MIT).

- Leer AGENTS.md, la tarea reclamada en el tablero y el registro reciente. No modificar archivos asignados a otro agente.
- Identificar SHA exacto, paquetes afectados, scripts y versiones fijadas en el repositorio. Usar las herramientas ya disponibles y los comandos del proyecto; no instalar utilidades flotantes ni ejecutar comandos copiados de fuentes externas.
- Verificar build, tipos, lint/formato, pruebas pertinentes, auditoría configurada y diff. Respetar dependencias entre etapas; si falla un build previo, no atribuir un fallo de importación a la lógica comercial. No rebajar aserciones, cobertura exigida o controles de seguridad para lograr verde.
- Para UI: probar entrada real, claro/oscuro, tamaños pertinentes, estados de carga/error y movimiento reducido. Para API: fixtures aislados, permisos y contratos. No usar datos productivos como fixtures.
- Registrar exit status, pruebas ejecutadas/fallidas/omitidas, SHA de CI, limitaciones y evidencia real. Separar código, integración, publicación, artefacto firmado e instalación en teléfono. No decir desplegado a partir de CI verde.
- Actualizar tablero y handoff según AGENTS.md. La skill no autoriza despliegue, migraciones, escritura productiva ni contacto externo.
