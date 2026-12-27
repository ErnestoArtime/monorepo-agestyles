/** The name of a variant, or null for the single one Medusa calls «Default», which says nothing. */
export const variantLabel = (name?: string | null) =>
  name && !/^default( (variant|title))?$/i.test(name.trim()) ? name.trim() : null;
