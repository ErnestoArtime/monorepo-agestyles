#!/usr/bin/env node
// Crea y publica las familias de tools/catalog/families-proposal.json y asigna a cada
// producto la de su categoría (o la del ascendiente más cercano), sin valores: las tiendas
// los rellenan después. Por defecto solo muestra el plan (dry-run).
//
//   ADMIN_API=https://agestyles-api.eav-labs.com ADMIN_TOKEN=<jwt de administración> \
//     node tools/catalog/apply-families.mjs [--apply]
//
// ESCRIBE EN PRODUCCIÓN con --apply: requiere autorización explícita de Ernesto (AGENTS.md).
import { readFileSync } from "node:fs";

const apply = process.argv.includes("--apply");
const api = process.env.ADMIN_API;
const token = process.env.ADMIN_TOKEN;
if (!api || !token) {
  console.error("Faltan ADMIN_API y ADMIN_TOKEN.");
  process.exit(1);
}
const proposal = JSON.parse(
  readFileSync(new URL("./families-proposal.json", import.meta.url), "utf8"),
);

const handle = (text) =>
  text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

async function call(path, method = "GET", body) {
  const response = await fetch(api + path, {
    method,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${path} → ${response.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : {};
}

function toFields(fields) {
  return fields.map((field) => {
    const options = field.options ?? [];
    return {
      attribute_handle: handle(field.key)
        .replace(/^[^a-z]+/, "a$&")
        .slice(0, 79),
      key: field.key,
      scope: "product",
      type: field.type,
      required: false,
      comparable: field.comparable !== false,
      ...(field.filterable ? { filterable: true } : {}),
      options,
      ...(field.unit
        ? { unit: handle(field.unit).replace(/-/g, "_"), unit_symbol: field.unit }
        : {}),
    };
  });
}

const { categories } = await call("/admin/agestyles/codifiers/categories");
const byId = new Map(categories.map((category) => [category.id, category]));
const byName = new Map(categories.map((category) => [category.name, category]));
const existing = (await call("/admin/catalog-families")).catalog_families;

const familyForCategory = new Map(); // category id → family id (ya existente o creada)
for (const family of existing) familyForCategory.set(family.category_id, family.id);

for (const item of proposal.families) {
  const category = byName.get(item.category);
  if (!category) {
    console.log(`· sin categoría «${item.category}»: se omite`);
    continue;
  }
  if (familyForCategory.has(category.id)) {
    console.log(`· «${item.name}» ya existe`);
    continue;
  }
  console.log(`+ familia «${item.name}» en «${item.category}» (${item.fields.length} campos)`);
  if (!apply) {
    familyForCategory.set(category.id, `(nueva) ${item.name}`);
    continue;
  }
  const created = await call("/admin/catalog-families", "POST", {
    handle: handle(item.name),
    name: item.name,
    category_id: category.id,
    fields: toFields(item.fields),
  });
  await call(
    `/admin/catalog-families/${created.family.id}/versions/${created.version.id}/publish`,
    "POST",
    {},
  );
  familyForCategory.set(category.id, created.family.id);
}

function resolveFamily(categoryId) {
  for (let id = categoryId, depth = 0; id && depth < 8; depth += 1) {
    if (familyForCategory.has(id)) return familyForCategory.get(id);
    id = byId.get(id)?.parent_category_id ?? null;
  }
  return null;
}

let assigned = 0;
let skipped = 0;
for (let offset = 0; ; offset += 100) {
  const page = await call(
    `/admin/products?limit=100&offset=${offset}&fields=id,title,categories.id,metadata`,
  );
  for (const product of page.products) {
    if (product.metadata?.catalog_family_version_id) continue;
    const familyId = (product.categories ?? []).map((c) => resolveFamily(c.id)).find(Boolean);
    if (!familyId) {
      skipped += 1;
      console.log(`· sin familia aplicable: ${product.title}`);
      continue;
    }
    assigned += 1;
    if (!apply) continue;
    const version = (await call(`/admin/catalog-families/${familyId}`)).versions.find(
      (v) => v.status === "published",
    );
    await call(`/admin/products/${product.id}/catalog-family`, "POST", {
      version_id: version.id,
      specifications: {},
    });
  }
  if (page.products.length < 100) break;
}
console.log(`${apply ? "Asignados" : "Se asignarían"}: ${assigned}; sin familia: ${skipped}.`);
if (!apply) console.log("Dry-run: añade --apply para escribir.");
