// The Medusa SDK keeps the HTTP status and message but drops the API error code.
export function isInventoryError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  if ("code" in error && error.code === "insufficient_inventory") return true;
  return (
    "status" in error &&
    error.status === 400 &&
    "message" in error &&
    typeof error.message === "string" &&
    /out of stock|insufficient (?:inventory|stock)|not enough (?:inventory|stock)/i.test(
      error.message,
    )
  );
}

export function addErrorMessage(error: unknown, quantity: number) {
  if (!isInventoryError(error)) return "No se pudo añadir al carrito. Inténtalo de nuevo.";
  return quantity > 1
    ? "No hay suficientes unidades disponibles. Prueba con una cantidad menor."
    : "No quedan más unidades disponibles de este producto.";
}

export function quantityErrorMessage(error: unknown) {
  return isInventoryError(error)
    ? "No hay más unidades disponibles. Tu carrito sigue igual."
    : "No se pudo actualizar la cantidad. Inténtalo de nuevo.";
}
