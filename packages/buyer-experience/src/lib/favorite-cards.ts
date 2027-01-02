/** What the catalog accepts in `product_ids` at once (`MAX_SELECTION` of the domain). */
const AT_ONCE = 30;

/**
 * The cards of the saved products, asked by their ids (AG-360): the whole catalog used to be
 * downloaded to find a couple of them. In the order they were saved; what is no longer published
 * is not there.
 */
export async function favoriteCards<T extends { id: string }>(
  ids: readonly string[],
  read: (productIds: string, limit: number) => Promise<{ products: T[] }>,
): Promise<T[]> {
  const groups: string[][] = [];
  for (let i = 0; i < ids.length; i += AT_ONCE) groups.push(ids.slice(i, i + AT_ONCE));
  const pages = await Promise.all(groups.map((group) => read(group.join(","), AT_ONCE)));
  const found = new Map(pages.flatMap(({ products }) => products.map((card) => [card.id, card])));
  return ids.flatMap((id) => found.get(id) ?? []);
}
