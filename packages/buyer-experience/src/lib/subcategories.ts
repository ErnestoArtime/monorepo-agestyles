type Branch = { id: string; ids: string[]; children?: Branch[] };

/**
 * A banner or a shared link names one category; its page also shows what is in its subcategories,
 * as the side menu does («Moda» includes «Moda hombre» and «Moda mujer», AG-161). The chosen
 * category stays first. Categories missing from the tree are kept as they are.
 */
export function withSubcategories(ids: string[], tree: Branch[]): string[] {
  const branches = tree.flatMap((branch) => [branch, ...(branch.children ?? [])]);
  return [
    ...new Set(ids.flatMap((id) => branches.find((branch) => branch.id === id)?.ids ?? [id])),
  ];
}
