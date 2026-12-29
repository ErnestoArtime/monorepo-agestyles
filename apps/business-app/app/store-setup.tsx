import type { StoreInfo } from "@agestyles/api-client/store-info";
import { palette, colors } from "@agestyles/design-tokens";
import { Button } from "@agestyles/ui-native";
import { useIsFocused } from "@react-navigation/native";
import { useRouter, type Href } from "expo-router";
import { useEffect, useState } from "react";
import { useWindowDimensions, Linking, StyleSheet, Text, View } from "react-native";
import { OperationList, Row, Section } from "../components/operation-list";
import { useBusiness } from "../context/business-context";
import { managesStore } from "../lib/sections";
import { useBusinessTheme } from "../hooks/use-business-theme";

type Profile = {
  id: string;
  name: string;
  description?: string | null;
  handle?: string;
  status?: string;
};
type HomeDelivery = {
  mode: string;
  offered: boolean;
  pickup: boolean;
  price: number | null;
  decided: boolean;
};
type Payment = { accepts_cash: boolean; accounts: unknown[] };
type Data = {
  payment?: Payment;
  profile?: Profile;
  info?: StoreInfo;
  published?: number;
  delivery?: HomeDelivery;
};
type Step = { title: string; detail: string; done?: boolean; href: Href };

const CATALOG = "https://catalogo.eav-labs.com";

export default function StoreSetupScreen() {
  const { seller, member, ready, loading: sessionLoading } = useBusiness();

  if (!ready || sessionLoading || (seller && !member)) {
    return <OperationList title="Primeros pasos" subtitle="" loading error="" />;
  }
  if (!seller || !managesStore(member)) {
    return (
      <OperationList
        title="Primeros pasos"
        subtitle=""
        loading={false}
        error="Selecciona una tienda de la que seas titular para abrir el asistente."
      />
    );
  }
  return <StoreChecklist key={seller.id} sellerId={seller.id} name={seller.name} />;
}

