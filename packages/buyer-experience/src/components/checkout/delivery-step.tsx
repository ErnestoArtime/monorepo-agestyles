import { AddressForm, DeliveryFieldError } from "./address-form";
import type { GeoPoint } from "@agestyles/api-client/delivery";
import { findMunicipality } from "@agestyles/api-client/havana";
import { AppSwitch, PillGroup, SkeletonBlock } from "@agestyles/ui-native";
import type { Receive } from "../../lib/pickup";
import { Icon } from "@agestyles/icons";
import type { deliveryErrors, DeliveryField } from "../../lib/delivery-validation";
import { addressSummary, type SavedAddress } from "../../lib/addresses";
import { Button } from "../ui/button";
import { Colors } from "../../constants/theme";
import { useColorScheme } from "../../hooks/use-color-scheme";
import React, { useCallback, useEffect, useRef, useState } from "react";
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
  validation: ReturnType<typeof deliveryErrors>;
  validationAttempt: number;
  shippingAddress: Address;
  loading: boolean;
  summary?: React.ReactNode;
  onEmailChange: (value: string) => void;
  onShippingAddressChange: (field: keyof Address, value: string) => void;
  onShippingLocationChange: (point: GeoPoint | null) => void;
  onNext: () => void;
  /** Signed-in customer's saved addresses (AG-46); empty for guests. */
  savedAddresses?: SavedAddress[];
  onUseSavedAddress?: (saved: SavedAddress) => void;
  /** Offer to keep a new address in the account (only when it is not saved yet). */
  canSaveAddress?: boolean;
  saveAddress?: boolean;
  onSaveAddressChange?: (value: boolean) => void;
  /** How each store of the cart gives its order, and the ways it offers. */
  stores: ReceivingStore[];
  /** Still asking which ways they offer: its place is kept, so the form does not jump. */
  askingWays?: boolean;
  onReceiveChange: (storeId: string, value: Receive) => void;
  /** For the store or whoever delivers (AG-255). */
  note: string;
  onNoteChange: (value: string) => void;
}

export type ReceivingStore = { id: string; name: string; choices: Receive[]; receive: Receive };
const WAY: Record<Receive, string> = { delivery: "A domicilio", pickup: "Lo recojo" };
export const MAX_NOTE = 300;

