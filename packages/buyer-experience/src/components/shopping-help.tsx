import { useKeyboardCover } from "@agestyles/ui-native";
import { emailHref, whatsappHref } from "@agestyles/api-client/store-info";
import { Icon, type IconName } from "@agestyles/icons";
import { useRouter } from "expo-router";
import { createContext, useContext, useState, useRef, useEffect, type ReactNode } from "react";
import {
  View,
  Text,
  ScrollView,
  TextInput,
  Pressable,
  Linking,
  Modal,
  KeyboardAvoidingView,
  Platform,
  Keyboard,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { buyerHref, publicStoreUrl, support } from "../config";
import { Colors } from "../constants/theme";
import { useCustomer } from "../context/customer-context";
import { useRegion } from "../context/region-context";
import { useColorScheme } from "../hooks/use-color-scheme";
import { useResponsive } from "../hooks/use-responsive";
import { fetchCatalog, type CatalogPage } from "../lib/storefront";
import { BuyerChatDialog } from "./buyer-chat";

const Help = createContext<(query?: string, topic?: Topic) => void>(() => {});
export const useShoppingHelp = () => useContext(Help);
const home = "/(drawer)/(tabs)/(home)";
const open = (url: string) => void Linking.openURL(url).catch(() => undefined);
type Topic = "start" | "search" | "delivery" | "orders" | "contact" | "chat";

export function ShoppingHelpProvider({ children }: { children: ReactNode }) {
  const [initial, show] = useState<{ query: string; topic: Topic } | null>(null);
  const { customer, loading } = useCustomer();
  return (
    <Help.Provider
      value={(query = "", topic = query ? "search" : "start") => {
        Keyboard.dismiss();
        show({ query, topic });
      }}
    >
      {children}
      {initial !== null && (
        <Guide
          key={customer?.id ?? "guest"}
          initial={initial.query}
          initialTopic={initial.topic}
          signedIn={!!customer}
          loading={loading}
          close={() => show(null)}
        />
      )}
    </Help.Provider>
  );
}

function Guide({
  initial,
  initialTopic,
  signedIn,
  loading,
  close,
}: {
  initial: string;
  initialTopic: Topic;
  signedIn: boolean;
  loading: boolean;
  close: () => void;
}) {
  const c = Colors[useColorScheme() ?? "light"];
  const { isWideWeb } = useResponsive();
  const insets = useSafeAreaInsets();
  const { cover, onLayout } = useKeyboardCover();
  const { selectedRegion } = useRegion();
  const router = useRouter();
  const [topic, choose] = useState<Topic>(initialTopic);
  const [draft, edit] = useState(initial);
  const [page, setPage] = useState<CatalogPage>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const epoch = useRef(0);
  const q = draft.trim();
  const regionId = selectedRegion?.id;
  useEffect(
    () => () => {
      epoch.current++;
    },
    [],
  );
  function reset() {
    epoch.current++;
    setBusy(false);
    setPage(undefined);
    setFailed(false);
  }
  async function search() {
    if (!q || !regionId || busy) return;
    reset();
    const current = epoch.current;
    setBusy(true);
    try {
      const next = await fetchCatalog({ regionId, q, limit: 12 });
      if (epoch.current === current) setPage(next);
    } catch {
      if (epoch.current === current) setFailed(true);
    } finally {
      if (epoch.current === current) setBusy(false);
    }
  }
  function go(pathname: string, params: Record<string, string> = {}) {
    close();
    router.push(buyerHref({ pathname, params }));
  }
  const back = () => {
    if (topic === "start") close();
    else {
      reset();
      choose("start");
    }
  };
  const row = (icon: IconName, label: string, run: () => void) => (
    <Pressable
      accessibilityRole="button"
      onPress={run}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        padding: 14,
        borderRadius: 14,
        backgroundColor: pressed ? c.surfaceMuted : c.cardBackground,
        borderColor: c.border,
        borderWidth: 1,
      })}
    >
      <Icon name={icon} color={c.tint} size={21} />
      <Text style={{ flex: 1, fontSize: 16, fontWeight: "600", color: c.text }}>{label}</Text>
      <Icon name="chevronRight" size={16} color={c.icon} />
    </Pressable>
  );
  const note = (text: string) => (
    <Text accessibilityLiveRegion="polite" style={{ color: c.icon, fontSize: 15, lineHeight: 22 }}>
      {text}
    </Text>
  );
  const refine = (key: "talla" | "color", label: string, values: string[] = []) =>
    values.length > 0 && (
      <View style={{ gap: 8 }}>
        <Text style={{ color: c.text, fontWeight: "600" }}>{label}</Text>
        <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
          {values.slice(0, 12).map((value) => (
            <Pressable
              key={value}
              accessibilityRole="button"
              accessibilityLabel={label + " " + value}
              onPress={() => go(home, { q, filtro: "todos", [key]: value })}
              style={({ pressed }) => ({
                paddingHorizontal: 14,
                minHeight: 44,
                justifyContent: "center",
                borderRadius: 22,
                backgroundColor: pressed ? c.tint : c.surfaceMuted,
              })}
            >
              {({ pressed }) => (
                <Text style={{ color: pressed ? c.onTint : c.tint, fontWeight: "600" }}>
                  {value}
                </Text>
              )}
            </Pressable>
          ))}
        </View>
      </View>
    );
  if (topic === "chat") return <BuyerChatDialog signedIn={signedIn} onClose={close} />;
  return (
    <Modal visible transparent onRequestClose={back} animationType="none">
      <KeyboardAvoidingView
        onLayout={onLayout}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{
          flex: 1,
          backgroundColor: "rgba(0,0,0,.42)",
          alignItems: isWideWeb ? "flex-end" : "center",
          justifyContent: "flex-end",
          paddingTop: insets.top + 12,
          paddingHorizontal: isWideWeb ? 24 : 0,
          paddingBottom: isWideWeb ? 24 : cover,
        }}
      >
        <Pressable accessible={false} onPress={close} style={{ position: "absolute", inset: 0 }} />
        <View
          accessibilityViewIsModal
          style={{
            width: "100%",
            maxWidth: 460,
            maxHeight: "94%",
            backgroundColor: c.cardBackground,
            borderRadius: isWideWeb ? 22 : 0,
            borderTopLeftRadius: 22,
            borderTopRightRadius: 22,
            paddingBottom: insets.bottom,
          }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              padding: 12,
              borderBottomWidth: 1,
              borderColor: c.border,
            }}
          >
            {topic !== "start" && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Volver a la ayuda"
                style={{ padding: 11 }}
                onPress={back}
              >
                <Icon name="arrowLeft" size={22} color={c.tint} />
              </Pressable>
            )}
            <Text
              accessibilityRole="header"
              style={{ flex: 1, color: c.text, fontSize: 19, fontWeight: "700", paddingLeft: 6 }}
            >
              {
                {
                  start: "¿En qué te ayudo?",
                  search: "Encuentra un producto",
                  delivery: "Envío y recogida",
                  orders: "Mis pedidos",
                  contact: "Contactar con AgeStyles",
                }[topic]
              }
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cerrar ayuda"
              style={{ padding: 11 }}
              onPress={close}
            >
              <Icon name="close" size={22} color={c.tint} />
            </Pressable>
          </View>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: 18, gap: 12 }}
          >
            {topic === "start" && (
              <>
                {row("search", "Buscar en todas las tiendas", () => choose("search"))}
                {row("truck", "¿Cómo recibo mi compra?", () => choose("delivery"))}
                {row("package", "¿Dónde está mi pedido?", () => choose("orders"))}
                {row("send", "Contactar con AgeStyles", () => choose("contact"))}
                {process.env.EXPO_PUBLIC_BUYER_CHAT_ENABLED === "true" &&
                  !loading &&
                  row("help", "Escribir al asistente", () => choose("chat"))}
              </>
            )}
            {topic === "contact" && (
              <>
                {note(
                  "Escríbenos si algo falla en la app o si una tienda no te responde. Si es por un pedido, dinos su número.",
                )}
                {support.whatsapp &&
                  row("phone", "Escribir por WhatsApp", () =>
                    open(whatsappHref(support.whatsapp!)),
                  )}
                {row("send", "Escribir un correo", () => open(emailHref(support.email)))}
                {/* Without a mail app the button does nothing: the address can be copied. */}
                <Text selectable style={{ color: c.text, fontSize: 15 }}>
                  {support.email}
                </Text>
                {row("info", "Términos", () => open(publicStoreUrl("/terminos")))}
                {row("shieldCheck", "Privacidad", () => open(publicStoreUrl("/privacidad")))}
              </>
            )}
            {topic === "orders" && (
              <>
                {note(
                  signedIn
                    ? "Abre el pedido para consultar su estado y la entrega de cada tienda."
                    : "Entra con la cuenta que usaste al comprar. Encontrarás el seguimiento en Mi cuenta → Mis pedidos.",
                )}
                {!loading &&
                  row("user", signedIn ? "Ver mis pedidos" : "Iniciar sesión", () =>
                    go("/(drawer)/(tabs)/account/" + (signedIn ? "orders" : "login")),
                  )}
              </>
            )}
            {topic === "delivery" && (
              <>
                {note(
                  "En el carrito, pulsa «Ir a pagar» e indica tu dirección. En el paso de envío verás las opciones y el coste de cada tienda antes de confirmar.",
                )}
                {note(
                  "Si prefieres recoger la compra, elige la recogida cuando la tienda la ofrezca.",
                )}
                {row("shoppingCart", "Abrir mi carrito", () => go("/(drawer)/(tabs)/(cart)"))}
              </>
            )}
            {topic === "search" && (
              <>
                {note(
                  "Escribe un producto o una marca. Si hay tallas o colores, podrás elegirlos aquí.",
                )}
                <TextInput
                  value={draft}
                  maxLength={100}
                  onChangeText={(value) => {
                    reset();
                    edit(value);
                  }}
                  accessibilityLabel="Producto o marca"
                  placeholder="Por ejemplo, tenis blancos"
                  placeholderTextColor={c.icon}
                  returnKeyType="search"
                  onSubmitEditing={() => void search()}
                  style={{
                    fontSize: 16,
                    color: c.text,
                    backgroundColor: c.surfaceMuted,
                    paddingHorizontal: 14,
                    minHeight: 48,
                    borderRadius: 12,
                  }}
                />
                <Pressable
                  accessibilityRole="button"
                  disabled={!q || busy || !regionId}
                  onPress={() => {
                    Keyboard.dismiss();
                    void search();
                  }}
                  style={({ pressed }) => ({
                    opacity: pressed ? 0.8 : 1,
                    backgroundColor: q && regionId ? c.tint : c.surfaceMuted,
                    minHeight: 46,
                    justifyContent: "center",
                    alignItems: "center",
                    borderRadius: 12,
                  })}
                >
                  <Text style={{ fontWeight: "700", color: q && regionId ? c.onTint : c.icon }}>
                    {busy ? "Buscando…" : failed ? "Reintentar" : "Buscar"}
                  </Text>
                </Pressable>
                {!regionId && note("Esperando la región de compra…")}
                {failed && note("No se pudo consultar el catálogo. Comprueba tu conexión.")}
                {page && page.count > 0 && (
                  <>
                    {row(
                      "search",
                      page.count === 1 ? "Ver el producto" : "Ver los " + page.count + " productos",
                      () => go(home, { filtro: "todos", q }),
                    )}
                    {refine("talla", "Talla", page.facets.sizes)}
                    {refine("color", "Color", page.facets.colors)}
                  </>
                )}
                {page && page.count === 0 && (
                  <>
                    {note("No hay coincidencias. Prueba con menos palabras o explora el catálogo.")}
                    {q.includes(" ") &&
                      row("search", "Buscar «" + q.split(/\s+/)[0] + "»", () =>
                        go(home, { filtro: "todos", q: q.split(/\s+/)[0] }),
                      )}
                    {row("store", "Ver todos los productos", () => go(home, { filtro: "todos" }))}
                  </>
                )}
              </>
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
