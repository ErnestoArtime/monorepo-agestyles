/** «Plaza de la Revolución» and «plaza revolucion» match: no accents, no case. */
export const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

/** Every typed word appears in the option: «plaza revo» finds «Plaza de la Revolución». */
export const matches = (option: string, typed: string) => {
  const target = plain(option);
  return plain(typed)
    .split(/\s+/)
    .every((word) => target.includes(word));
};

/**
 * The option that what was written can only mean («cerro» → «Cerro»), or null. `ambiguous` is the
 * name of something wider: «La Habana» is the province, not the only municipality that contains
 * those words, so it is never completed (AG-304).
 */
export function settledOption(
  options: readonly string[],
  typed: string,
  ambiguous?: string,
): string | null {
  const wanted = plain(typed);
  if (!wanted) return null;
  const exact = options.find((option) => plain(option) === wanted);
  if (exact) return exact;
  if (ambiguous && matches(ambiguous, wanted)) return null;
  const only = options.filter((option) => matches(option, wanted));
  return only.length === 1 ? only[0]! : null;
}
