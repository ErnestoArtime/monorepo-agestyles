import {
  SALES_MODES,
  SALES_MODE_HINT,
  SALES_MODE_LABEL,
  type SalesMode,
} from "@agestyles/api-client/sales-mode";
import { qrMatrix } from "@agestyles/api-client/qr";
import { storeLink } from "@agestyles/api-client/share-links";
import { Button, QrCode, useDialog } from "@agestyles/ui-native";
import { Link, Stack } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Platform, Pressable, Share, StyleSheet, Text, View } from "react-native";
import { OperationList, Section } from "../components/operation-list";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useNotice } from "../hooks/use-notice";
import { serverMessage } from "../lib/admin";
import { usePlan } from "../hooks/use-plan";

type Referrals = { link: string | null; referred: { name: string; label: string }[] };

type Response = {
  mode: SalesMode;
  handle: string | null;
  has_whatsapp: boolean;
  can_edit: boolean;
};

/**
 * «Compartir mi tienda» (AG-80): the store's public link and QR to put on a flyer, a shop window
 * or a WhatsApp status, and how the store takes orders — the platform checkout or only the
 * catalog with orders by WhatsApp.
 */
export default function StoreShareScreen() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { request } = useBusiness();
  const plan = usePlan();
  const dialog = useDialog();
  const mayChangeMode = plan.has("whatsapp_catalog");
  const [data, setData] = useState<Response | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [referrals, setReferrals] = useState<Referrals | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<SalesMode | null>(null);
  const [error, setError] = useState("");
  const [, setNotice] = useNotice();

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await request<Response>("/vendor/agestyles/sales-mode"));
      // The rest is secondary: the screen works without it.
      const [invited, store] = await Promise.all([
        request<Referrals>("/vendor/agestyles/referrals").catch(() => null),
        request<{ seller: { status: string } }>("/vendor/sellers/me?fields=id,status").catch(
          () => null,
        ),
      ]);
      setReferrals(invited);
      setStatus(store?.seller?.status ?? null);
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo cargar la información para compartir."));
    } finally {
      setLoading(false);
    }
  }, [request]);

  useEffect(() => {
    void load();
  }, [load]);

  const link = data ? storeLink(data.handle) : null;
  const matrix = useMemo(() => (link ? qrMatrix(link) : null), [link]);

  async function choose(mode: SalesMode) {
    if (!data || mode === data.mode) return;
    // It changes how every buyer orders, from that moment (AG-304).
    const whatsapp = mode === "catalog_whatsapp";
    const accepted = await dialog.confirm({
      tone: "warning",
      title: whatsapp ? "¿Recibir los pedidos solo por WhatsApp?" : "¿Vender en la plataforma?",
      message: whatsapp
        ? "Tus productos se seguirán viendo, pero nadie podrá añadirlos al carrito, elegir la entrega ni enviar el comprobante: te escribirán por WhatsApp. Los pedidos que ya tienes siguen igual."
        : "Los compradores podrán usar el carrito, con la entrega y las formas de cobro que tengas puestas. Ya no te pedirán desde la ficha por WhatsApp.",
      confirmLabel: whatsapp ? "Solo por WhatsApp" : "Vender en la plataforma",
    });
    if (!accepted) return;
    setSaving(mode);
    setError("");
    try {
      setData(await request<Response>("/vendor/agestyles/sales-mode", "POST", { mode }));
      setNotice(
        whatsapp
          ? "Guardado. Ahora te piden por WhatsApp."
          : "Guardado. Ahora te compran en la plataforma.",
      );
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo guardar el cambio."));
    } finally {
      setSaving(null);
    }
  }

  async function copy(text = link) {
    if (!text) return;
    try {
      if (Platform.OS === "web" && typeof navigator !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(text);
        setNotice("Enlace copiado.");
      } else {
        await Share.share({ message: text });
      }
    } catch {
      setError("No se pudo copiar el enlace.");
    }
  }

  return (
    <OperationList
      title="Compartir mi tienda"
      subtitle="Tu enlace y tu código QR, y cómo recibes los pedidos."
      loading={loading && !data}
      error={error}
      onRefresh={() => void load()}
    >
      <Stack.Screen options={{ title: "Compartir mi tienda" }} />
      {data ? (
        <>
          <Section icon="scan" title="Tu enlace y tu código QR">
            <View style={styles.form}>
              {link && matrix ? (
                <>
                  <Text selectable style={styles.link}>
                    {link}
                  </Text>
                  <View style={styles.qr}>
                    <QrCode
                      matrix={matrix}
                      size={220}
                      accessibilityLabel={`Código QR de ${link}`}
                    />
                  </View>
                  {status && status !== "open" ? (
                    <Text accessibilityRole="alert" style={styles.warning}>
                      Todavía no los repartas: tu tienda no se ve hasta que AgeStyles la apruebe.
                      Entonces empezarán a funcionar.
                    </Text>
                  ) : (
                    <Text style={styles.hint}>
                      Quien lo escanee o abra el enlace verá tus productos. Puedes ponerlo en tu
                      local, en una tarjeta o en tu estado de WhatsApp.
                    </Text>
                  )}
                  <View style={styles.actions}>
                    <Button
                      title={Platform.OS === "web" ? "Copiar enlace" : "Compartir enlace"}
                      onPress={() => void copy()}
                    />
                  </View>
                </>
              ) : (
                <Text style={styles.hint}>
                  Tu tienda aún no tiene una dirección pública. Cuando esté aprobada y publicada,
                  aquí aparecerán el enlace y el código QR.
                </Text>
              )}
            </View>
          </Section>

          {referrals?.link ? (
            <Section icon="send" title="Invitar a otro negocio">
              <View style={styles.form}>
                <Text style={styles.hint}>
                  Comparte este enlace con otro negocio para que abra su tienda en AgeStyles. Aquí
                  verás cómo va su solicitud.
                </Text>
                <Text selectable style={styles.link}>
                  {referrals.link}
                </Text>
                <View style={styles.actions}>
                  <Button
                    title={
                      Platform.OS === "web" ? "Copiar enlace de invitación" : "Compartir invitación"
                    }
                    onPress={() => void copy(referrals.link)}
                  />
                </View>
                {referrals.referred.length ? (
                  referrals.referred.map((store, index) => (
                    <Text key={`${store.name}-${index}`} style={styles.label}>
                      {store.name} · {store.label}
                    </Text>
                  ))
                ) : (
                  <Text style={styles.hint}>Todavía no se ha registrado nadie con tu enlace.</Text>
                )}
              </View>
            </Section>
          ) : null}

          <Section title="Cómo recibes los pedidos">
            <View style={styles.form}>
              {SALES_MODES.map((mode) => {
                const selected = data.mode === mode;
                return (
                  <Pressable
                    key={mode}
                    accessibilityRole="radio"
                    accessibilityState={{ selected, disabled: !data.can_edit || !mayChangeMode }}
                    disabled={!data.can_edit || !mayChangeMode || saving !== null}
                    onPress={() => void choose(mode)}
                    style={[styles.option, selected && styles.optionSelected]}
                  >
                    <Text style={styles.label}>
                      {SALES_MODE_LABEL[mode]}
                      {saving === mode ? " …" : ""}
                    </Text>
                    <Text style={styles.hint}>{SALES_MODE_HINT[mode]}</Text>
                  </Pressable>
                );
              })}
              {!mayChangeMode ? (
                <Text style={styles.hint}>
                  Cambiar cómo recibes los pedidos no está incluido en tu plan (Más › Equipo y
                  cuenta › Mi plan).
                </Text>
              ) : null}
              {!data.has_whatsapp ? (
                <Text accessibilityRole="alert" style={styles.warning}>
                  Para recibir pedidos por WhatsApp necesitas tu número en la información de la
                  tienda.{" "}
                  <Link href="/store-info" style={styles.linkText}>
                    Añadir mi WhatsApp
                  </Link>
                </Text>
              ) : null}
              {!data.can_edit ? (
                <Text style={styles.hint}>
                  Solo el propietario o la administración de la tienda puede cambiarlo.
                </Text>
              ) : null}
            </View>
          </Section>
        </>
      ) : null}
    </OperationList>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    form: { padding: 14, gap: 12 },
    hint: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    label: { color: theme.text, fontSize: 15, fontWeight: "600" },
    link: { color: theme.text, fontSize: 14 },
    linkText: { color: theme.action, fontWeight: "600" },
    warning: { color: theme.error, fontSize: 14, lineHeight: 20 },
    qr: { alignItems: "center", paddingVertical: 4 },
    actions: { alignItems: "flex-start" },
    option: {
      gap: 4,
      padding: 12,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
    },
    optionSelected: { borderColor: theme.action, borderWidth: 2 },
  });
