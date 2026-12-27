import { useCommissionAccess } from "../../hooks/use-commission-access";
import { StoreAvatar } from "../../components/store-avatar";
import { palette, colors } from "@agestyles/design-tokens";
import { useEffect, useState } from "react";
import { useOptionalNotifications } from "@agestyles/features-notifications";
import { useRouter, type Href } from "expo-router";
import { useToast } from "@agestyles/ui-native";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Icon } from "@agestyles/icons";
import { OperationList, Row, Section } from "../../components/operation-list";
import { Seller, useBusiness } from "../../context/business-context";
import { useAdmin } from "../../context/admin-context";
import { useBusinessTheme } from "../../hooks/use-business-theme";
import { hasPermission } from "../../lib/permissions";
import { memberDisplayName, memberRoleLabel } from "../../lib/roles";
import { usePlan } from "../../hooks/use-plan";
import type { ModuleKey } from "@agestyles/api-client/plans";

export default function MoreScreen() {
  const toast = useToast();
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const router = useRouter();
  const { seller, sellers, member, request, selectSeller, logout, loading } = useBusiness();
  const unread = useOptionalNotifications()?.unreadCount ?? 0;
  const { admin } = useAdmin();
  const [purchasesSeller, setPurchasesSeller] = useState<string | null>(null);
  useEffect(() => {
    setPurchasesSeller(null);
    if (!seller || !member?.is_owner || process.env.EXPO_PUBLIC_PURCHASES !== "1") return;
    let live = true;
    void request<{ enabled: boolean }>("/vendor/agestyles/procurement?access=1")
      .then((result) => {
        if (live && result.enabled) setPurchasesSeller(seller.id);
      })
      .catch(() => {
        if (live) setPurchasesSeller(null);
      });
    return () => {
      live = false;
    };
  }, [member?.is_owner, request, seller]);
  const [posSeller, setPosSeller] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({ operation: true });
  const plan = usePlan();
  const commissions = useCommissionAccess();
  const disclosure = (group: string, detail: string) => ({
    detail,
    expanded: expanded[group] ?? false,
    onToggle: () => setExpanded((current) => ({ ...current, [group]: !current[group] })),
  });
  /** A module outside the plan stays listed, marked, and opens «Mi plan» instead (AG-82). */
  const gated = (module: ModuleKey, detail: string, path: string) =>
    plan.has(module)
      ? { detail, action: () => router.push(path as never) }
      : {
          detail: "No incluido en tu plan · Ver qué incluye",
          action: () => router.push("/my-plan"),
        };
  const salesRight = member?.permissions?.orders;
  const maySell = member?.is_owner || salesRight === "edit" || salesRight === "manage";
  useEffect(() => {
    if (!seller || !maySell) return;
    let active = true;
    void request("/vendor/agestyles/pos")
      .then(() => {
        if (active) setPosSeller(seller.id);
      })
      .catch(() => {
        if (active) setPosSeller(null);
      });
    return () => {
      active = false;
    };
  }, [seller, maySell, request]);
  async function switchTo(item: Seller) {
    try {
      await selectSeller(item);
    } catch {
      toast.show("No se pudo cambiar de tienda. Vuelve a intentarlo.", "error");
    }
  }
  async function signOut() {
    await logout();
    router.replace("/entrada" as Href);
  }
  const role = memberRoleLabel(member);
  return (
    <OperationList
      title="Más"
      subtitle="Operación, configuración y cuenta."
      loading={false}
      error=""
    >
      {seller ? (
        <View style={styles.identity}>
          <StoreAvatar name={seller.name} logo={seller.logo} size={42} />
          <View style={{ flex: 1 }}>
            <Text style={styles.shop}>{seller.name}</Text>
            <Text style={styles.role}>{role}</Text>
          </View>
        </View>
      ) : null}
      {sellers.length > 1 ? (
        <Section title="Cambiar de tienda">
          {sellers
            .filter((item) => item.id !== seller?.id)
            .map((item) => (
              <Pressable
                key={item.id}
                disabled={loading}
                accessibilityState={{ busy: loading, disabled: loading }}
                onPress={() => void switchTo(item)}
                style={({ pressed }) => [styles.choice, pressed && { opacity: 0.65 }]}
                accessibilityRole="button"
              >
                <StoreAvatar name={item.name} logo={item.logo} size={38} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.choiceTitle}>{item.name}</Text>
                  <Text style={styles.choiceSub}>
                    {item.handle ? `@${item.handle}` : "Tienda AgeStyles"}
                  </Text>
                </View>
                <Icon name="chevronRight" color={theme.muted} size={20} />
              </Pressable>
            ))}
        </Section>
      ) : null}
      {admin ? (
        <Section title="Administración de AgeStyles">
          <Row
            icon="shieldCheck"
            title="Entrar en Administración"
            detail="Todas las tiendas: usuarios, pedidos, planes y revisión de productos."
            action={() => router.push("/admin/resumen")}
          />
        </Section>
      ) : null}
      <Section
        icon="chart"
        title="Operación"
        disclosure={disclosure("operation", "Ventas, equipo y análisis")}
      >
        {member?.is_owner || member?.permissions?.members === "manage" ? (
          <Row
            title="Equipo y permisos"
            detail="Invita personas y administra su acceso."
            action={() => router.push("/(tabs)/team")}
          />
        ) : null}
        {maySell && seller && posSeller === seller.id && plan.has("pos") ? (
          <Row
            title="Punto de venta"
            detail="Registra una venta presencial."
            action={() => router.push("/pos")}
          />
        ) : null}
        {member?.is_owner || hasPermission(member, "orders") ? (
          <Row
            title="Análisis"
            {...gated(
              "analytics",
              "Ventas, más vendidos, stock por agotarse y pedidos por atender.",
              "/analytics",
            )}
          />
        ) : null}
        {hasPermission(member, "products") ? (
          <Row
            title="Agotados y avisos"
            detail="Qué se sigue viendo al agotarse y cuánta gente lo espera."
            action={() => router.push("/store-restock")}
          />
        ) : null}
        {seller && purchasesSeller === seller.id && member?.is_owner ? (
          <Row
            title="Compras y proveedores"
            detail="Prepara órdenes y consulta costos."
            action={() => router.push("/purchases" as never)}
          />
        ) : null}
        {commissions ? (
          <Row
            title="Comisiones"
            {...gated(
              "sales_agents",
              "Gestores de venta, ventas registradas, saldo y retiros.",
              "/commissions",
            )}
          />
        ) : null}
      </Section>
      <Section
        icon="settings"
        title="Configurar tienda"
        disclosure={disclosure("store", "Perfil, contacto, entrega y moneda")}
      >
        {member?.is_owner ? (
          <Row
            title="Configurar mi tienda"
            detail="Revisa el perfil, contacto, entrega y catálogo."
            action={() => router.push("/store-setup")}
          />
        ) : null}
        <Row
          title="Perfil de la tienda"
          detail="Logo, portada y descripción que ven los compradores."
          action={() => router.push("/store-profile")}
        />
        <Row
          title="Información de la tienda"
          detail="Recogida o envío, contacto, dirección, horario y redes."
          action={() => router.push("/store-info")}
        />
        <Row
          title="Entrega a domicilio"
          {...gated(
            "delivery",
            "Cuánto cobra tu tienda por llevar los pedidos.",
            "/store-delivery",
          )}
        />
        <Row
          title="Moneda y tasa"
          detail="La tasa con la que tu tienda muestra y cobra en CUP."
          action={() => router.push("/store-currency")}
        />
        <Row
          title="Cupones"
          {...gated(
            "coupons",
            "Códigos de descuento para los productos de tu tienda.",
            "/store-coupons",
          )}
        />
      </Section>
      <Section
        icon="shoppingBag"
        title="Escaparate y catálogo"
        disclosure={disclosure("appearance", "Diseño, portada, secciones y enlace público")}
      >
        <Row
          title="Compartir mi tienda"
          detail="Tu enlace, tu código QR y cómo recibes los pedidos."
          action={() => router.push("/store-share")}
        />
        <Row
          title="Mi dirección web"
          {...gated(
            "subdomain",
            "Pide un nombre propio para tu tienda, como lacasita.",
            "/store-subdomain",
          )}
        />
        <Row
          title="Diseño de mi tienda"
          {...gated(
            "store_design",
            "Estructura, color, tarjetas y cabecera de tu página pública.",
            "/store-template",
          )}
        />
        <Row
          title="Portada de mi tienda"
          detail="Carrusel y productos destacados de tu página en la Tienda."
          action={() => router.push("/store-home")}
        />
        <Row
          title="Secciones de mi tienda"
          detail="Agrupa tus productos en tu página de la Tienda."
          action={() => router.push("/store-sections")}
        />
        <Row
          title="Solicitar categoría"
          detail="Propón una categoría nueva para todo el catálogo."
          action={() => router.push("/category-requests")}
        />
      </Section>
      <Section
        icon="bell"
        title="Avisos"
        disclosure={disclosure("notices", "Notificaciones y preferencias")}
      >
        <Row
          title="Notificaciones"
          detail="Novedades de los pedidos, pagos e inventario de tu tienda."
          trailing={unread > 0 ? `${unread} sin leer` : undefined}
          action={() => router.push("/notifications")}
        />
        <Row
          title="Preferencias de avisos"
          detail="Elige qué avisos recibes y cómo."
          action={() => router.push("/notification-preferences")}
        />
      </Section>
      <Section
        icon="userCircle"
        title="Cuenta"
        disclosure={disclosure("account", "Plan, sesión y modo comprador")}
      >
        <Row
          title={memberDisplayName(member)}
          detail={[member?.member?.email, role].filter(Boolean).join(" · ")}
        />
        <Row
          title="Mi plan"
          detail={plan.access?.plan.name}
          action={() => router.push("/my-plan")}
        />
        <Row title="Abrir Tienda como cliente" action={() => router.push("/tienda")} />
        <Row
          title="Cerrar sesión"
          detail="Salir de la cuenta de negocio"
          action={() => void signOut()}
        />
      </Section>
    </OperationList>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    identity: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      backgroundColor: palette.nightBlue,
      borderRadius: 16,
      padding: 16,
    },
    shop: { fontSize: 20, fontWeight: "700", color: palette.white },
    role: { fontSize: 14, color: colors.dark.action, marginTop: 3 },
    choice: {
      minHeight: 56,
      paddingVertical: 9,
      paddingHorizontal: 14,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      borderBottomColor: theme.border,
      borderBottomWidth: StyleSheet.hairlineWidth,
    },
    choiceTitle: { color: theme.text, fontSize: 14, fontWeight: "500" },
    choiceSub: { color: theme.muted, fontSize: 12, marginTop: 3 },
  });
