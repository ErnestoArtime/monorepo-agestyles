import type { ExecArgs } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import {
  createProductCategoriesWorkflow,
  updateProductCategoriesWorkflow,
  updateProductsWorkflow,
} from "@medusajs/medusa/core-flows";
import { catalogPim } from "../lib/catalog-family-resolution";
import { readHomeContent, writeHomeContent } from "../lib/storefront-home";

/**
 * AG-163: one «Moda» with Ropa, Calzado and Accesorios, and who each product is for in the
 * «Género» characteristic its family already has. The shop's own category is kept and renamed;
 * the demo ones are switched off, not deleted. Prices and stock are not touched.
 *
 *   medusa exec ./src/scripts/organize-fashion.ts          # only says what it would do
 *   APPLY=1 medusa exec ./src/scripts/organize-fashion.ts  # does it; safe to repeat
 */
const MODA = "legacy-category-ropa-72c86bf4f5";
const SHOES = "legacy-category-calzado-9a9cd82cfb";
const DEMO = ["demo-moda", "demo-moda-hombre", "demo-moda-mujer"];
const ROPA = "moda-ropa";
const ACCESORIOS = "moda-accesorios";

type Part = typeof ROPA | typeof ACCESORIOS;
/** From the photos: every garment with one is worn by a man. Without a photo it stays unmarked. */
const PRODUCTS: Record<string, { part: Part; gender?: "Hombre" | "Mujer" | "Unisex" }> = {
  "legacy-product-pantalones-cortos-deportivos-bdf1a7bf0d": { part: ROPA, gender: "Hombre" },
  "legacy-product-pantalones-cortos-deportivos-858d9beff9": { part: ROPA, gender: "Hombre" },
  "legacy-product-pantalones-cortos-deportivos-b9edb9f269": { part: ROPA, gender: "Hombre" },
  "legacy-product-camiseta-de-tirantes-deportiva-44f3bc1dac": { part: ROPA, gender: "Hombre" },
  "legacy-product-camiseta-de-tirantes-deportiva-9168e7eb80": { part: ROPA, gender: "Hombre" },
  "legacy-product-camiseta-de-tirantes-deportiva-2168d82010": { part: ROPA, gender: "Hombre" },
  "legacy-product-camiseta-de-tirantes-deportiva-25ff4dcfbd": { part: ROPA, gender: "Hombre" },
  "legacy-product-camiset-dff8574881": { part: ROPA, gender: "Hombre" },
  "demo-moda-malecon-guayabera": { part: ROPA, gender: "Hombre" },
  "demo-moda-malecon-pantalon-chino": { part: ROPA, gender: "Hombre" },
  "demo-moda-malecon-vestido-lino": { part: ROPA, gender: "Mujer" },
  "demo-moda-malecon-blusa-algodon": { part: ROPA, gender: "Mujer" },
  "demo-moda-malecon-sombrero-yarey": { part: ACCESORIOS, gender: "Unisex" },
  "legacy-product-sueter-termico-85a713a585": { part: ROPA },
};
/** Same title four times: the one without a photo is the unmarked one. */
const SHIRT = /^legacy-product-camiseta-deportiva-[a-f0-9]+$/;

type Category = {
  id: string;
  name: string;
  handle: string;
  is_active: boolean;
  parent_category_id: string | null;
};
type Product = {
  id: string;
  title: string;
  handle: string;
  thumbnail: string | null;
  metadata: Record<string, unknown> | null;
  categories: { id: string; handle: string }[];
};
type Query = {
  graph(input: {
    entity: string;
    fields: string[];
    filters?: Record<string, unknown>;
  }): Promise<{ data: unknown[] }>;
};

