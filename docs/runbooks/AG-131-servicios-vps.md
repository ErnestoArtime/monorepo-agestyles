# AG-131 · Pausa reversible del laboratorio AgeStyles

El 15 dic 2026 a las 22:29 UTC se detuvieron seis contenedores. Las webs y las APK ARM64 examinadas apuntaban a la API de producción. En las últimas 50 000 líneas de la API antigua predominaba el sondeo de mantenimiento cada 15 segundos. No se observó actividad comercial reciente. El servicio público de actualizaciones sigue en 19296 y la vista previa local usaba 19295.

**Impacto.** Los clientes antiguos que usan las rutas de Descargas `/agestyles-lab/` o `/agestyles-seller/` pueden recibir 502 hasta reactivar el laboratorio. Las reglas del túnel siguen intactas.

Los seis contenedores sumaban 469 MiB de memoria incluida caché y 179 MiB de intercambio según cgroups. Los gateways y la vista previa terminaron con código 137 tras el plazo de parada y la API con 1. Docker no registró OOM. Una vez desconectados los clientes, PostgreSQL y Redis terminaron con 0 y Redis confirmó el guardado final. Se conservaron contenedores, imágenes, montajes y volúmenes. Evitar purgas de contenedores detenidos. El inventario privado en `~/.local/state/agestyles-operations/ag131-20261215.json` contiene metadatos de operación.

El 16 dic a las 01:28 UTC se verificaron los montajes y el estado detenido. Tienda, Negocio, Catálogo, Descargas, actualizaciones (/healthz) y la API local (19085/health) respondieron HTTP 200. Las tres instancias temporales de recuperación y migración siguen activas porque detenerlas descartaría sus datos.

## Reactivar bajo demanda

Ejecutar por etapas. Esperar a que **ambas** bases indiquen healthy antes de iniciar la API. Repetir la consulta de estado si sigue arrancando. Si falla, revisar los registros antes de continuar.

```bash
rtk proxy docker start agestyles-mercur-lab-postgres-1 agestyles-mercur-lab-redis-1
rtk proxy docker inspect --format '{{.Name}} {{.State.Health.Status}}' agestyles-mercur-lab-postgres-1 agestyles-mercur-lab-redis-1
```

```bash
rtk proxy docker start agestyles-buyer-api
rtk proxy docker inspect --format '{{.State.Health.Status}}' agestyles-buyer-api
```

Con la API healthy, iniciar los gateways y verificar ambas rutas con un cliente de laboratorio.

```bash
rtk proxy docker start agestyles-buyer-gateway agestyles-seller-gateway
```

Para la vista previa independiente, ejecutar `rtk proxy docker start agestyles-updates-preview-updates-1`. No se ensayó la reactivación en esta revisión.
