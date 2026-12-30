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
import { storeSections } from "../../lib/sections";
import { memberDisplayName, memberRoleLabel } from "../../lib/roles";
import { useStoreUnread } from "../../hooks/use-store-unread";
import { usePlan } from "../../hooks/use-plan";
import { useSalesQueue } from "../../context/sales-queue";

const SALES = "Existencias y ventas";
/** What a group holds, for this person: «Movimientos, análisis y comisiones». */
const groupDetail = (labels: string[]) => {
  const names = labels.map((label, index) =>
    index ? label.charAt(0).toLowerCase() + label.slice(1) : label,
  );
  const last = names.pop();
  return names.length ? `${names.join(", ")} y ${last}` : (last ?? "");
};
const SECTION_DETAIL: Record<string, string> = {
  "/store-customers": "Quién te compra, cuánto y tus notas privadas.",
  "/movements": "Altas, bajas y ajustes de tus existencias.",
  "/store-restock": "Qué ofrece «Avísame» al agotarse y cuánta gente lo espera.",
  "/store-reviews": "Qué dicen los compradores de tus productos y de tu tienda.",
  "/analytics": "Ventas, más vendidos, stock por agotarse y pedidos por atender.",
  "/commissions": "Gestores de venta, ventas registradas, saldo y retiros.",
  "/store-coupons": "Códigos de descuento para los productos de tu tienda.",
  "/store-setup": "Qué te falta para empezar a vender.",
  "/store-info": "Contacto, dirección, horario y redes.",
  "/store-delivery": "Si se recoge en tu tienda, si llevas pedidos y cuánto cobras.",
  "/store-size-guides": "Las medidas de cada talla, con texto o con una foto.",
  "/store-closure": "Deja de recibir pedidos unos días, con fecha de vuelta y mensaje.",
  "/store-payment": "Efectivo y las cuentas que ve quien ya te ha comprado.",
  "/store-currency": "La tasa con la que tu tienda muestra y cobra en CUP.",
  "/store-profile": "Cómo se llama tu tienda y cómo la ven los compradores.",
  "/store-template": "Estructura, color, tarjetas y cabecera de tu página.",
  "/store-home": "Carrusel y productos destacados de tu página.",
  "/store-sections": "Agrupa tus productos en tu página de la Tienda.",
  "/store-subdomain": "Pide un nombre propio para tu tienda, como lacasita.",
  "/store-share": "Tu enlace, tu código QR y cómo recibes los pedidos.",
  "/catalog-import": "Sube tus productos desde Excel o CSV.",
  "/catalog-request": "Mándanos tu lista de productos y la preparamos nosotros.",
  "/category-requests": "Propón una categoría nueva para todo el catálogo.",
  "/(tabs)/team": "Invita personas y administra su acceso.",
  "/notifications": "Novedades de los pedidos, pagos e inventario de tu tienda.",
  "/notification-preferences": "Elige qué avisos recibes y cómo.",
};

export default function MoreScreen() {
  const toast = useToast();
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const router = useRouter();
  const { seller, sellers, member, request, selectSeller, logout, loading } = useBusiness();
  const { confirmLeaving } = useSalesQueue();
  const unread = useOptionalNotifications()?.unreadCount ?? 0;
  const storeUnread = useStoreUnread().unread;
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
  const [expanded, setExpanded] = useState<Record<string, boolean>>({ [SALES]: true });
  const plan = usePlan();
  const commissions = useCommissionAccess();
  const disclosure = (group: string, detail: string) => ({
    detail,
    expanded: expanded[group] ?? false,
    onToggle: () => setExpanded((current) => ({ ...current, [group]: !current[group] })),
  });
  // The first group is the tab bar itself.
  const groups = storeSections(member, commissions).slice(1);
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
    if (!(await confirmLeaving("store"))) return;
    try {
      await selectSeller(item);
    } catch {
      toast.show("No se pudo cambiar de tienda. Vuelve a intentarlo.", "error");
    }
  }
  async function signOut() {
    if (!(await confirmLeaving("session"))) return;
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
                {storeUnread[item.id] ? (
                  <Text style={styles.unread}>{storeUnread[item.id]} sin leer</Text>
                ) : null}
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
      {groups.map((group) => (
        <Section
          key={group.title}
          icon={group.icon}
          title={group.title}
          disclosure={disclosure(group.title, groupDetail(group.items.map(({ label }) => label)))}
        >
          {group.items.map((item) => (
            <Row
              key={item.href}
              nested
              icon={item.icon}
              title={item.label}
              trailing={
                item.href === "/notifications" && unread > 0 ? `${unread} sin leer` : undefined
              }
              {...(item.module && !plan.has(item.module)
                ? // A module outside the plan stays listed and opens «Mi plan» instead (AG-82).
                  {
                    detail: "No incluido en tu plan · Ver qué incluye",
                    action: () => router.push("/my-plan"),
                  }
                : {
                    detail:
                      item.href === "/my-plan" ? plan.access?.plan.name : SECTION_DETAIL[item.href],
                    action: () => router.push(item.href as Href),
                  })}
            />
          ))}
          {group.title === SALES && maySell && posSeller === seller?.id && plan.has("pos") ? (
            <Row
              nested
              icon="scan"
              title="Punto de venta"
              detail="Registra una venta presencial."
              action={() => router.push("/pos")}
            />
          ) : null}
          {group.title === SALES && purchasesSeller === seller?.id && member?.is_owner ? (
            <Row
              nested
              icon="shoppingCart"
              title="Compras y proveedores"
              detail="Prepara órdenes y consulta costos."
              action={() => router.push("/purchases" as never)}
            />
          ) : null}
        </Section>
      ))}
      <Section title="Sesión">
        <Row
          icon="userCircle"
          title={memberDisplayName(member)}
          detail={[member?.member?.email, role].filter(Boolean).join(" · ")}
          action={() => router.push("/my-account")}
        />
        <Row
          icon="settings"
          title="Ajustes de la app"
          detail="Tema claro u oscuro, versión y descargas."
          action={() => router.push("/settings")}
        />
        <Row
          icon="shoppingBag"
          title="Comprar en AgeStyles"
          detail="Abre la Tienda sin salir de esta aplicación."
          action={() => router.push("/tienda")}
        />
        <Row
          icon="logOut"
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
    unread: { color: theme.action, fontSize: 13, fontWeight: "600" },
    choiceSub: { color: theme.muted, fontSize: 12, marginTop: 3 },
  });
