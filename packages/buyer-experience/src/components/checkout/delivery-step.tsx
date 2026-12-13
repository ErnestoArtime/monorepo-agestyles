import { AddressForm } from "./address-form";
import type { GeoPoint } from "@agestyles/api-client/delivery";
import { findMunicipality } from "@agestyles/api-client/havana";
import { AppSwitch } from "@agestyles/ui-native";
import { addressSummary, type SavedAddress } from "../../lib/addresses";
import { Button } from "../ui/button";
import { Colors } from "../../constants/theme";
import { useColorScheme } from "../../hooks/use-color-scheme";
import React, { useEffect, useRef, useState } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

interface Address {
  firstName: string;
  lastName: string;
  address: string;
  city: string;
  postalCode: string;
  countryCode: string;
  phone: string;
  location?: GeoPoint | null;
}

interface DeliveryStepProps {
  email: string;
  shippingAddress: Address;
  billingAddress: Address;
  useSameForBilling: boolean;
  loading: boolean;
  onEmailChange: (value: string) => void;
  onShippingAddressChange: (field: keyof Address, value: string) => void;
  onShippingLocationChange: (point: GeoPoint | null) => void;
  onBillingAddressChange: (field: keyof Address, value: string) => void;
  onUseSameForBillingChange: (value: boolean) => void;
  onNext: () => void;
  /** Signed-in customer's saved addresses (AG-46); empty for guests. */
  savedAddresses?: SavedAddress[];
  onUseSavedAddress?: (saved: SavedAddress) => void;
  /** Offer to keep a new address in the account (only when it is not saved yet). */
  canSaveAddress?: boolean;
  saveAddress?: boolean;
  onSaveAddressChange?: (value: boolean) => void;
}

