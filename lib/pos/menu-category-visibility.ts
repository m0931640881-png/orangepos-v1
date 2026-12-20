export function isProductVisibleInCategory(
  product: { categoryId?: string | null },
  selectedCategoryId: string,
): boolean {
  const categoryId = typeof product.categoryId === "string" ? product.categoryId.trim() : "";
  return selectedCategoryId === "all" || (!!categoryId && categoryId === selectedCategoryId);
}
