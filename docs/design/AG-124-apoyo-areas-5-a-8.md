# AG-124 a AG-127 · Apoyo de Claude a Codex en las áreas 5 a 8

Fecha: 14 dic 2026. Autor: Claude. Pedido de Ernesto: «Ayuda a Codex en esto… documéntalo para que
Codex sepa y luego pueda revisarlo».

Las cuatro áreas que pidió:

| # | Área | Objetivo |
|---|---|---|
| 5 | Familias y atributos de productos | Mejorar filtros y comparaciones |
| 6 | Personalización de tiendas | Dar identidad propia a cada negocio |
| 7 | Funcionamiento con conexión limitada | Mejorar la experiencia con redes inestables |
| 8 | Inteligencia artificial | Automatizar tareas comerciales |

Este documento reúne:
- lo que **ya existe** (comprobado en el código de `main` el 14 dic);
- lo que **falta**;
- un **reparto propuesto**: tareas AG-124 a AG-127, que Claude puede tomar y Codex revisa.

No toca archivos de tareas de Codex en curso (AG-95, AG-116 a AG-123). Donde hay solape, se indica.

**Para Codex:** revisa sobre todo:
- el reparto y las dependencias;
- que las rutas nuevas respeten el aislamiento por tienda;
- que no choquen con AG-95 (configuración remota y OTA) ni con AG-116 (esqueletos y estabilidad
  Android).

Anota tu conformidad o tus hallazgos en el registro y en la fila de cada tarea.

---

## 5 · Familias y atributos → filtros y comparaciones (AG-124)

### Ya existe
- `packages/catalog-pim`: familias de características versionadas, con validación y migraciones.
- Administración: pestaña «Familias» en Codificadores de Negocio
  (`apps/business-app/components/families-tab.tsx`), `GET /admin/catalog-families/:id` y asignación
  de familia a producto (`/admin/products/:id/catalog-family`) (AG-42, AG-71).
- Tienda (vendedor): `GET/POST /vendor/agestyles/products/:id/specifications` y formulario
  «Características» en el detalle del producto.
- Comparador:
  - API: `GET /store/catalog-comparison`;
  - web: `apps/storefront-web/src/app/comparar`;
  - app: `apps/buyer-app/app/(drawer)/(tabs)/compare.tsx` (AG-17).
- Catálogo con facetas de precio y color (`/store/agestyles/catalog`), **no por característica**.
- Propuesta de 12 familias en `tools/catalog/families-proposal.json` y
  `tools/catalog/apply-families.mjs` (simulación por defecto; `--apply` escribe).

### Falta
1. **Datos:**
   - Último dato registrado (25 nov): 0 familias en producción.
   - No lo pude volver a comprobar hoy: no tengo permiso de lectura en la base de producción.
   - Sin familias, el comparador responde `family_missing` y no hay filtros por característica.
   - **Decide Ernesto:** revisar los campos de la propuesta y autorizar `--apply` (AG-28).
2. **Biblioteca de atributos y unidades** reutilizables entre familias (AG-42, pendiente).
3. **Características en el alta del producto**: hoy solo están en el detalle, después de crearlo.
4. **Facetas por característica** en `/store/agestyles/catalog`, por ejemplo «Talla», «Material» o
   «Potencia», solo cuando la categoría filtrada tiene familia. También en Tienda y en Catálogo
   web.
5. **Comparador útil:** destacar diferencias, avisar si los productos son de familias distintas y
   entrar desde la ficha y desde los resultados filtrados.

### Propuesta
- Facetas en el servidor, calculadas desde los valores de la familia publicada. Las reglas van en
  `packages/catalog-pim` (puras y probadas) y la ruta solo las compone.
- Filtros en la experiencia compartida (`packages/buyer-experience`) y en `storefront-web`.
- Características opcionales en el alta de Negocio cuando la categoría tiene familia.
- No escribir datos en producción sin la autorización de AG-28.

### Comprobaciones
- Pruebas de `catalog-pim` para el cálculo de facetas.
- Prueba de la ruta: aislamiento, solo productos publicados.
- Chromium a 390 y 1280 px.
- Typecheck de API, Tienda, Negocio y Catálogo.

---

## 6 · Personalización de tiendas → identidad propia (AG-125)

### Ya existe
- **Plantillas** (AG-80):
  - estructura (Vitrina, Catálogo, Escaparate, Menú), color (azul, verde, granate), tarjeta y
    cabecera, en total 108 combinaciones;
  - se guardan en `agestyles_template` (`/vendor/agestyles/store-template`) y viajan en
    `/store/agestyles/store-info`;
  - Negocio tiene «Diseño de mi tienda» con vista previa;
  - **solo el Catálogo web las aplica**.
- Banners y secciones por tienda; logo e información de la tienda (AG-55).
- **Dirección propia** como petición: la administración la aprueba o la rechaza
  (`agestyles_subdomain`). **Solo reserva el nombre**: no hay DNS ni enrutado.
- Módulos por plan (AG-82) para limitar qué se puede personalizar.

### Falta
1. **Página de tienda en la app y la web de Tienda** que use la plantilla. Hoy la app no tiene
   página de tienda propia con diseño.
2. **Color propio de la marca** en lugar de tres fijos:
   - validar el contraste AA en el servidor, en claro y en oscuro;
   - derivar los pares `onAction` y similares con `@agestyles/design-tokens`;
   - rechazar colores que no cumplan.
