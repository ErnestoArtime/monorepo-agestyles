# AG-336 · la región elegida debe ganar a las lecturas antiguas

Fallo preexistente reproducido con React 19.1.0 real (sin navegador ni API real), tanto base `066ba54b` como `f27dd3d6`: recarga inicia lectura del id guardado r1/cu; usuario elige r2/us y persiste; llega lectura r1 atrasada y reemplaza la UI, aunque persistencia permanece r2/us. Antes: selected=r1/cu, persisted=r2/us, staleOverwrite=true. Candidato: selected=r2/us, persisted=r2/us, staleOverwrite=false en la misma fixture.

El proveedor mantiene orden de lectura por ticket (incluida hidratación/reload) y revisión de última elección explícita. Una respuesta iniciada antes de elegir conserva la elección si sigue válida; si la lista vieja no admite esa elección, no sustituye lista ni caché. Una recarga comenzada después todavía permite fallback normal si la región/país deja de ofrecerse. Respuestas viejas no pueden cambiar lista/estado/error/loading/failed. Se serializan escrituras de pareja región/país y la caché de listas en colas independientes, sin mezclar escrituras incompatibles; un fallo no bloquea la cola. Estado de contexto memoizado se conserva. No se cambia RegionContext público, CustomerProvider, favoritos, cart/checkout, API ni datos.

## Reproducción y regresiones

Node 24.24.0, React Test Renderer 19.1.0, Esbuild 0.27.0 temporales; la fuente candidata se ejecuta con el renderer real y SDK/AsyncStorage/retry simulados. 7 escenarios aprobados: arranque sin preferencia y loader de recarga vigente; startup de caché inválida con red caída; lectura guardada tardía; lista previa que excluye última elección frente a fallback de lista posterior; dos recargas con respuesta invertida; escrituras de elección concurrentes; caché final de lista más reciente. 6/6 pruebas Node (4 nuevas de orden/cola y 2 existentes region-choice), Prettier 3.10.1. Sin mediciones de dispositivo ni red real.

```bash
d=$(mktemp -d)
npm install --prefix "$d/deps" --no-save --no-package-lock react@19.1.0 react-test-renderer@19.1.0 esbuild@0.27.0
node docs/performance-evidence/ag336/region-react.mjs "$PWD" "$d/deps"
node --test packages/buyer-experience/test/region-read-order.test.ts packages/buyer-experience/test/region-choice.test.ts
```

Colas limitadas al ciclo del proveedor; no se ha medido remontaje simultáneo de dos instancias ni se afirma atomicidad persistente ante cierre forzado entre dos claves de AsyncStorage. El resultado final de escrituras concurrentes dentro del proveedor está probado. Falta validación navegador/Android e integración real. No despliegue.
