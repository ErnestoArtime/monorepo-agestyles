/** «Demo · Moda Malecón» → «MM», «AgeStyles» → «A»: the prefix every demo store shares is skipped. */
export function storeInitials(name: string): string {
  const own = name.split(" · ").pop() ?? "";
  const words = own.split(/\s+/).filter((word) => /^[\p{L}\p{N}]/u.test(word) && word.length > 2);
  const picked = words.length ? words : own.trim().split(/\s+/);
  return (
    picked
      .slice(0, 2)
      .map((word) => [...word][0] ?? "")
      .join("")
      .toLocaleUpperCase("es") || "T"
  );
}