export default async function organizeFashion({ container }: ExecArgs) {
  const apply = process.env.APPLY === "1";
  const say = (line: string) => console.log(`${apply ? "HECHO" : "HARÍA"} · ${line}`);
  const query = container.resolve(ContainerRegistrationKeys.QUERY) as unknown as Query;
  const readCategories = async () =>
    new Map(
      (
        (await query.graph({
          entity: "product_category",
          fields: ["id", "name", "handle", "is_active", "parent_category_id"],
          filters: { handle: [MODA, SHOES, ROPA, ACCESORIOS, ...DEMO] },
        })) as { data: Category[] }
      ).data.map((category) => [category.handle, category]),
    );
  let categories = await readCategories();
  const moda = categories.get(MODA);
  const shoes = categories.get(SHOES);
  if (!moda || shoes?.parent_category_id !== moda.id)
    throw new Error("Las categorías no son las esperadas: no se cambia nada.");

  // Check everything before the first write.
  const { data } = await query.graph({
    entity: "product",
    fields: [
      "id",
      "title",
      "handle",
      "thumbnail",
      "metadata",
      "categories.id",
      "categories.handle",
    ],
    filters: { categories: { id: [...categories.values()].map((category) => category.id) } },
  });
  const products = data as Product[];
  const plan = products
    .filter((product) => !product.categories.some((category) => category.handle === SHOES))
    .map((product) => {
      const target =
        PRODUCTS[product.handle] ??
        (SHIRT.test(product.handle)
          ? { part: ROPA as Part, ...(product.thumbnail ? { gender: "Hombre" as const } : {}) }
          : null);
      if (!target) throw new Error(`Producto sin decidir: ${product.title} (${product.handle}).`);
      return { product, target };
    });

  const pim = catalogPim(container);
  const families = await pim.listFamilies();
  const clothes = families.find((family) =>
    [categories.get("demo-moda")?.id, categories.get(ROPA)?.id].includes(family.category_id),
  );
  const mixed = families.find((family) => family.category_id === moda.id);
  const clothesVersion = clothes && (await pim.getPublishedVersion(clothes.id));
  const mixedVersion = mixed && (await pim.getPublishedVersion(mixed.id));
  if (!clothes || !clothesVersion || !mixed || !mixedVersion)
    throw new Error("Faltan las fichas «Ropa» o «Ropa y accesorios»: no se cambia nada.");

  // 1. Categories.
  if (moda.name !== "Moda") {
    if (apply)
      await updateProductCategoriesWorkflow(container).run({
        input: { selector: { id: moda.id }, update: { name: "Moda" } },
      });
    say(`renombrar «${moda.name}» a «Moda»`);
  }
  for (const [handle, name, rank] of [
    [ROPA, "Ropa", 0],
    [ACCESORIOS, "Accesorios", 2],
  ] as const) {
    if (categories.has(handle)) continue;
    if (apply)
      await createProductCategoriesWorkflow(container).run({
        input: {
          product_categories: [
            {
              name,
              handle,
              is_active: true,
              is_internal: false,
              parent_category_id: moda.id,
              rank,
            },
          ],
        },
      });
    say(`crear «${name}» dentro de Moda`);
  }
  if (apply) categories = await readCategories();

  // 2. The «Ropa» characteristics belong to the new «Ropa».
  const ropa = categories.get(ROPA);
  if (clothes.category_id !== ropa?.id) {
    if (apply) await pim.updateFamily(clothes.id, { category_id: ropa!.id });
    say("asignar la ficha «Ropa» a la nueva categoría Ropa");
  }

  // 3. Products.
  for (const { product, target } of plan) {
    const family = target.part === ROPA ? clothes : mixed;
    const version = target.part === ROPA ? clothesVersion : mixedVersion;
    const stored = (product.metadata?.catalog_specifications ?? {}) as Record<string, string>;
    // A characteristic someone already filled in is never replaced or lost.
    const fields = new Set(version.fields.map((field) => field.key));
    const lost = Object.keys(stored).filter((key) => !fields.has(key));
    if (lost.length) throw new Error(`${product.title} perdería ${lost.join(", ")}.`);
    const specifications = {
      ...(target.gender ? { Género: target.gender } : {}),
      ...stored,
    };
    const category = categories.get(target.part);
    const same =
      product.categories.length === 1 &&
      product.categories[0]!.id === category?.id &&
      product.metadata?.catalog_family_version_id === version.id &&
      JSON.stringify(stored) === JSON.stringify(specifications);
    if (same) continue;
    if (apply)
      await updateProductsWorkflow(container).run({
        input: {
          products: [
            {
              id: product.id,
              category_ids: [category!.id],
              metadata: {
                ...(product.metadata ?? {}),
                catalog_family_id: family.id,
                catalog_family_version_id: version.id,
                catalog_specifications: specifications,
              },
            },
          ],
        },
      });
    say(
      `${product.title} (${product.handle.slice(-10)}): ${product.categories.map((c) => c.handle).join(", ")} → ${target.part}, ${specifications["Género"] ?? "sin marcar"}`,
    );
  }

  // 4. Home banners that led to the demo category.
  const demoIds = new Set(DEMO.map((handle) => categories.get(handle)?.id).filter(Boolean));
  const home = await readHomeContent(container);
  if (home.banners.some((banner) => demoIds.has(banner.link.value ?? ""))) {
    const banners = home.banners.map((banner) =>
      demoIds.has(banner.link.value ?? "")
        ? { ...banner, link: { ...banner.link, value: moda.id, label: "Moda" } }
        : banner,
    );
    if (apply) await writeHomeContent(container, { ...home, banners });
    say("el anuncio «Ver moda» lleva a la nueva Moda");
  }

  // 5. The demo categories, now empty, are hidden.
  for (const handle of DEMO) {
    const category = categories.get(handle);
    if (!category?.is_active) continue;
    if (apply)
      await updateProductCategoriesWorkflow(container).run({
        input: { selector: { id: category.id }, update: { is_active: false } },
      });
    say(`ocultar la categoría de demostración «${category.name}»`);
  }
  console.log(
    `FIN · ${plan.length} productos revisados${apply ? "" : " · simulación, no se ha cambiado nada"}`,
  );
}
