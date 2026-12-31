---
name: eav-ecc-verification
description: Verificación de cambios, CI y despliegues de los proyectos EAV Labs; usar cuando se vaya a cerrar una tarea.
---

# Verificación EAV Labs

Adaptación de [ECC verification-loop](https://github.com/affaan-m/ECC/blob/e6e43109fa6c1226ccdfa479bb968d3fa311b21e/skills/verification-loop/SKILL.md), MIT. No modifica las reglas particulares del repositorio.

1. Leer las instrucciones existentes del proyecto y la tarea; confirmar SHA, alcance, dependencias y herramientas fijadas.
2. Ejecutar los checks definidos para el componente afectado en local o staging aislado: build, tipos, lint, pruebas y auditoría cuando corresponda. No depender de scripts externos sin revisión ni cambiar los controles para obtener verde.
3. Probar el recorrido real, estados de error y, si aplica, responsive, accesibilidad y movimiento reducido. No usar datos o cuentas productivas como fixtures.
4. Registrar códigos de salida, pruebas aprobadas/fallidas/omitidas, SHA de CI y límites. Diferenciar en GitHub, integrado, desplegado, artefacto firmado e instalado. No inferir que CI verde equivale a despliegue.
5. Si el proyecto tiene tablero o handoff, actualizarlo conforme a sus reglas. Esta skill no autoriza despliegues, modificaciones de infraestructura, datos reales ni acciones externas.
