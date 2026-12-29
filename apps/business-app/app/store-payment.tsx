import type { ManagedStorePayment } from "@agestyles/api-client/store-payment";
import { useCallback } from "react";
import { StorePaymentEditor } from "../components/store-payment-editor";
import { useBusiness } from "../context/business-context";

const PATH = "/vendor/agestyles/payment-details";

/** «Cómo te pagan» of the selected store (AG-257). */
export default function StorePaymentScreen() {
  const { request } = useBusiness();
  const load = useCallback(() => request<ManagedStorePayment>(PATH), [request]);
  const save = useCallback(
    (body: Record<string, unknown>) => request<ManagedStorePayment>(PATH, "POST", body),
    [request],
  );
  return <StorePaymentEditor backLabel="Más" title="Cómo te pagan" load={load} save={save} />;
}
