type Cancellable = {
  status?: string | null;
  fulfillments?: ({ canceled_at?: unknown } | null)[] | null;
};
/** When the buyer sees «Cancelar pedido»; `cancelOrder` checks it again under the order's lock. */
export const buyerMayCancel = (order: Cancellable, openProofs: number) =>
  order.status === "pending" &&
  !openProofs &&
  !(order.fulfillments ?? []).some((parcel) => parcel && !parcel.canceled_at);
