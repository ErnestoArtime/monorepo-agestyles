import { AgentCodeField } from "./agent-code-field";
import { Loading } from "../loading";
import { Button } from "../ui/button";
import { Colors } from "../../constants/theme";
import { useColorScheme } from "../../hooks/use-color-scheme";
import { getPaymentProviderInfo } from "../../lib/payment-providers";
import { Icon } from "@agestyles/icons";
import type { HttpTypes } from "@medusajs/types";
import React from "react";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

interface PaymentStepProps {
  cart: HttpTypes.StoreCart;
  paymentProviders: HttpTypes.StorePaymentProvider[];
  selectedPaymentProvider: string | null;
  loading: boolean;
  summary?: React.ReactNode;
  onSelectProvider: (providerId: string) => void;
  onBack: () => void;
  onPlaceOrder: () => void;
  onCartChanged: () => Promise<void> | void;
  /** The methods could not be loaded: offer to retry instead of saying there are none. */
  failed?: boolean;
  onRetry?: () => void;
}

export function PaymentStep({
  cart,
  paymentProviders,
  selectedPaymentProvider,
  loading,
  summary,
  onSelectProvider,
  onBack,
  onPlaceOrder,
  onCartChanged,
  failed,
  onRetry,
}: PaymentStepProps) {
  const insets = useSafeAreaInsets();
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme ?? "light"];

  return (
    <View style={styles.container}>
      {/* Scrolls: the agent code can open below and the order summary must stay reachable. */}
      <ScrollView style={styles.contentWrapper} keyboardShouldPersistTaps="handled">
        <View style={styles.section}>
          {summary}
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Método de pago</Text>

          {loading ? (
            <Loading />
          ) : failed ? (
            <View accessibilityRole="alert">
              <Text style={[styles.emptyText, { color: colors.text }]}>
                No pudimos cargar los métodos de pago. Inténtalo de nuevo.
              </Text>
              <Button title="Reintentar" variant="secondary" onPress={() => onRetry?.()} />
            </View>
          ) : paymentProviders.length === 0 ? (
            <Text style={[styles.emptyText, { color: colors.icon }]}>
              No hay métodos de pago disponibles
            </Text>
          ) : (
            paymentProviders.map((provider) => {
              const providerInfo = getPaymentProviderInfo(provider.id);
              const isSelected = selectedPaymentProvider === provider.id;

              return (
                <TouchableOpacity
                  key={provider.id}
                  style={[
                    styles.optionCard,
                    {
                      backgroundColor: isSelected ? colors.tint + "20" : "transparent",
                      borderColor: isSelected ? colors.tint : colors.icon + "30",
                    },
                  ]}
                  onPress={() => onSelectProvider(provider.id)}
                  accessible
                  accessibilityRole="radio"
                  accessibilityLabel={[providerInfo.title, providerInfo.detail]
                    .filter(Boolean)
                    .join(". ")}
                  aria-checked={isSelected}
                  accessibilityState={{ checked: isSelected }}
                >
                  <View style={styles.optionContent}>
                    <Icon
                      size={24}
                      name={providerInfo.icon}
                      color={isSelected ? colors.tint : colors.icon}
                    />
                    <View style={styles.optionText}>
                      <Text
                        style={[
                          styles.optionTitle,
                          { color: isSelected ? colors.tint : colors.text },
                        ]}
                      >
                        {providerInfo.title}
                      </Text>
                      {providerInfo.detail ? (
                        <Text style={[styles.optionDetail, { color: colors.icon }]}>
                          {providerInfo.detail}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                  {isSelected && <Icon name="check" size={20} color={colors.tint} />}
                </TouchableOpacity>
              );
            })
          )}

          <AgentCodeField cart={cart} onChanged={onCartChanged} />
        </View>
      </ScrollView>

      <View
        style={[
          styles.buttonContainer,
          { backgroundColor: colors.background, borderTopColor: colors.icon + "30" },
          { paddingBottom: insets.bottom + 12 },
        ]}
      >
        <View style={styles.buttonRow}>
          <Button title="Atrás" variant="secondary" onPress={onBack} style={styles.halfButton} />
          <Button
            title="Realizar pedido"
            onPress={onPlaceOrder}
            loading={loading}
            disabled={failed || !paymentProviders.some(({ id }) => id === selectedPaymentProvider)}
            style={styles.halfButton}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  contentWrapper: {
    flex: 1,
  },
  section: {
    padding: 16,
  },
  buttonContainer: {
    paddingHorizontal: 20,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: "700",
    marginBottom: 12,
  },
  optionCard: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    padding: 16,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 12,
  },
  optionContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    flex: 1,
  },
  optionText: { flex: 1, gap: 3 },
  optionDetail: { fontSize: 13, lineHeight: 18 },
  optionTitle: {
    fontSize: 16,
    fontWeight: "600",
  },
  emptyText: {
    fontSize: 16,
    textAlign: "center",
    padding: 16,
  },
  buttonRow: {
    flexDirection: "row",
    gap: 12,
  },
  halfButton: {
    flex: 1,
  },
});
