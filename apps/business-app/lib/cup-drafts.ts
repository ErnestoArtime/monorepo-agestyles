import { parsePrice } from "./catalog-csv";
import { plain } from "./product-list";

export type CupRow = {
  offer_id: string;
  /** Absent from older API versions. */
  product_id?: string | null;
  thumbnail?: string | null;
  title: string;
  variant: string | null;
  usd: number | null;
  cup_price: number | null;
};

/** Pesos as people write them; «5.000» is five thousand, because pesos have no decimals here. */
export function cupValue(text: string): number | null | "invalid" {
  const value = parsePrice(text.replace(/(?<=\d)[.,\s](?=\d{3}(\D|$))/g, ""));
  return typeof value === "number" ? Math.max(1, Math.round(value)) : value;
}

/** Only what was typed and is different from what is saved. */
export function cupChanges(rows: CupRow[], drafts: Record<string, string>) {
  return rows.flatMap(({ offer_id, cup_price }) => {
    if (drafts[offer_id] === undefined) return [];
    const value = cupValue(drafts[offer_id]);
    return value === cup_price ? [] : [{ offer_id, cup_price: value }];
  });
}

/** The variants of each product together, of the products that match the search. */
export function cupGroups(rows: CupRow[], query: string) {
  const words = plain(query).split(/\s+/).filter(Boolean);
  const groups = new Map<string, CupRow[]>();
  for (const row of rows) {
    const key = row.product_id ?? row.offer_id;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups].flatMap(([key, group]) => {
    const text = plain([group[0].title, ...group.map(({ variant }) => variant ?? "")].join(" "));
    return words.every((word) => text.includes(word)) ? [{ key, rows: group }] : [];
  });
}
