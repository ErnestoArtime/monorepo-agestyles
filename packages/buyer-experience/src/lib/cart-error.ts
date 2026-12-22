import { apiMessage, explainError, isStockError } from "@agestyles/api-client/error-cause";

export function addErrorMessage(error: unknown, quantity: number) {
  if (isStockError(error)) {
    return quantity > 1
      ? "La tienda no tiene tantas unidades de este producto. Prueba con una cantidad menor."
      : "No quedan más unidades disponibles de este producto.";
  }
  return (
    apiMessage(error) ??
    explainError(error, "No se pudo añadir al carrito. Actualiza el producto e inténtalo de nuevo.")
  );
}

export function quantityErrorMessage(error: unknown) {
  return isStockError(error)
    ? "No hay más unidades disponibles. Tu carrito sigue igual."
    : (apiMessage(error) ??
        explainError(error, "No se pudo actualizar la cantidad. Inténtalo de nuevo."));
}

export function orderErrorMessage(error: unknown) {
  if (isStockError(error)) {
    return "No se hizo el pedido: ya no quedan suficientes unidades de algún producto. Revisa las cantidades de tu carrito.";
  }
  return (
    apiMessage(error) ??
    explainError(
      error,
      "No se hizo el pedido. Vuelve a elegir la entrega y el pago e inténtalo de nuevo.",
    )
  );
}

/**
 * How many units can still be added and what to tell about them. `available` is null when the
 * store does not say; `inCart` are the units of the same offer already in the cart.
 */
export function unitsLeft(available: number | null | undefined, inCart = 0) {
  if (typeof available !== "number") return { max: undefined, note: null };
  const left = Math.max(0, available - inCart);
  if (!left && inCart) {
    return {
      max: 0,
      note:
        available === 1
          ? "Ya tienes en el carrito la única unidad disponible."
          : "Ya tienes en el carrito todas las unidades disponibles.",
    };
  }
  const more = inCart ? " más" : "";
  return {
    max: left,
    note:
      left === 0 || left > 5
        ? null
        : left === 1
          ? `Solo queda 1 unidad${more}.`
          : `Solo quedan ${left} unidades${more}.`,
  };
}