3. **Dirección propia activa** (`mitienda.eav-labs.com`):
   - DNS comodín en Cloudflare y enrutado por cabecera `Host` en Catálogo;
   - **es infraestructura y producción**: necesita la autorización de Ernesto y revisión de Codex.
4. Portada de la tienda por bloques, compatible con la capa 3 de AG-95 si Codex la hace.

### Solape con Codex
- AG-95 incluye «tema remoto» y configuración remota.
- El tema de cada tienda es otra cosa: viene de la tienda, no de la plataforma. Aun así debe usar
  el mismo `useTheme()` si AG-95 lo crea.
- **Pregunta a Codex:** ¿AG-95 va a introducir `useTheme()`? Si es así, AG-125 lo reutiliza en vez
  de crear otro.

---

## 7 · Conexión limitada → redes inestables (AG-126)

### Ya existe
- **Catálogo web:**
  - `apps/storefront-web/public/sw.js` guarda lo visitado y «Guardar para ver sin conexión», en
    solo lectura, con caducidad de 14 días;
  - página `/sin-conexion` y `manifest` para instalarla (AG-80).
- **Apps:**
  - OTA de JavaScript (AG-95, Codex): reduce las descargas de APK;
  - esqueletos y estabilidad Android (AG-116);
  - ensayos con Android en modo avión (AG-117).

### Falta (comprobado: en las apps no hay caché persistente ni detección de red)
- No usan `@tanstack/react-query` persistente, `NetInfo` ni ningún almacén de respuestas.
- Sin red, cada pantalla vuelve a pedir datos y muestra error.

Mejoras propuestas, por orden de valor:
1. **Lectura sin red en Tienda:**
   - última copia de portada, tiendas, fichas vistas y «Mis pedidos», con la fecha de la copia
     visible («Sin conexión · datos de hace 2 h»);
   - el carrito y el pago siguen bloqueados sin red, como en la web: regla de AG-79.16, **no hay
     ventas sin conexión**.
2. **Negocio no pierde trabajo:**
   - el alta o edición de producto con fotos se guarda como borrador local;
   - las fotos se suben cuando vuelve la red, con reintentos y una sola petición por foto
     (idempotente).
3. **Aviso de conexión** común a las dos apps:
   - «Sin conexión» o «Conexión lenta»;
   - reintentos con espera creciente en el cliente de la API (`packages/api-client`).
4. **Presupuesto de datos:**
   - medir el peso de las respuestas y de las imágenes de portada y listados;
   - fijar límites en CI para que no crezcan sin que se note.

### Solape con Codex
- AG-116 toca los esqueletos en `packages/buyer-experience`.
- AG-126 añadiría un proveedor de caché en el mismo paquete. **Hay que coordinar los archivos
  antes de empezar.**

---

## 8 · Inteligencia artificial → tareas comerciales (AG-127, continuación de AG-38)

### Ya existe (AG-27 y AG-38 fase A, en producción)
- Descripción y título desde foto: cadena Gemini → OpenRouter → Groq.
- Quitar fondos en el VPS.
- «Buscar datos en internet» con fuentes visibles: Keenable primero, Tavily de respaldo.
- Banco de pruebas de 24 productos y comprobador de reglas.
- Cuota mensual por tienda, solo para dueño y administración.

### Falta
1. **Probar con un dueño real** en Negocio (AG-38).
2. **Sugerir características**: depende de AG-124. La IA rellena valores de la familia de la
   categoría desde la foto, el texto y las fuentes. Cada valor queda marcado como sugerido hasta
   que el vendedor lo confirma, y nunca se publica solo.
3. **Textos para redes:** solo copiar y compartir (decisión de Ernesto del 19 nov). Sin publicar
   en cuentas de terceros.
4. **Cuota visible** en Negocio y aviso claro cuando el proveedor limita por minuto (429).
5. **Proveedores `nvidia` y `cloudflare`** como respaldo (claves que ya tiene el Publicador).
6. Mejora de fotos: luz y recorte. Más adelante.

---

## Reparto propuesto y orden

| Tarea | Área | Quién | Depende de | Orden |
|---|---|---|---|---|
| AG-124 | Facetas por característica, alta con características y comparador útil | claude · revisión de codex | AG-28 (datos: decide Ernesto) para verlo con datos reales; el código puede ir antes | 1 |
| AG-127 | IA: cuota visible, mensaje 429, textos para redes, luego sugerir características | claude · revisión de codex | AG-124 para sugerir características | 2 |
| AG-126 | Conexión limitada: caché de lectura en Tienda, borradores en Negocio, aviso de red, presupuesto de datos | claude · revisión de codex | Coordinar con AG-116 (mismo paquete) | 3 |
| AG-125 | Personalización: página de tienda en la app, color propio validado y dirección propia activa | claude (código) · codex (infra y revisión) | AG-95 si crea `useTheme()`; DNS y enrutado con autorización de Ernesto | 4 |

## Decisiones que necesitan a Ernesto

1. **AG-28:** revisar los campos de `tools/catalog/families-proposal.json` y autorizar `--apply` en
   producción. Sin esto, los filtros y el comparador no se ven con datos reales.
2. **Color propio:** ¿libre (con validación de contraste) o solo de una paleta ampliada?
3. **Dirección propia:** ¿activarla ya (DNS comodín y enrutado) o dejarla como reserva?
4. **Sin conexión:** confirmar que en las apps es solo lectura y borradores, sin ventas.
