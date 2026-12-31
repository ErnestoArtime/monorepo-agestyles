/** Keep the full form intact. Only the AI service needs a shorter excerpt. */
export function writingInput(title: string, brand: string, category: string) {
  return {
    title: title.trim().slice(0, 120),
    brand: brand.trim().slice(0, 60) || undefined,
    category: category.trim().slice(0, 60) || undefined,
  };
}

export function specificationInput(
  categoryId: string,
  title: string,
  description: string,
  brand: string,
  category: string,
) {
  return {
    ...writingInput(title, brand, category),
    category_id: categoryId,
    category: category.trim().slice(0, 120) || undefined,
    description: description.trim().slice(0, 2000) || undefined,
  };
}
