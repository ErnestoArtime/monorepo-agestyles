import { Button, ConfirmDialog, useToast } from "@agestyles/ui-native";
import { useEffect, useRef, useState } from "react";
import { Text, TextInput, View } from "react-native";
import { useAdmin } from "../context/admin-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { adminError } from "../lib/admin";
import {
  clearPendingReturn,
  loadPendingReturns,
  savePendingReturn,
} from "../lib/admin-return-pending";

type Line = { id: string; title: string; remaining: number };
type Receipt = {
  id: string;
  quantity: number;
  reason?: string;
  status: string;
  attempt_id?: string;
  confirmation_pending?: boolean;
  location_id?: string;
  created_at?: string;
  items?: { label: string; quantity: number }[];
};
type Summary = {
  lines: Line[];
  history: Receipt[];
  pending_line_ids: string[];
  attempt_ref: string;
  attempt?: { state: "received" | "pending" | "not_found"; id?: string };
};

export function AdminReturns({ id, onReceived }: { id: string; onReceived: () => void }) {
  const { admin, adminRequest } = useAdmin();
  const theme = useBusinessTheme();
  const toast = useToast();
  const path = "/admin/agestyles/orders/" + id + "/returns";
  const scope = admin ? admin.id + ":" + id : undefined;
  const mountedScope = useRef(scope);
  mountedScope.current = scope;
  const submitting = useRef(false);
  const [open, setOpen] = useState(false);
  const [summary, setSummary] = useState<Summary>();
  const [pending, setPending] = useState<string>();
  const [line, select] = useState<Line>();
  const [quantity, setQuantity] = useState("1");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [revision, reload] = useState(0);

  useEffect(() => {
    setOpen(false);
    select(undefined);
    setPending(undefined);
    setSummary(undefined);
    setConfirm(false);
  }, [scope]);

  useEffect(() => {
    if (!open || !scope) return;
    let active = true;
    setError("");
    setSummary(undefined);
    (async () => {
      const refs = await loadPendingReturns(scope);
      if (!active) return;
      let latest: Summary | undefined;
      let unresolved: { ref: string; attempt: Summary["attempt"] } | undefined;
      let confirmed = 0;
      for (const ref of refs) {
        latest = await adminRequest<Summary>(path + "?attempt_id=" + encodeURIComponent(ref));
        if (!active) return;
        if (latest.attempt?.state === "received" && latest.attempt.id) {
          await clearPendingReturn(scope, ref);
          if (!active) return;
          confirmed++;
        } else if (!unresolved || latest.attempt?.state === "pending") {
          unresolved = { ref, attempt: latest.attempt };
        }
      }
      const result = latest ?? (await adminRequest<Summary>(path));
      if (!active) return;
      if (confirmed > 0) {
        toast.show("Recepción confirmada. No se volvió a registrar.", "success");
        select(undefined);
      }
      setPending(unresolved?.ref);
      setSummary({ ...result, attempt: unresolved?.attempt });
    })().catch((e) => {
      if (active) setError(adminError(e, "No se pudieron consultar las devoluciones."));
    });
    return () => {
      active = false;
    };
  }, [open, path, scope, revision, adminRequest, toast]);

  const canReview =
    (!pending || summary?.attempt?.state === "not_found") &&
    Boolean(line && !summary?.pending_line_ids?.includes(line.id));

  async function submit() {
    if (!line || !scope || !summary || !canReview || submitting.current) return;
    if (
      !/^[1-9]\d*$/.test(quantity) ||
      Number(quantity) > line.remaining ||
      reason.trim().length < 3
    )
      return;
    const reference = pending ?? summary.attempt_ref;
    setConfirm(false);
    submitting.current = true;
    setBusy(true);
    try {
      // Do not send if this client cannot recover the reference after a reload.
      await savePendingReturn(scope, reference);
      if (mountedScope.current !== scope) return;
      setPending(reference);
      const result = await adminRequest<{ id: string; attempt_id: string }>(path, "POST", {
        attempt_id: reference,
        item_id: line.id,
        quantity: Number(quantity),
        remaining: line.remaining,
        reason: reason.trim(),
      });
      if (mountedScope.current !== scope) return;
      if (!result?.id || result.attempt_id !== reference)
        throw new Error("No se confirmó la referencia.");
      await clearPendingReturn(scope, reference);
      if (mountedScope.current !== scope) return;
      toast.show("Devolución recibida. Revisa el reembolso por separado.", "success");
      setPending(undefined);
      select(undefined);
      reload((r) => r + 1);
      onReceived();
    } catch {
      if (mountedScope.current === scope) {
        toast.show(
          "No hay confirmación de esta recepción. Comprueba su referencia antes de repetir.",
          "info",
        );
        select(undefined);
        reload((r) => r + 1);
      }
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  return (
    <View style={{ padding: 16, gap: 12 }}>
      <Button
        title={open ? "Cerrar devoluciones" : "Devoluciones"}
        variant="secondary"
        disabled={busy}
        onPress={() => setOpen(!open)}
      />
      {open && (
        <>
          {error ? (
            <Button
              variant="secondary"
              title="Reintentar consulta"
              onPress={() => reload((r) => r + 1)}
            />
          ) : null}
          {!summary ? (
            <Text style={{ color: theme.muted }}>{error || "Consultando entregas…"}</Text>
          ) : (
            <>
              {pending ? (
                <>
                  <Text style={{ color: theme.text }}>
                    Referencia {pending.slice(0, 8)}.{" "}
                    {summary.attempt?.state === "not_found"
                      ? "No se encontró una recepción. Si confirmas de nuevo, se conserva la misma referencia."
                      : "Recepción pendiente de confirmación. No vuelvas a registrar esta mercancía."}
                  </Text>
                  <Button
                    variant="secondary"
                    title="Comprobar recepción"
                    disabled={busy}
                    onPress={() => reload((r) => r + 1)}
                  />
                </>
              ) : null}
              {summary.history.map((h) => (
                <Text key={h.id} style={{ color: theme.text }}>
                  {h.confirmation_pending
                    ? "Sin confirmar"
                    : h.status === "received"
                      ? "Recibida"
                      : h.status === "canceled"
                        ? "Cancelada"
                        : "En trámite"}{" "}
                  · {h.quantity} uds. · {h.reason || "Sin motivo registrado"}
                  {h.items?.length
                    ? " · " + h.items.map((i) => i.label + " × " + i.quantity).join(", ")
                    : ""}
                  {h.location_id ? " · Almacén " + h.location_id : ""}
                  {h.created_at ? " · " + new Date(h.created_at).toLocaleString("es") : ""}
                  {" · Ref. " + (h.attempt_id ?? h.id).slice(0, 8)}
                </Text>
              ))}
              <Text style={{ color: theme.muted }}>
                {summary.lines.length
                  ? "Registra solo mercancía recibida y apta para volver al inventario. El reembolso se gestiona por separado."
                  : "No hay unidades disponibles para devolución en un único almacén."}
              </Text>
              {summary.lines.map((l) => (
                <Button
                  key={l.id}
                  variant={l.id === line?.id ? "primary" : "secondary"}
                  disabled={
                    busy ||
                    (Boolean(pending) && summary.attempt?.state !== "not_found") ||
                    summary.pending_line_ids?.includes(l.id)
                  }
                  title={
                    l.title +
                    (summary.pending_line_ids?.includes(l.id)
                      ? " · Recepción sin confirmar"
                      : " · " + l.remaining + " disponibles")
                  }
                  onPress={() => {
                    select(l);
                    setReason("");
                    setQuantity("1");
                  }}
                />
              ))}
              {line && canReview && (
                <>
                  <Text style={{ color: theme.text }}>
                    Cantidad recibida de {line.title} (máximo {line.remaining})
                  </Text>
                  <TextInput
                    style={theme.field}
                    editable={!busy}
                    accessibilityLabel="Cantidad recibida"
                    keyboardType="number-pad"
                    value={quantity}
                    onChangeText={setQuantity}
                  />
                  <TextInput
                    style={theme.field}
                    editable={!busy}
                    accessibilityLabel="Motivo de devolución"
                    placeholder="Motivo de devolución"
                    placeholderTextColor={theme.muted}
                    maxLength={300}
                    value={reason}
                    onChangeText={setReason}
                  />
                  <Button
                    title="Registrar devolución"
                    loading={busy}
                    disabled={
                      !/^[1-9]\d*$/.test(quantity) ||
                      Number(quantity) > line.remaining ||
                      reason.trim().length < 3
                    }
                    onPress={() => setConfirm(true)}
                  />
                  <ConfirmDialog
                    visible={confirm}
                    tone="warning"
                    title="Confirmar recepción"
                    message={
                      quantity +
                      " × " +
                      line.title +
                      ". Se registrará la devolución en el almacén de origen. No se transferirá dinero."
                    }
                    primary={{ label: "Confirmar", onPress: () => void submit() }}
                    secondary={{ label: "Cancelar", onPress: () => setConfirm(false) }}
                    onClose={() => setConfirm(false)}
                  />
                </>
              )}
            </>
          )}
        </>
      )}
    </View>
  );
}
