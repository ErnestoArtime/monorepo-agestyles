import { AgentCodeField } from "./agent-code-field";
import { Loading } from "../loading";
import { Button } from "../ui/button";
import { Colors } from "../../constants/theme";
import { useColorScheme } from "../../hooks/use-color-scheme";
import { formatPrice } from "../../lib/format-price";
import { getPaymentProviderInfo } from "../../lib/payment-providers";
import { Icon } from "@agestyles/icons";
import type { HttpTypes } from "@medusajs/types";
import React from "react";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useResponsive } from "../../hooks/use-responsive";

interface PaymentStepProps {
  cart: HttpTypes.StoreCart;
  paymentProviders: HttpTypes.StorePaymentProvider[];
  selectedPaymentProvider: string | null;
  loading: boolean;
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
  onSelectProvider,
  onBack,
  onPlaceOrder,
  onCartChanged,
  failed,
  onRetry,
}: PaymentStepProps) {
  const insets = useSafeAreaInsets();
  const { isWideWeb } = useResponsive();
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme ?? "light"];

  return (
    <View style={styles.container}>
      {/* Scrolls: the agent code can open below and the order summary must stay reachable. */}
      <ScrollView style={styles.contentWrapper} keyboardShouldPersistTaps="handled">
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            Seleccionar método de pago
          </Text>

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
                  accessibilityLabel={providerInfo.title}
                  accessibilityState={{ checked: isSelected }}
                >
                  <View style={styles.optionContent}>
                    <Icon
                      size={24}
                      name={providerInfo.icon}
                      color={isSelected ? colors.tint : colors.icon}
                    />
                    <Text
                      style={[
                        styles.optionTitle,
                        {
                          color: isSelected ? colors.tint : colors.text,
                        },
                      ]}
                    >
                      {providerInfo.title}
                    </Text>
                  </View>
                  {isSelected && <Icon name="check" size={20} color={colors.tint} />}
                </TouchableOpacity>
              );
            })
          )}

          <AgentCodeField cart={cart} onChanged={onCartChanged} />

          {/* Wide browsers already show «Tu pedido» beside the steps. */}
          {isWideWeb ? null : (
            <View style={[styles.summary, { borderColor: colors.icon + "30" }]}>
              <Text style={[styles.summaryTitle, { color: colors.text }]}>Resumen de la orden</Text>
              <View style={styles.summaryRow}>
                <Text style={[styles.summaryLabel, { color: colors.text }]}>Subtotal</Text>
                <Text style={[styles.summaryValue, { color: colors.text }]}>
                  {formatPrice(cart.item_subtotal || 0, cart.currency_code)}
                </Text>
              </View>
              {(cart.discount_total || 0) > 0 ? (
                <View style={styles.summaryRow}>
                  <Text style={[styles.summaryLabel, { color: colors.text }]}>Descuento</Text>
                  <Text style={[styles.summaryValue, { color: colors.text }]}>
                    -{formatPrice(cart.discount_total || 0, cart.currency_code)}
                  </Text>
                </View>
              ) : null}
              <View style={styles.summaryRow}>
                <Text style={[styles.summaryLabel, { color: colors.text }]}>Envío</Text>
                <Text style={[styles.summaryValue, { color: colors.text }]}>
                  {formatPrice(cart.shipping_total || 0, cart.currency_code)}
                </Text>
              </View>
              <View style={[styles.summaryRow, styles.totalRow, { borderTopColor: colors.border }]}>
                <Text style={[styles.totalLabel, { color: colors.text }]}>Total</Text>
                <Text style={[styles.totalValue, { color: colors.tint }]}>
                  {formatPrice(cart.total, cart.currency_code)}
                </Text>
              </View>
            </View>
          )}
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
            disabled={!selectedPaymentProvider}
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
    padding: 20,
  },
  buttonContainer: {
    paddingHorizontal: 20,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: "700",
    marginBottom: 20,
  },
  optionCard: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 16,
    borderRadius: 8,
    borderWidth: 1,
    marginBottom: 12,
  },
  optionContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    flex: 1,
  },
  optionTitle: {
    fontSize: 16,
    fontWeight: "600",
  },
  emptyText: {
    fontSize: 16,
    textAlign: "center",
    padding: 20,
  },
  summary: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 16,
    marginTop: 20,
    marginBottom: 20,
  },
  summaryTitle: {
    fontSize: 18,
    fontWeight: "700",
    marginBottom: 12,
  },
  summaryRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  summaryLabel: {
    fontSize: 14,
  },
  summaryValue: {
    fontSize: 14,
    fontWeight: "500",
  },
  totalRow: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  totalLabel: {
    fontSize: 18,
    fontWeight: "700",
  },
  totalValue: {
    fontSize: 20,
    fontWeight: "700",
  },
  buttonRow: {
    flexDirection: "row",
    gap: 12,
  },
  halfButton: {
    flex: 1,
  },
});
