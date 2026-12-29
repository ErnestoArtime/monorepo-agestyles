import { Loading } from "../loading";
import { Button } from "../ui/button";
import { Colors } from "../../constants/theme";
import { useColorScheme } from "../../hooks/use-color-scheme";
import { formatPrice } from "../../lib/format-price";
import { Icon } from "@agestyles/icons";
import { DELIVERY_UNAVAILABLE_LABEL } from "@agestyles/api-client/delivery";
import type { ShippingOptions } from "@agestyles/api-client/store";
import { isPickupOption } from "../../lib/pickup";
import { PickupPlace } from "../pickup-place";
import { shippingOptionAvailable } from "../../lib/shipping-plan";
import React from "react";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

interface ShippingStepProps {
  shippingOptions: ShippingOptions;
  selectedShipping: Record<string, string>;
  shippingComplete: boolean;
  currencyCode?: string;
  loading: boolean;
  summary?: React.ReactNode;
  pickup?: boolean;
  onSelectOption: (sellerId: string, optionId: string) => void;
  onBack: () => void;
  onNext: () => void;
  /** The options could not be loaded (network or server): different from there being none. */
  failed?: boolean;
  onRetry?: () => void;
}

export function ShippingStep({
  shippingOptions,
  selectedShipping,
  shippingComplete,
  currencyCode,
  loading,
  summary,
  pickup,
  onSelectOption,
  onBack,
  onNext,
  failed,
  onRetry,
}: ShippingStepProps) {
  const insets = useSafeAreaInsets();
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme ?? "light"];

  return (
    <View style={styles.container}>
      <ScrollView style={styles.contentWrapper}>
        <View style={styles.section}>
          {summary}
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            {pickup ? "Dónde lo recoges" : "Entrega por tienda"}
          </Text>
          {loading ? (
            <Loading />
          ) : failed ? (
            <View accessibilityRole="alert" style={styles.failed}>
              <Text style={[styles.emptyText, { color: colors.text }]}>
                No pudimos cargar las opciones de envío. Revisa tu conexión e inténtalo de nuevo.
              </Text>
              <Button title="Reintentar" variant="secondary" onPress={() => onRetry?.()} />
            </View>
          ) : Object.keys(shippingOptions).length === 0 ? (
            <Text style={[styles.emptyText, { color: colors.icon }]}>
              No hay opciones de envío disponibles
            </Text>
          ) : (
            Object.entries(shippingOptions).map(([sellerId, options]) => (
              <View key={sellerId} accessibilityRole="radiogroup">
                <View style={styles.seller}>
                  <Icon name="store" size={18} color={colors.tint} />
                  <Text
                    style={[styles.optionTitle, { color: colors.text, flex: 1, marginBottom: 0 }]}
                  >
                    {options[0]?.seller?.name || "Vendedor"}
                  </Text>
                </View>
                {options.map((option) => {
                  const deliveryIssue = option.delivery_unavailable;
                  const unavailableReason = deliveryIssue
                    ? DELIVERY_UNAVAILABLE_LABEL[deliveryIssue]
                    : option.insufficient_inventory === true
                      ? "No hay existencias para esta opción"
                      : "No se pudo confirmar el precio de esta opción.";
                  const available = shippingOptionAvailable(option);
                  const selected = available && selectedShipping[sellerId] === option.id;
                  return (
                    <TouchableOpacity
                      key={option.id}
                      accessibilityRole="radio"
                      aria-checked={selected}
                      accessibilityState={{ checked: selected, disabled: !available }}
                      disabled={!available}
                      style={[
                        styles.optionCard,
                        {
                          backgroundColor: selected ? colors.surfaceMuted : colors.cardBackground,
                          borderColor: selected ? colors.tint : colors.border,
                          opacity: available ? 1 : 0.6,
                        },
                      ]}
                      onPress={() => onSelectOption(sellerId, option.id)}
                    >
                      <View style={styles.optionInfo}>
                        <Text
                          style={[
                            styles.optionTitle,
                            { color: selected ? colors.tint : colors.text },
                          ]}
                        >
                          {option.name}
                        </Text>
                        {!available ? (
                          <Text style={[styles.optionPrice, { color: colors.icon }]}>
                            {unavailableReason}
                          </Text>
                        ) : (
                          <Text style={[styles.optionPrice, { color: colors.text }]}>
                            {option.amount === 0
                              ? "Gratis"
                              : formatPrice(option.amount, currencyCode)}
                            {option.delivery_detail ? ` · ${option.delivery_detail}` : ""}
                          </Text>
                        )}
                      </View>
                      {selected && <Icon name="check" size={20} color={colors.tint} />}
                    </TouchableOpacity>
                  );
                })}
                {options.some(
                  (option) => option.id === selectedShipping[sellerId] && isPickupOption(option),
                ) ? (
                  <View style={styles.place}>
                    <PickupPlace sellerId={sellerId} />
                  </View>
                ) : null}
              </View>
            ))
          )}
        </View>
      </ScrollView>

      <View
        style={[
          styles.buttonContainer,
          { backgroundColor: colors.background, borderTopColor: colors.border },
          { paddingBottom: insets.bottom + 12 },
        ]}
      >
        <View style={styles.buttonRow}>
          <Button title="Atrás" variant="secondary" onPress={onBack} style={styles.halfButton} />
          <Button
            title="Ir al pago"
            onPress={onNext}
            loading={loading}
            disabled={!shippingComplete}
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
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
    padding: 16,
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
  seller: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 10 },
  optionCard: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 16,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 12,
  },
  place: { marginBottom: 16 },
  optionInfo: {
    flex: 1,
  },
  optionTitle: {
    fontSize: 16,
    fontWeight: "600",
    marginBottom: 4,
  },
  optionPrice: {
    fontSize: 14,
  },
  failed: { gap: 4, alignItems: "stretch" },
  emptyText: {
    fontSize: 16,
    textAlign: "center",
    padding: 20,
  },
  buttonRow: {
    flexDirection: "row",
    gap: 12,
  },
  halfButton: {
    flex: 1,
  },
});
