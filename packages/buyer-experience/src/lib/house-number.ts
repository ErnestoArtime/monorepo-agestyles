/** Where the cross streets begin: «entre J y K», «e/ J y K», «esquina a 12», «y 12». */
const CROSS = /[\s,]+(?:entre|e\/|esq(?:uina)?\.?|y)(?=\s|$)/i;
const MARKED = /(?:#|\bn[º°o]?\.?\s?[º°]?|\bn[uú]m(?:ero)?\.?|\bnro\.?)\s*(\d+[a-z]?)\b/i;
const INSIDE =
  /\b(?:apto?\.?|apartamento|piso|edificio|edif\.?|bloque|interior|int\.?|altos|bajos)(?:\s+(?:\d+\w*|[a-z]\d*)\b)?/gi;
const STREET = /^(?:calle|avenida|ave\.?|av\.?|c\/|calzada)\s+/i;

const beforeCross = (text: string) => text.split(CROSS)[0];

/** The house number someone wrote: a street can also be a number, as in «Calle 23 451». */
export function houseNumber(address: string): string | null {
  const marked = address.match(MARKED)?.[1];
  if (marked) return marked;
  const street = beforeCross(address.replace(INSIDE, " ")).trim().replace(STREET, "");
  const numbers = street.match(/\b\d+[a-z]?\b/gi) ?? [];
  return numbers[/^\d/.test(street) ? 1 : 0] ?? null;
}

export const namesDoor = (address: string) =>
  Boolean(houseNumber(address) || address.match(INSIDE));

/** The chosen street with the number, floor and flat already written, which the map does not know. */
export function keepDoor(written: string, chosen: string): string {
  const number = houseNumber(chosen) ? null : houseNumber(written);
  const at = beforeCross(chosen).length;
  const street = number ? `${chosen.slice(0, at)} #${number}${chosen.slice(at)}` : chosen;
  const inside = chosen.match(INSIDE) ? [] : (written.match(INSIDE) ?? []);
  return [street, ...inside.map((part) => part.trim())].join(", ");
}