export function DeliveryStep({
  email,
  validation,
  validationAttempt,
  shippingAddress,
  loading,
  summary,
  onEmailChange,
  onShippingAddressChange,
  onShippingLocationChange,
  onNext,
  savedAddresses = [],
  onUseSavedAddress,
  canSaveAddress,
  saveAddress,
  onSaveAddressChange,
  stores,
  askingWays = false,
  onReceiveChange,
  note,
  onNoteChange,
}: DeliveryStepProps) {
  const pickup = stores.length > 0 && stores.every((store) => store.receive === "pickup");
  const only = stores.length === 1 ? stores[0] : null;
  // With several stores, only when there is something to choose or they do it differently.
  const eachStore =
    stores.length > 1 &&
    stores.some(({ choices }) => choices.join() !== "delivery") &&
    !stores.every(({ choices }) => choices.join() === "pickup");
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme ?? "light"];
  const scrollViewRef = useRef<ScrollView>(null);
  const scrollContentRef = useRef<View>(null);
  const inputs = useRef<Partial<Record<DeliveryField, TextInput | View | null>>>({});
  const first = useRef(validation.first);
  first.current = validation.first;
  const shown = validationAttempt > 0;
  const problems = [
    ...(validation.emailError ? [validation.emailError] : []),
    ...Object.values(validation.shippingErrors).map(
      (message) => `${pickup ? "Recogida" : "Entrega"}: ${message}`,
    ),
  ];
  useEffect(() => {
    if (!validationAttempt) return;
    const frame = requestAnimationFrame(() => {
      const name = first.current;
      if (!name) return;
      const field = inputs.current[name];
      field?.focus();
      if (Platform.OS === "web") {
        (field as unknown as HTMLElement | null)?.scrollIntoView?.({ block: "nearest" });
      } else {
        const content = scrollContentRef.current;
        if (!field || !content) return;
        field.measureLayout(
          content,
          (_x, y) => scrollViewRef.current?.scrollTo({ y: Math.max(0, y - 16), animated: false }),
          () => undefined,
        );
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [validationAttempt]);

  // Android draws the keyboard over the form: the field being written, and the addresses suggested
  // under it, go to the top of what is left of the screen (AG-179).
  const showFocused = useCallback(() => {
    if (Platform.OS !== "android") return;
    const field = TextInput.State.currentlyFocusedInput();
    const content = scrollContentRef.current;
    if (!field || !content) return;
    field.measureLayout(
      content,
      (_x, y) => scrollViewRef.current?.scrollTo({ y: Math.max(0, y - 24), animated: true }),
      () => undefined,
    );
  }, []);
  const onFieldFocus = useCallback(() => {
    // With the keyboard already up no event follows; when it is not, its own event does it.
    if (Keyboard.isVisible()) requestAnimationFrame(showFocused);
  }, [showFocused]);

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
    writingNew ||
    !chosen ||
    !findMunicipality(chosen.city) ||
    !shippingAddress.phone ||
    (shown && Object.keys(validation.shippingErrors).length > 0);

  useEffect(() => {
    const keyboardWillShowListener = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow",
      () => {
        setKeyboardVisible(true);
        // After the extra room below the form exists, or the last fields could not go up.
        setTimeout(showFocused, 60);
      },
    );
    const keyboardWillHideListener = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide",
      () => setKeyboardVisible(false),
    );

    return () => {
      keyboardWillShowListener.remove();
      keyboardWillHideListener.remove();
    };
  }, [showFocused]);

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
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
        <View ref={scrollContentRef} collapsable={false} style={styles.measuredContent}>
          {summary ? <View style={styles.summary}>{summary}</View> : null}
          <View
            style={[styles.section, wide && styles.sectionWide]}
            onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
          >
            {askingWays ? (
              <View accessibilityLabel="Consultando cómo entrega la tienda">
                <Text
                  style={[styles.sectionTitle, wide && styles.titleWide, { color: colors.text }]}
                >
                  ¿Cómo lo quieres recibir?
                </Text>
                <View style={styles.receive}>
                  <View style={styles.flex}>
                    <SkeletonBlock height={76} />
                  </View>
                  <View style={styles.flex}>
                    <SkeletonBlock height={76} />
                  </View>
                </View>
              </View>
            ) : only && only.choices.length > 1 ? (
              <>
                <Text
                  style={[styles.sectionTitle, wide && styles.titleWide, { color: colors.text }]}
                >
                  ¿Cómo lo quieres recibir?
                </Text>
                <View accessibilityRole="radiogroup" style={styles.receive}>
                  {(["delivery", "pickup"] as const).map((way) => {
                    const selected = way === only.receive;
                    return (
                      <Pressable
                        key={way}
                        onPress={() => onReceiveChange(only.id, way)}
                        accessibilityRole="radio"
                        aria-checked={selected}
                        accessibilityState={{ checked: selected }}
                        style={[
                          styles.way,
                          {
                            borderColor: selected ? colors.tint : colors.border,
                            backgroundColor: selected ? colors.surfaceMuted : colors.cardBackground,
                          },
                        ]}
                      >
                        <Icon
                          name={way === "pickup" ? "store" : "truck"}
                          size={22}
                          color={selected ? colors.tint : colors.icon}
                        />
                        <Text style={[styles.savedName, { color: colors.text }]}>{WAY[way]}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </>
            ) : eachStore ? (
              <>
                <Text
                  style={[styles.sectionTitle, wide && styles.titleWide, { color: colors.text }]}
                >
                  ¿Cómo recibes cada pedido?
                </Text>
                <View style={styles.eachStore}>
                  {stores.map((store) => (
                    <View key={store.id} style={styles.storeWay}>
                      <Text style={[styles.savedName, { color: colors.text }]}>{store.name}</Text>
                      {store.choices.length > 1 ? (
                        <PillGroup
                          accessibilityLabel={`Cómo recibes el pedido de ${store.name}`}
                          options={store.choices.map((way) => ({ value: way, label: WAY[way] }))}
                          value={store.receive}
                          onChange={(way) => onReceiveChange(store.id, way)}
                        />
                      ) : (
                        <Text style={{ color: colors.icon }}>
                          {store.receive === "pickup"
                            ? "Solo recogida en la tienda"
                            : "Solo a domicilio"}
                        </Text>
                      )}
                    </View>
                  ))}
                </View>
              </>
            ) : pickup ? (
              <Text style={[styles.pickupOnly, { color: colors.text }]}>
                Se recoge en la tienda: no necesitas escribir una dirección.
              </Text>
            ) : null}
            <Text style={[styles.sectionTitle, wide && styles.titleWide, { color: colors.text }]}>
              Información de contacto
            </Text>

            <Text style={[styles.fieldLabel, { color: colors.icon }]}>Correo electrónico</Text>
            <TextInput
              ref={(node) => {
                inputs.current.email = node;
              }}
              accessibilityLabel="Correo electrónico"
              autoComplete="email"
              {...(shown && validation.emailError
                ? { "aria-invalid": true, "aria-describedby": "checkout-email-error" }
                : {})}
              style={[
                styles.input,
                {
                  color: colors.text,
                  borderColor: shown && validation.emailError ? colors.error : colors.border,
                  backgroundColor: colors.surfaceMuted,
                },
              ]}
              placeholder="nombre@ejemplo.com"
              placeholderTextColor={colors.icon}
              value={email}
              onChangeText={onEmailChange}
              onFocus={onFieldFocus}
              keyboardType="email-address"
              autoCapitalize="none"
              returnKeyType="next"
              onSubmitEditing={() => {
                const name = inputs.current["shipping-firstName"];
                if (name) name.focus();
                else onNext();
              }}
            />
            {shown && validation.emailError ? (
              <DeliveryFieldError
                id="checkout-email-error"
                message={validation.emailError}
                color={colors.error}
              />
            ) : null}

            <Text
              style={[
                styles.sectionTitle,
                wide && styles.titleWide,
                { color: colors.text, marginTop: wide ? 8 : 20 },
              ]}
            >
              {pickup ? "Quién lo recoge" : "Dirección de envío"}
            </Text>

            {savedAddresses.length && !pickup ? (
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
                      aria-checked={selected}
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
                        {saved.address_name ||
                          (saved.is_default_shipping ? "Principal" : "Guardada")}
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
                  aria-checked={writingNew}
                  accessibilityState={{ checked: writingNew }}
                  style={[
                    styles.savedItem,
                    {
                      borderColor: writingNew ? colors.tint : colors.border,
                      borderStyle: "dashed",
                    },
                  ]}
                >
                  <Text style={[styles.savedName, { color: colors.text }]}>
                    {writingNew ? "● " : "+ "}Usar otra dirección
                  </Text>
                </Pressable>
              </View>
            ) : null}

            {showForm || pickup ? (
              <AddressForm
                personOnly={pickup}
                validationGroup="shipping"
                onFieldFocus={onFieldFocus}
                errors={shown ? validation.shippingErrors : undefined}
                onInputRef={(field, node) => {
                  inputs.current[`shipping-${field}`] = node;
                }}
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
                onSubmit={onNext}
                wide={wide}
              />
            ) : null}

            {canSaveAddress ? (
              <View style={[styles.switchContainer, wide && styles.switchWide]}>
                <Text style={[styles.switchLabel, { color: colors.text }]}>
                  Guardar esta dirección en mi cuenta
                </Text>
                <AppSwitch
                  value={Boolean(saveAddress)}
                  onValueChange={onSaveAddressChange}
                  accessibilityLabel="Guardar esta dirección en mi cuenta"
                />
              </View>
            ) : null}

            <Text style={[styles.noteLabel, { color: colors.text }]}>
              {pickup ? "Nota para la tienda (opcional)" : "Nota para la entrega (opcional)"}
            </Text>
            <TextInput
              accessibilityLabel={pickup ? "Nota para la tienda" : "Nota para la entrega"}
              style={[
                styles.input,
                styles.note,
                {
                  color: colors.text,
                  borderColor: colors.border,
                  backgroundColor: colors.surfaceMuted,
                },
              ]}
              placeholder={
                pickup ? "Pasaré después de las 5" : "Tocar en el 2.º piso, llamar después de las 5"
              }
              placeholderTextColor={colors.icon}
              value={note}
              onChangeText={onNoteChange}
              onFocus={onFieldFocus}
              maxLength={MAX_NOTE}
              multiline
            />
          </View>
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
        {shown && problems.length > 0 ? (
          <Text
            style={[styles.validationSummary, { color: colors.error }]}
            accessibilityLiveRegion="polite"
          >
            {problems.length > 1 ? `Revisa ${problems.length} campos. ` : ""}
            {problems[0]}
          </Text>
        ) : null}
        <Button title="Continuar" onPress={onNext} loading={loading} />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  fieldLabel: { fontSize: 13, marginBottom: 6 },
  receive: { flexDirection: "row", gap: 10, marginBottom: 24 },
  way: { flex: 1, minHeight: 76, borderWidth: 1.5, borderRadius: 14, padding: 12, gap: 6 },
  eachStore: { gap: 14, marginBottom: 24 },
  storeWay: { gap: 6 },
  noteLabel: { fontSize: 15, fontWeight: "600", marginTop: 12, marginBottom: 8 },
  note: { minHeight: 76, textAlignVertical: "top" },
  pickupOnly: { fontSize: 15, lineHeight: 21, marginBottom: 20 },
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
    // On Android the whole app already ends above the keyboard (AG-197).
    paddingBottom: Platform.OS === "ios" ? 300 : 20,
  },
  summary: { paddingHorizontal: 16, paddingTop: 16 },
  section: {
    padding: 16,
  },
  sectionWide: { paddingHorizontal: 24, paddingTop: 14, paddingBottom: 0 },
  titleWide: { fontSize: 17, marginBottom: 10 },
  switchWide: { marginVertical: 6 },
  buttonWide: { paddingVertical: 12, paddingHorizontal: 24 },
  measuredContent: { flexGrow: 1 },
  validationSummary: { marginBottom: 10 },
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
    borderRadius: 12,
    padding: 12,
    minHeight: 48,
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
