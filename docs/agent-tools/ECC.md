# ECC en AgeStyles (AG-277)

Integración selectiva de Everything Claude Code, revisada y adaptada al monorepo. Origen: [affaan-m/ECC, revisión fijada e6e43109](https://github.com/affaan-m/ECC/tree/e6e43109fa6c1226ccdfa479bb968d3fa311b21e/); licencia MIT en ECC-LICENSE.txt. No es una instalación de la distribución completa ni un plugin hospedado.

| Skill | Uso |
| --- | --- |
| ecc-verification-loop | Evidencias de pruebas y CI sin confundir builds, web publicada y APK instalada |
| ecc-tdd-workflow | Reproducción de regresiones, pruebas RED/GREEN y cambios mínimos |
| ecc-security-review | Permisos por tienda, protección de datos, auditoría y operaciones idempotentes |

Codex: skills del repositorio en `.agents/skills/`. Claude Code: entradas de proyecto en `.claude/skills/` que remiten a la misma fuente, sin duplicar instrucciones. Abrir una sesión nueva desde la raíz y verificar que se descubren; invocar por nombre si se necesita. OpenCode y cualquier otro agente pueden seguir las referencias en AGENTS.md. No se modifica la configuración global de los agentes.

## Uso en el VPS

Estas son herramientas de desarrollo: basta sincronizar el checkout de cada agente con la revisión que las contiene, respetando los worktrees/ramas que ya emplea. No ejecutar un pull sobre un árbol con cambios de otra sesión. No se requiere reiniciar Docker, compilar aplicaciones, instalar paquetes npm, ni alterar bases de datos o publicar una OTA.

## Alcance y actualización

No están instalados hooks, AgentShield ejecutable, Memory Vault, observadores de sesiones, servidores MCP adicionales, reglas globales ni instalación automática de ECC. No se copia información privada a servicios externos. Las reglas de AGENTS.md y el tablero prevalecen: no hay nuevos permisos. Los scripts upstream son referencia, no instrucciones autorizadas. Para actualizar, revisar cambios de la revisión upstream, adaptar las skills y validar con un caso local antes de incorporar; no seguir HEAD automáticamente.

## Verificación de la primera fase

Comprobar el formato de las seis entradas, que los nombres y sus referencias coincidan, y que no haya código ejecutable ni configuración de hooks. Como caso de revisión, un fallo de CI en el paso de build que impide resolver un paquete no demuestra una regresión del pago; conservar SHA, etapa, error y pruebas omitidas, sin modificar aserciones. Probar una sesión de cada CLI en el VPS antes de afirmar que la integración está activa allí.

Para otros repositorios, reutilizar las tres skills de texto y la licencia, adaptando los comandos y sus reglas a cada AGENTS.md. No importar el tablero de AgeStyles ni las reglas comerciales a otros proyectos.

## Skills generales del VPS

La colección `ecc-shared/` contiene la variante reutilizable `eav-ecc-verification`, `eav-ecc-tdd` y `eav-ecc-security`, adaptada a cualquier proyecto. En el VPS se instaló una copia revisada de texto en los directorios de skills de usuario de Codex y Claude, no una regla global ni un plugin ejecutable. Las skills específicas de AgeStyles siguen siendo las preferidas allí. Los archivos de `ecc-shared/` sirven de fuente de actualización y rollback; comprobar contenido antes de copiar y no sobrescribir skills existentes.
