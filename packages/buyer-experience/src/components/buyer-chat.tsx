import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { buyerHref, sdk } from "../config";
import { Colors } from "../constants/theme";
import { useCustomer } from "../context/customer-context";
import { useColorScheme } from "../hooks/use-color-scheme";
import { useResponsive } from "../hooks/use-responsive";
import { askBuyerChat, BUYER_CHAT_MAX_LENGTH, type BuyerChatAnswer } from "../lib/buyer-chat";

const suggestions = ["¿Qué productos tienen?", "¿Cuál es el estado de mis pedidos?"];
const accountOrders = "/(drawer)/(tabs)/account/orders";
const accountLogin = "/(drawer)/(tabs)/account/login";
const catalogProduct = "/(drawer)/(tabs)/(home)/product/[id]";

export function BuyerChatLauncher() {
  const { customer, loading } = useCustomer();
  if (loading) return null;
  // Account transitions unmount the thread and abort requests. No chat history is stored.
  return <BuyerChat key={customer?.id ?? "guest"} signedIn={Boolean(customer)} />;
}

function BuyerChat({ signedIn }: { signedIn: boolean }) {
  const [open, setOpen] = useState(false);
  const colors = Colors[useColorScheme() ?? "light"];
  const { isWideWeb } = useResponsive();
  const insets = useSafeAreaInsets();
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Abrir asistente de compras"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [
          styles.launcher,
          {
            bottom: (isWideWeb ? 20 : 76) + insets.bottom,
            right: 16 + insets.right,
            backgroundColor: colors.tint,
            borderColor: colors.cardBackground,
            opacity: pressed ? 0.85 : 1,
          },
        ]}
      >
        <Text style={{ color: colors.onTint, fontWeight: "700" }}>Asistente</Text>
      </Pressable>
      {open && <BuyerChatDialog signedIn={signedIn} onClose={() => setOpen(false)} />}
    </>
  );
}

type Exchange = { question: string; response: BuyerChatAnswer };

