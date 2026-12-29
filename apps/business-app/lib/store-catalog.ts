import type { CsvProduct } from "./catalog-csv-store";
import type { StoreOffer } from "./offer-skus";

type Request = <T>(path: string, method?: string, body?: unknown) => Promise<T>;

/**
 * Every product of the store with its variants, SKU, price and units (AG-250). It fails whole: a
 * missing SKU would make the import create again what the store already has.
 */
export async function loadStoreCatalog(
  request: Request,
): Promise<{ products: CsvProduct[]; offers: StoreOffer[] }> {
  const products = new Map<string, CsvProduct>();
  for (let offset = 0; ;) {
    const page = await request<{ products?: CsvProduct[]; count?: number }>(
      `/vendor/products?limit=100&offset=${offset}&fields=id,title,description,variants.id,variants.title,variants.sku,variants.options.value,variants.options.option.title`,
    );
    const rows = page.products ?? [];
    for (const product of rows) products.set(product.id, product);
    offset += rows.length;
    if (
      !rows.length ||
      offset >= (page.count ?? Infinity) ||
      (page.count == null && rows.length < 100)
    )
      break;
  }
  const { offers } = await request<{ offers?: StoreOffer[] }>("/vendor/agestyles/discounts");
  if (!offers) throw new Error("missing store offers");
  return { products: [...products.values()], offers };
}
