import type { ManagedStorePayment } from "@agestyles/api-client/store-payment";
import { useLocalSearchParams } from "expo-router";
import { useCallback } from "react";
import { StorePaymentEditor } from "../../components/store-payment-editor";
import { useAdmin } from "../../context/admin-context";

/** Administración → Tiendas → «Información» → how any store gets paid (AG-257). */
export default function AdminStorePaymentScreen() {
  const { id, name } = useLocalSearchParams<{ id?: string; name?: string }>();
  const { adminRequest } = useAdmin();
  const path = `/admin/agestyles/stores/${encodeURIComponent(String(id ?? ""))}/payment-details`;
  const load = useCallback(() => adminRequest<ManagedStorePayment>(path), [adminRequest, path]);
  const save = useCallback(
    (body: Record<string, unknown>) => adminRequest<ManagedStorePayment>(path, "POST", body),
    [adminRequest, path],
  );
  return (
    <StorePaymentEditor
      backLabel="Información"
      title={name ? `Cómo le pagan · ${name}` : "Cómo le pagan"}
      load={load}
      save={save}
    />
  );
}
