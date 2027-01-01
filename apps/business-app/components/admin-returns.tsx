import { Suggestions } from "./admin-choices";
import { Button, ConfirmDialog, useToast } from "@agestyles/ui-native";
import { useEffect, useState } from "react";
import { Text, TextInput, View } from "react-native";
import { useAdmin } from "../context/admin-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { adminError } from "../lib/admin";

type Line = { id: string; title: string; remaining: number };
type Summary = {
  lines: Line[];
  history: { id: string; quantity: number; reason?: string; status: string }[];
};

const units = (count: number) => `${count} ${count === 1 ? "unidad" : "unidades"}`;

export function AdminReturns({ id, onReceived }: { id: string; onReceived: () => void }) {
  const { adminRequest } = useAdmin();
  const theme = useBusinessTheme();
  const toast = useToast();
  const path = "/admin/agestyles/orders/" + id + "/returns";
  const [open, setOpen] = useState(false);
  const [summary, setSummary] = useState<Summary>();
  const [line, select] = useState<Line>();
  const [quantity, setQuantity] = useState("1");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [revision, reload] = useState(0);
  useEffect(() => {
    if (!open) return;
    let active = true;
    setError("");
    setSummary(undefined);
    select(undefined);
    setConfirm(false);
    setReason("");
    setQuantity("1");
    adminRequest<Summary>(path)
      .then((value) => {
        if (active) setSummary(value);
      })
      .catch((e) => {
        if (active) setError(adminError(e, "No se pudieron consultar las devoluciones."));
      });
    return () => {
      active = false;
    };
  }, [open, path, revision, adminRequest]);
  async function submit() {
    if (
      !line ||
      busy ||
      !summary?.lines.includes(line) ||
      !/^[1-9]\d*$/.test(quantity) ||
      Number(quantity) > line.remaining ||
      reason.trim().length < 3
    )
      return;
    setConfirm(false);
    setBusy(true);
    try {
      await adminRequest(path, "POST", {
        item_id: line.id,
        quantity: Number(quantity),
        remaining: line.remaining,
        reason: reason.trim(),
      });
      toast.show(
        "Devolución recibida. Si el pedido estaba cobrado, arriba verás cuánto hay que devolver.",
        "success",
      );
      select(undefined);
      reload((r) => r + 1);
      onReceived();
    } catch (e) {
      toast.show(adminError(e, "Comprueba el historial antes de volver a intentarlo."), "info");
      select(undefined);
      reload((r) => r + 1);
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={{ padding: 16, gap: 12 }}>
      <Button
        title={open ? "Cerrar devoluciones" : "Devoluciones"}
        variant="secondary"
        disabled={busy}
        onPress={() => {
          select(undefined);
          setConfirm(false);
          setOpen(!open);
        }}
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
              {summary.history.map((h) => (
                <Text key={h.id} style={{ color: theme.text }}>
                  {h.status === "received"
                    ? "Recibida"
                    : h.status === "canceled"
                      ? "Cancelada"
                      : "En trámite"}{" "}
                  · {units(h.quantity)} · {h.reason || "Sin motivo registrado"}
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
                  disabled={busy}
                  title={l.title + " · " + units(l.remaining)}
                  onPress={() => {
                    select(l);
                    setReason("");
                    setQuantity("1");
                  }}
                />
              ))}
              {line && (
                <>
                  <Text style={{ color: theme.text }}>
                    Cantidad recibida de {line.title} (máximo {line.remaining})
                  </Text>
                  {line.remaining > 1 ? (
                    <Suggestions
                      items={
                        line.remaining <= 6
                          ? Array.from({ length: line.remaining }, (_, i) => String(i + 1))
                          : ["1", "2", "3", String(line.remaining)]
                      }
                      label="Recibir unidades"
                      selected={quantity}
                      disabled={busy}
                      select={setQuantity}
                    />
                  ) : null}
                  {line.remaining > 6 ? (
                    <TextInput
                      style={theme.field}
                      editable={!busy}
                      accessibilityLabel="Cantidad recibida"
                      keyboardType="number-pad"
                      value={quantity}
                      onChangeText={setQuantity}
                    />
                  ) : null}
                  <Text style={{ color: theme.text }}>
                    Unidades seleccionadas · {quantity || "—"}
                  </Text>
                  {!reason ? (
                    <Suggestions
                      label="Motivo"
                      items={["Cambio de talla", "Artículo incorrecto", "Cambio de opinión"]}
                      disabled={busy}
                      select={setReason}
                    />
                  ) : null}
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
