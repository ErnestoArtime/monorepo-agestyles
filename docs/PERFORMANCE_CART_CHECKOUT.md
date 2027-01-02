# AG-329 · Carrito, checkout y referencias de tema

## Evidencia medida: formateador de importes

Antes, `formatPrice` creaba un `Intl.NumberFormat` por llamada, también en cada fotograma del número animado del carrito. Ahora se reutiliza por moneda normalizada, FIFO con máximo 16 entradas. Se conserva exactamente locale, opciones, tratamiento de cero, valores no finitos y sin moneda, y excepciones de moneda inválida. No afecta a importes contables, persistencia ni API.

Prueba el 2 ene 2027 UTC, Node v24.24.0 Linux x64 en nube aislada. Nueve muestras alternando orden de base/candidato, 4.000 formateos por muestra (USD/usd/CUP/EUR, importes positivos/negativos/decimales). Comparación exacta de cada salida concatenada.

| Métrica | Base | Candidato |
| --- | ---: | ---: |
| Mediana 4.000 formatos | 188.676 ms | 4.180 ms |
| p95 por rango más próximo (n=9) | 207.456 ms | 17.386 ms |
| Diferencias de salida | 0 | 0 |

Reducción de mediana 97,8% (45,1x). Este es un **microbenchmark de cálculo aislado**, no tiempo de página, FPS ni Android/Hermes. No extrapolar.

Muestras crudas en ms (orden de ejecución por variante):
- Base: 193.16872, 158.834408, 182.181735, 165.57954999999993, 178.97417900000005, 192.2322650000001, 191.2686990000002, 188.67600300000004, 207.455514.
- Candidato: 17.385932999999966, 4.179088999999976, 5.226554999999962, 3.247747000000004, 5.980943000000025, 10.084409999999934, 3.979419999999891, 4.179791000000023, 4.169748000000027.

Reproducir desde el mismo entorno y SHA de base (`7cf317f8` conservaba el formateador original):

```sh
mkdir -p /tmp/ag329-ab
git show 7cf317f8:packages/buyer-experience/src/lib/format-price.ts > /tmp/ag329-ab/base.ts
cp packages/buyer-experience/src/lib/format-price.ts /tmp/ag329-ab/candidate.ts
cd /tmp/ag329-ab
node --input-type=module - <<'EOF'
import {performance} from 'node:perf_hooks';
import {formatPrice as base} from './base.ts';
import {formatPrice as candidate} from './candidate.ts';
const values=Array.from({length:4000},(_,i)=>[(i-1000)*.327,['usd','USD','CUP','EUR'][i%4]]);
const measure=(fn)=>{let result='';const start=performance.now();for(const [n,c] of values)result+=fn(n,c);return {ms:performance.now()-start,result}};
const left=[],right=[];
for(let i=0;i<9;i++){const [a,b]=i%2?[measure(candidate),measure(base)].reverse():[measure(base),measure(candidate)];if(a.result!==b.result)throw Error('different values');left.push(a.ms);right.push(b.ms)}
const stat=x=>({n:x.length,median:[...x].sort((a,b)=>a-b)[4],p95:Math.max(...x),raw:x});
console.log(JSON.stringify({node:process.version,operationsPerSample:values.length,baseline:stat(left),candidate:stat(right)},null,2));
EOF
```

## Reducción de recomputación (sin métrica de render aún)

- Carrito: se mantiene el modelo de grupos, orden, problemas, cantidad y filas por identidad de los items y ofertas, que los providers sustituyen al actualizar. La referencia de orden se conserva tras el commit de React, no durante una renderización abandonada. La comprobación de disponibilidad al pagar sigue usando ofertas recién verificadas. Sin cambios en descuentos, moneda, totales, animación, cola de escrituras, datos o navegación.
- Checkout: el cambio de texto local no reconstruye claves y filtros de envío si sus entradas siguen iguales. `shippingKey`, recepción, opciones, selecciones derivadas y plan de presentación memorizados; los handlers de envío y pago vuelven a validar la revisión actual y los importes del servidor exactamente igual. No se memoizan escrituras, validaciones críticas ni recuperación de pago.
- Negocio: `useBusinessTheme` estabiliza la referencia y el campo mientras no cambie el esquema. No añade nuevos tokens ni altera modo oscuro. No se toca la pantalla Resumen, reservada por AG-25.
- Las dependencias de hooks incluyen todas las entradas; no desactivar reglas de lint. Se preserva AG-279, reducción de movimiento y visual del total.

## Regresiones

27/27 pruebas Node locales (2 nuevas de formato, 25 existentes de cola/orden/stock del carrito, resumen/cupones, recepción y plan/envío múltiple, envío gratuito cero, revisión obsoleta, importe congelado, no writes ante opción inválida). Copia aislada de archivos exactos con alias de workspace resueltos como en proyecto; Prettier 3.10.1 printWidth 100. El gate CI completo comprobará React/TS y flujos HTTP con roles. Queda pendiente el perfil de renders/browser/Android con el piloto de AG327, no declarar FPS, memoria, tiempo de navegación ni aceleración de pantalla sin medición. Sin VPS, OTA, cambios de escritura, tarifas o despliegue.
