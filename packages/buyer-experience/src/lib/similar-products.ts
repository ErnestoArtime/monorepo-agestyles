import { buyerHref } from "../config";

/** «Ver parecidos» (AG-255, AG-256): what else there is in the categories of a product. */
export const similarHref = (categoryIds: string[]) =>
  buyerHref({
    pathname: "/(drawer)/(tabs)/(home)",
    params: { filtro: "categoria", nombre: "Parecidos", ids: categoryIds.join(",") },
  });
