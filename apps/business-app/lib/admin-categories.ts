type Named = {
  id: string;
  name: string;
  parent_category_id: string | null;
  is_active?: boolean;
  product_count?: number;
};

const key = ({ parent_category_id: parent, name }: Named) =>
  `${parent ?? ""}|${name.trim().normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()}`;

/**
 * Two categories with the same name in different branches are told apart by their path. When even
 * the branch is the same, by what is different: whether it is hidden and what it has (AG-304).
 */
export function tellApart<T extends Named>(categories: T[]): T[] {
  const times = new Map<string, number>();
  for (const category of categories) times.set(key(category), (times.get(key(category)) ?? 0) + 1);
  return categories.map((category) => {
    if (times.get(key(category)) === 1) return category;
    const { product_count: count } = category;
    const said = [
      category.is_active === false ? "oculta" : "",
      count === undefined ? "" : `${count} ${count === 1 ? "producto" : "productos"}`,
    ].filter(Boolean);
    return said.length
      ? { ...category, name: `${category.name.trim()} (${said.join(", ")})` }
      : category;
  });
}