function StoreChecklist({ sellerId, name }: { sellerId: string; name: string }) {
  const router = useRouter();
  const { width, fontScale } = useWindowDimensions();
  const compact = width / fontScale < 380;
  const theme = useBusinessTheme();
  const { request } = useBusiness();
  const [data, setData] = useState<Data>({});
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [previewError, setPreviewError] = useState(false);
  const focused = useIsFocused();

  useEffect(() => {
    if (!focused) return;
    let current = true;
    setLoading(true);
    setPreviewError(false);

    void Promise.allSettled([
      request<{ seller: Profile }>("/vendor/sellers/me?fields=id,name,description,handle,status"),
      request<{ info: StoreInfo }>("/vendor/agestyles/store-info"),
      request<{ count: number }>("/vendor/products?limit=1&fields=id&status[]=published"),
      request<HomeDelivery>("/vendor/agestyles/home-delivery"),
      request<Payment>("/vendor/agestyles/payment-details"),
    ]).then(([profile, info, products, delivery, payment]) => {
      if (!current) return;
      const shop =
        profile.status === "fulfilled" && profile.value.seller?.id === sellerId
          ? profile.value.seller
          : undefined;
      const count = products.status === "fulfilled" ? products.value.count : undefined;
      setData({
        profile: shop,
        info: info.status === "fulfilled" ? info.value.info : undefined,
        delivery: delivery.status === "fulfilled" ? delivery.value : undefined,
        payment: payment.status === "fulfilled" ? payment.value : undefined,
        published:
          typeof count === "number" && Number.isInteger(count) && count >= 0 ? count : undefined,
      });
      setLoading(false);
    });

    return () => {
      current = false;
    };
  }, [focused, request, sellerId, refresh]);

  const { profile, info, published, delivery, payment } = data;
  const hasContact = info && Boolean(info.whatsapp || info.phones.length);
  const steps: Step[] = [
    {
      title: "Nombre, logo y descripción",
      detail: profile?.description?.trim()
        ? "Tu descripción ya está guardada."
        : "Describe qué vendes y añade tu logo si lo tienes.",
      done: profile && Boolean(profile.name.trim() && profile.description?.trim()),
      href: "/store-profile",
    },
    {
      title: "Contacto",
      detail: hasContact
        ? "El comprador ya tiene cómo acordar el pago contigo."
        : "Añade un WhatsApp o un teléfono: sin él no puedes poner productos a la venta.",
      done: hasContact,
      href: "/store-info",
    },
    {
      title: "Entrega y recogida",
      detail: delivery?.decided
        ? [
            delivery.pickup ? "Recogida en tu tienda" : "",
            delivery.offered
              ? "entrega a domicilio" +
                (delivery.price === null
                  ? ""
                  : delivery.price === 0
                    ? " gratis"
                    : ` por ${delivery.price.toFixed(2).replace(".", ",")} USD`)
              : "",
          ]
            .filter(Boolean)
            .join(" y ")
            .replace(/^e/, "E") + "."
        : "Di dónde se recoge o si llevas pedidos a domicilio, y a qué precio.",
      done: delivery?.decided,
      href: "/store-delivery",
    },
    {
      title: "Cómo te pagan",
      detail:
        payment && (payment.accepts_cash || payment.accounts.length)
          ? [
              payment.accepts_cash ? "Efectivo" : "",
              payment.accounts.length
                ? `${payment.accounts.length} ${payment.accounts.length === 1 ? "cuenta" : "cuentas"}`
                : "",
            ]
              .filter(Boolean)
              .join(" y ") + "."
          : "Pon tu tarjeta o si aceptas efectivo: el comprador lo ve al hacer el pedido.",
      done: payment && Boolean(payment.accepts_cash || payment.accounts.length),
      href: "/store-payment",
    },
    {
      title: "Catálogo",
      detail: published
        ? `${published} ${published === 1 ? "producto publicado" : "productos publicados"}`
        : "Comprueba que al menos un producto figure como publicado.",
      done: published === undefined ? undefined : published > 0,
      href: "/(tabs)/products",
    },
  ];

  const checked = steps.filter(({ done }) => done === true).length;
  const unavailable = steps.some(({ done }) => done === undefined);
  const preview =
    profile?.status === "open" && profile.handle
      ? `${CATALOG}/tiendas/${encodeURIComponent(profile.handle)}`
      : null;

  return (
    <OperationList
      title="Primeros pasos"
      subtitle=""
      loading={loading}
      error=""
      onRefresh={() => setRefresh((value) => value + 1)}
    >
      <Section first title="Preparación de la tienda">
        <View style={[styles.summary, { backgroundColor: palette.nightBlue }]}>
          <Text style={{ color: palette.white, fontSize: 20, fontWeight: "600" }}>{name}</Text>
          <Text style={{ color: colors.dark.action, fontSize: 14 }}>
            {checked} de {steps.length} pasos completos
          </Text>
          <View
            accessibilityRole="progressbar"
            accessibilityLabel="Preparación de la tienda"
            accessibilityValue={{ min: 0, max: steps.length, now: checked }}
            style={[
              styles.track,
              { backgroundColor: palette.nightBlueHover, borderColor: palette.nightBlueHover },
            ]}
          >
            <View
              style={{
                width: `${(checked / steps.length) * 100}%`,
                height: "100%",
                backgroundColor: colors.dark.action,
              }}
            />
          </View>
        </View>

        {steps.map((step) => (
          <Row
            key={step.title}
            icon={step.done === undefined ? "help" : step.done ? "check" : "arrowRight"}
            title={step.title}
            detail={
              step.done === undefined
                ? "No se pudo consultar este paso."
                : compact
                  ? (step.done ? "Completo · " : "Pendiente · ") + step.detail
                  : step.detail
            }
            trailing={
              compact
                ? undefined
                : step.done === undefined
                  ? "Por verificar"
                  : step.done
                    ? "Completo"
                    : "Pendiente"
            }
            action={() => router.push(step.href)}
          />
        ))}
        {published === 0 ? (
          <Row
            icon="send"
            title="¿Prefieres que lo preparemos nosotros?"
            detail="Mándanos tu lista de productos, en el formato que la tengas."
            action={() => router.push("/catalog-request")}
          />
        ) : null}
        {unavailable ? (
          <View style={styles.summary}>
            <Button
              title="Volver a consultar"
              variant="secondary"
              loading={loading}
              onPress={() => setRefresh((value) => value + 1)}
            />
          </View>
        ) : null}
      </Section>

      {profile ? (
        <Section icon="eye" title="Visibilidad de la tienda">
          <View style={styles.summary}>
            <Text style={{ color: theme.text }}>
              {profile.status === "open"
                ? "Tu tienda es visible en el catálogo."
                : profile.status === "pending_approval"
                  ? "Tu tienda está pendiente de aprobación."
                  : profile.status === "suspended"
                    ? "Tu tienda está suspendida."
                    : "Consulta el estado de publicación con Administración."}
            </Text>
            {preview ? (
              <Button
                title="Ver mi tienda en el catálogo"
                variant="secondary"
                onPress={() => {
                  setPreviewError(false);
                  void Linking.openURL(preview).catch(() => setPreviewError(true));
                }}
              />
            ) : null}
            {previewError ? (
              <Text accessibilityRole="alert" style={{ color: theme.error }}>
                No se pudo abrir el catálogo.
              </Text>
            ) : null}
          </View>
        </Section>
      ) : null}
    </OperationList>
  );
}

const styles = StyleSheet.create({
  summary: { padding: 16, gap: 12 },
  track: { height: 8, borderRadius: 4, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
});