function BuyerChatDialog({ signedIn, onClose }: { signedIn: boolean; onClose: () => void }) {
  const router = useRouter();
  const colors = Colors[useColorScheme() ?? "light"];
  const { isWideWeb } = useResponsive();
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState("");
  const [exchanges, setExchanges] = useState<Exchange[]>([]);
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  const thread = useRef<ScrollView>(null);

  function cancelRequest() {
    request.current?.abort();
    request.current = null;
  }

  useEffect(
    () => () => {
      request.current?.abort();
      request.current = null;
    },
    [],
  );

  function close() {
    cancelRequest();
    onClose();
  }

  async function send(value: string) {
    const question = value.trim();
    if (!question || question.length > BUYER_CHAT_MAX_LENGTH || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setError("");
    setDraft("");
    setPending(question);
    const timeout = setTimeout(() => controller.abort(), 20000);
    try {
      const response = await askBuyerChat(
        (path, init) => sdk.client.fetch(path, init),
        question,
        controller.signal,
      );
      if (request.current !== controller) return;
      if (controller.signal.aborted) throw new Error("Tiempo de espera agotado.");
      // A guest must never render order records, even from a malformed response.
      setExchanges((older) => [
        ...older.slice(-9),
        { question, response: signedIn ? response : { ...response, orders: [] } },
      ]);
    } catch (cause) {
      if (request.current !== controller) return;
      const status =
        typeof cause === "object" && cause !== null && "status" in cause ? cause.status : 0;
      setDraft(question);
      setError(
        controller.signal.aborted
          ? "La respuesta tardó demasiado. Puedes volver a intentarlo."
          : status === 429
            ? "Hay muchas consultas. Espera un momento y vuelve a intentar."
            : status === 401
              ? "Tu sesión ya no está disponible. Vuelve a entrar para consultar pedidos."
              : "El asistente no está disponible ahora. Puedes volver a intentarlo.",
      );
    } finally {
      clearTimeout(timeout);
      if (request.current === controller) {
        request.current = null;
        setPending("");
      }
    }
  }

  const action = (label: string, onPress: () => void) => (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={[styles.inlineButton, { borderColor: colors.border }]}
    >
      <Text style={{ color: colors.tint, fontWeight: "700" }}>{label}</Text>
    </Pressable>
  );
  const openOrders = (requiresLogin: boolean) => {
    close();
    router.push(buyerHref(signedIn && !requiresLogin ? accountOrders : accountLogin));
  };
  const sending = Boolean(pending);
  const canSend = Boolean(draft.trim()) && !sending;
  return (
    <Modal transparent visible animationType="none" onRequestClose={close}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={[
          styles.backdrop,
          {
            justifyContent: isWideWeb ? "flex-end" : "center",
            alignItems: isWideWeb ? "flex-end" : "center",
            paddingTop: 12 + insets.top,
            paddingBottom: 12 + insets.bottom,
            paddingLeft: 12 + insets.left,
            paddingRight: 12 + insets.right,
          },
        ]}
      >
        <View
          accessibilityViewIsModal
          style={[
            styles.dialog,
            {
              backgroundColor: colors.cardBackground,
              borderColor: colors.border,
            },
          ]}
        >
          <View style={[styles.heading, { borderBottomColor: colors.border }]}>
            <View style={styles.headingText}>
              <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
                Asistente de compras
              </Text>
              <Text style={[styles.helper, { color: colors.icon }]}>
                IA · Catálogo, dudas y tus pedidos
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cerrar asistente de compras"
              onPress={close}
              style={styles.close}
            >
              <Text style={{ color: colors.tint, fontWeight: "700" }}>Cerrar</Text>
            </Pressable>
          </View>

          <ScrollView
            ref={thread}
            contentContainerStyle={styles.thread}
            keyboardShouldPersistTaps="handled"
            onContentSizeChange={() => thread.current?.scrollToEnd({ animated: false })}
          >
            {exchanges.length === 0 && !sending && (
              <View style={styles.group}>
                <Text style={{ color: colors.text }}>
                  Dime qué buscas o pregunta por un pedido. No compartas contraseñas, códigos ni
                  datos de pago.
                </Text>
                {suggestions.map((suggestion) => (
                  <View key={suggestion}>{action(suggestion, () => void send(suggestion))}</View>
                ))}
              </View>
            )}
            {exchanges.map(({ question, response }, index) => (
              <View key={index} style={styles.group}>
                <View style={[styles.question, { backgroundColor: colors.tint }]}>
                  <Text style={{ color: colors.onTint }}>{question}</Text>
                </View>
                <View
                  accessibilityLiveRegion="polite"
                  style={[styles.answer, { backgroundColor: colors.surfaceMuted }]}
                >
                  <Text selectable style={{ color: colors.text }}>
                    {response.answer}
                  </Text>
                  {response.products.map((product, i) => (
                    <View key={product.id + i}>
                      {action(product.title, () => {
                        close();
                        router.push(
                          buyerHref({ pathname: catalogProduct, params: { id: product.id } }),
                        );
                      })}
                    </View>
                  ))}
                  {response.orders.map((order, i) => (
                    <Text key={order.id + i} style={{ color: colors.text }}>
                      {order.label} · {order.status}
                    </Text>
                  ))}
                  {(response.requiresLogin || response.orders.length > 0) &&
                    action(
                      response.requiresLogin ? "Entra para ver tus pedidos" : "Ir a Mis pedidos",
                      () => openOrders(response.requiresLogin),
                    )}
                </View>
              </View>
            ))}
            {sending && (
              <View style={styles.group}>
                <View style={[styles.question, { backgroundColor: colors.tint }]}>
                  <Text style={{ color: colors.onTint }}>{pending}</Text>
                </View>
                <View style={styles.pending}>
                  <ActivityIndicator color={colors.tint} />
                  <Text accessibilityLiveRegion="polite" style={{ color: colors.text }}>
                    Consultando…
                  </Text>
                </View>
              </View>
            )}
          </ScrollView>

          <View style={[styles.composer, { borderTopColor: colors.border }]}>
            {error ? (
              <Text accessibilityRole="alert" style={{ color: colors.error }}>
                {error}
              </Text>
            ) : null}
            <View style={styles.inputRow}>
              <TextInput
                accessibilityLabel="Tu pregunta"
                editable={!sending}
                maxLength={BUYER_CHAT_MAX_LENGTH}
                multiline
                onChangeText={setDraft}
                placeholder="Escribe tu pregunta"
                placeholderTextColor={colors.icon}
                style={[styles.input, { color: colors.text, borderColor: colors.border }]}
                value={draft}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: !canSend }}
                disabled={!canSend}
                onPress={() => void send(draft)}
                style={[
                  styles.send,
                  { backgroundColor: canSend ? colors.tint : colors.surfaceMuted },
                ]}
              >
                <Text style={{ color: canSend ? colors.onTint : colors.icon, fontWeight: "700" }}>
                  Enviar
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  launcher: {
    position: "absolute",
    zIndex: 5,
    elevation: 3,
    minHeight: 44,
    paddingHorizontal: 15,
    justifyContent: "center",
    borderWidth: 1,
    borderRadius: 26,
  },
  backdrop: { flex: 1, backgroundColor: "rgba(0, 0, 0, 0.45)" },
  dialog: {
    width: "100%",
    maxWidth: 480,
    height: "100%",
    maxHeight: 610,
    flexShrink: 1,
    borderWidth: 1,
    borderRadius: 18,
    overflow: "hidden",
  },
  heading: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  headingText: { flex: 1 },
  title: { fontSize: 18, fontWeight: "700" },
  helper: { fontSize: 13, marginTop: 2 },
  close: { minHeight: 44, paddingHorizontal: 5, justifyContent: "center" },
  thread: { padding: 14, gap: 12 },
  group: { gap: 8 },
  question: { maxWidth: "90%", alignSelf: "flex-end", padding: 10, borderRadius: 12 },
  answer: { padding: 11, borderRadius: 12, gap: 8 },
  inlineButton: {
    alignSelf: "flex-start",
    minHeight: 44,
    borderRadius: 10,
    borderWidth: 1,
    paddingVertical: 8,
    paddingHorizontal: 10,
    justifyContent: "center",
  },
  pending: { flexDirection: "row", alignItems: "center", gap: 8 },
  composer: { borderTopWidth: 1, padding: 12, gap: 8 },
  inputRow: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 46,
    maxHeight: 110,
    padding: 10,
    borderWidth: 1,
    borderRadius: 10,
  },
  send: { minHeight: 46, paddingHorizontal: 12, justifyContent: "center", borderRadius: 10 },
});