export function DeliveryStep({
  email,
  shippingAddress,
  billingAddress,
  useSameForBilling,
  loading,
  onEmailChange,
  onShippingAddressChange,
  onShippingLocationChange,
  onBillingAddressChange,
  onUseSameForBillingChange,
  onNext,
  savedAddresses = [],
  onUseSavedAddress,
  canSaveAddress,
  saveAddress,
  onSaveAddressChange,
}: DeliveryStepProps) {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme ?? "light"];
  const scrollViewRef = useRef<ScrollView>(null);
  const insets = useSafeAreaInsets();
  const [isKeyboardVisible, setKeyboardVisible] = useState(false);

  // With saved addresses the customer just picks one; the form opens for a new one, or when the
  // chosen address still lacks a municipality (saved before La Habana's list).
  const [writingNew, setWritingNew] = useState(false);
  // Wide enough (a desktop browser) for fields and map side by side, without scrolling.
  const [width, setWidth] = useState(0);
  const wide = Platform.OS === "web" && width >= 740;
  const chosen = savedAddresses.find(
    (saved) =>
      saved.address_1 === shippingAddress.address &&
      (saved.first_name ?? "") === shippingAddress.firstName,
  );
  const showForm =
    writingNew || !chosen || !findMunicipality(chosen.city) || !shippingAddress.phone;

  useEffect(() => {
    const keyboardWillShowListener = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow",
      () => setKeyboardVisible(true),
    );
    const keyboardWillHideListener = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide",
      () => setKeyboardVisible(false),
    );

    return () => {
      keyboardWillShowListener.remove();
      keyboardWillHideListener.remove();
    };
  }, []);

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      keyboardVerticalOffset={Platform.OS === "ios" ? 90 : 0}
    >
      <ScrollView
        ref={scrollViewRef}
        style={styles.scrollView}
        contentContainerStyle={[
          styles.scrollContent,
          isKeyboardVisible && styles.scrollContentKeyboard,
        ]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={true}
        automaticallyAdjustKeyboardInsets={true}
      >
        <View
          style={[styles.section, wide && styles.sectionWide]}
          onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        >
          <Text style={[styles.sectionTitle, wide && styles.titleWide, { color: colors.text }]}>
            Información de contacto
          </Text>

          <TextInput
            style={[
              styles.input,
              {
                color: colors.text,
                borderColor: colors.border,
                backgroundColor: colors.cardBackground,
              },
            ]}
            placeholder="Correo electrónico"
            placeholderTextColor={colors.icon}
            value={email}
            onChangeText={onEmailChange}
            keyboardType="email-address"
            autoCapitalize="none"
            returnKeyType="next"
          />

          <Text
            style={[
              styles.sectionTitle,
              wide && styles.titleWide,
              { color: colors.text, marginTop: wide ? 8 : 20 },
            ]}
          >
            Dirección de envío
          </Text>

          {savedAddresses.length ? (
            <View style={styles.saved} accessibilityLabel="Tus direcciones guardadas">
              {savedAddresses.map((saved) => {
                const selected = !writingNew && chosen?.id === saved.id;
                return (
                  <Pressable
                    key={saved.id}
                    onPress={() => {
                      setWritingNew(false);
                      onUseSavedAddress?.(saved);
                    }}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    style={[
                      styles.savedItem,
                      {
                        borderColor: selected ? colors.tint : colors.border,
                        backgroundColor: selected ? colors.surfaceMuted : colors.cardBackground,
                      },
                    ]}
                  >
                    <Text style={[styles.savedName, { color: colors.text }]}>
                      {selected ? "● " : "○ "}
                      {saved.address_name || (saved.is_default_shipping ? "Principal" : "Guardada")}
                    </Text>
                    <Text style={{ color: colors.icon }} numberOfLines={2}>
                      {addressSummary(saved)}
                    </Text>
                  </Pressable>
                );
              })}
              <Pressable
                onPress={() => {
                  setWritingNew(true);
                  onShippingAddressChange("address", "");
                  onShippingAddressChange("city", "");
                }}
                accessibilityRole="radio"
                accessibilityState={{ checked: writingNew }}
                style={[
                  styles.savedItem,
                  { borderColor: writingNew ? colors.tint : colors.border, borderStyle: "dashed" },
                ]}
              >
                <Text style={[styles.savedName, { color: colors.text }]}>
                  {writingNew ? "● " : "+ "}Usar otra dirección
                </Text>
              </Pressable>
            </View>
          ) : null}

          {showForm ? (
            <AddressForm
              firstName={shippingAddress.firstName}
              lastName={shippingAddress.lastName}
              address={shippingAddress.address}
              city={shippingAddress.city}
              phone={shippingAddress.phone}
              location={shippingAddress.location}
              onLocationChange={onShippingLocationChange}
              onFirstNameChange={(value) => onShippingAddressChange("firstName", value)}
              onLastNameChange={(value) => onShippingAddressChange("lastName", value)}
              onAddressChange={(value) => onShippingAddressChange("address", value)}
              onCityChange={(value) => onShippingAddressChange("city", value)}
              onPhoneChange={(value) => onShippingAddressChange("phone", value)}
              wide={wide}
            />
          ) : null}

          {canSaveAddress ? (
            <View style={[styles.switchContainer, wide && styles.switchWide]}>
              <Text style={[styles.switchLabel, { color: colors.text }]}>
                Guardar esta dirección en mi cuenta
              </Text>
              <AppSwitch value={Boolean(saveAddress)} onValueChange={onSaveAddressChange} />
            </View>
          ) : null}

          <View style={[styles.switchContainer, wide && styles.switchWide]}>
            <Text style={[styles.switchLabel, { color: colors.text }]}>
              Usar misma dirección para facturación
            </Text>
            <AppSwitch value={useSameForBilling} onValueChange={onUseSameForBillingChange} />
          </View>

          {!useSameForBilling && (
            <>
              <Text style={[styles.sectionTitle, { color: colors.text, marginTop: 20 }]}>
                Dirección de facturación
              </Text>

              <AddressForm
                firstName={billingAddress.firstName}
                lastName={billingAddress.lastName}
                address={billingAddress.address}
                city={billingAddress.city}
                phone={billingAddress.phone}
                onFirstNameChange={(value) => onBillingAddressChange("firstName", value)}
                onLastNameChange={(value) => onBillingAddressChange("lastName", value)}
                onAddressChange={(value) => onBillingAddressChange("address", value)}
                onCityChange={(value) => onBillingAddressChange("city", value)}
                onPhoneChange={(value) => onBillingAddressChange("phone", value)}
              />
            </>
          )}
        </View>
      </ScrollView>

      {/* Fixed under the form: the action is always in reach, without scrolling (map included). */}
      <View
        style={[
          styles.buttonContainer,
          wide && styles.buttonWide,
          { backgroundColor: colors.background, borderTopColor: colors.border },
          !wide && { paddingBottom: insets.bottom + 12 },
        ]}
      >
        <Button title="Continuar" onPress={onNext} loading={loading} />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  saved: { gap: 8, marginBottom: 12 },
  savedItem: { borderWidth: 1.5, borderRadius: 10, padding: 12, gap: 2 },
  savedName: { fontSize: 15, fontWeight: "600" },
  savedHint: { fontSize: 13 },
  container: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingBottom: 20,
  },
  scrollContentKeyboard: {
    paddingBottom: Platform.OS === "ios" ? 300 : 320,
  },
  section: {
    padding: 20,
  },
  sectionWide: { paddingHorizontal: 24, paddingTop: 14, paddingBottom: 0 },
  titleWide: { fontSize: 17, marginBottom: 10 },
  switchWide: { marginVertical: 6 },
  buttonWide: { paddingVertical: 12, paddingHorizontal: 24 },
  buttonContainer: {
    paddingHorizontal: 20,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: "700",
    marginBottom: 20,
  },
  input: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    marginBottom: 12,
  },
  switchContainer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginVertical: 16,
  },
  switchLabel: {
    fontSize: 16,
    flex: 1,
  },
});
