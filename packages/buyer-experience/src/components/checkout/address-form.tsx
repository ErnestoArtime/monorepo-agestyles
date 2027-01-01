import { MunicipalityPicker } from "./municipality-picker";
import {
  findMunicipality,
  HAVANA_MUNICIPALITIES,
  HAVANA_PROVINCE,
} from "@agestyles/api-client/havana";
import { ComboBox, type MapPoint } from "@agestyles/ui-native";
import { DeliveryLocation, type AddressSuggestions } from "./delivery-location";
import { placeAddress } from "@agestyles/api-client/places";
import type { AddressErrors, AddressField } from "../../lib/delivery-validation";
import { Colors } from "../../constants/theme";
import { useColorScheme } from "../../hooks/use-color-scheme";
import React, { useRef, useState } from "react";

import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from "react-native";

interface AddressFormProps {
  firstName: string;
  lastName: string;
  address: string;
  /** Municipality of La Habana, kept in the address `city`. */
  city: string;
  phone: string;
  /** Point marked on the map (optional); stores that price delivery by distance need it. */
  location?: MapPoint | null;
  onLocationChange?: (point: MapPoint | null) => void;
  onFirstNameChange: (value: string) => void;
  onLastNameChange: (value: string) => void;
  onAddressChange: (value: string) => void;
  onCityChange: (value: string) => void;
  onPhoneChange: (value: string) => void;
  /** Wide screen: fields and map side by side. */
  wide?: boolean;
  validationGroup?: "shipping";
  errors?: AddressErrors;
  onInputRef?: (field: AddressField, node: TextInput | View | null) => void;
  /** Only who receives it: the order is picked up. */
  personOnly?: boolean;
  /** The form scrolls to the field being written. */
  onFieldFocus?: () => void;
  /** Enter in the last field. */
  onSubmit?: () => void;
}

const NOT_A_MUNICIPALITY = "Elige un municipio de la lista.";

/** Delivery address inside La Habana: who receives it, street, municipality and phone. */
export function AddressForm({
  firstName,
  lastName,
  address,
  city,
  phone,
  location,
  onLocationChange,
  onFirstNameChange,
  onLastNameChange,
  onAddressChange,
  onCityChange,
  onPhoneChange,
  wide = false,
  validationGroup,
  errors,
  onInputRef,
  personOnly = false,
  onFieldFocus,
  onSubmit,
}: AddressFormProps) {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme ?? "light"];
  const lastNameRef = useRef<TextInput>(null);
  const addressRef = useRef<TextInput>(null);
  const cityRef = useRef<TextInput | View | null>(null);
  const phoneRef = useRef<TextInput>(null);
  const [showPlaces, setShowPlaces] = useState(false);
  const [streetBottom, setStreetBottom] = useState(48);
  const [found, setFound] = useState<AddressSuggestions | null>(null);
  const field = [
    styles.input,
    { color: colors.text, borderColor: colors.border, backgroundColor: colors.surfaceMuted },
  ];

  const chooseCity = (value: string) => {
    if (location && value !== city) onLocationChange?.(null);
    onCityChange(value);
  };
  const issueId = (name: AddressField) => `checkout-${validationGroup}-${name}-error`;
  const feedback = (name: AddressField) =>
    errors?.[name] ? (
      <DeliveryFieldError id={issueId(name)} message={errors[name]} color={colors.error} />
    ) : null;
  const inputFeedback = (name: AddressField) =>
    errors?.[name] ? { "aria-invalid": true, "aria-describedby": issueId(name) } : {};
  const label = (text: string) => (
    <Text style={[styles.label, { color: colors.icon }]}>{text}</Text>
  );
  const border = (name: AddressField) => errors?.[name] && { borderColor: colors.error };

  // Chrome uses semantic tokens rather than guessing from nearby address fields.
  const group = validationGroup ?? "shipping";
  const autofill = (
    field: "given-name" | "family-name" | "street-address" | "address-level2" | "tel",
  ) => ({
    autoComplete: (Platform.OS === "web"
      ? `section-checkout-${group} ${group} ${field}`
      : field) as TextInputProps["autoComplete"],
  });

  const suggestions = !found ? null : found.places.length ? (
    <ScrollView
      keyboardShouldPersistTaps="always"
      nestedScrollEnabled
      accessibilityLabel="Direcciones encontradas"
      style={{ maxHeight: 142 }}
    >
      {found.places.map((place, index) => {
        const { line, area } = placeAddress(place);
        return (
          <Pressable
            key={`${place.lat}:${place.lng}:${index}`}
            onPress={() => {
              setShowPlaces(false);
              addressRef.current?.blur();
              found.choose(place);
            }}
            accessibilityRole="button"
            accessibilityLabel={`Usar ${line || area}, ${area}`}
            style={({ pressed }) => [
              styles.suggestion,
              index > 0 && {
                borderTopWidth: StyleSheet.hairlineWidth,
                borderTopColor: colors.border,
              },
              pressed && { backgroundColor: colors.surfaceMuted },
            ]}
          >
            <Text style={{ color: colors.text, fontSize: 15 }}>{line || area}</Text>
            <Text style={{ color: colors.icon, fontSize: 13 }}>{area}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  ) : found.status ? (
    <Text
      accessibilityLiveRegion="polite"
      style={[styles.suggestionStatus, { color: colors.icon }]}
    >
      {found.status}
    </Text>
  ) : null;

  const street = (
    <>
      {label("Dirección")}
      <TextInput
        ref={(node) => {
          addressRef.current = node;
          onInputRef?.("address", node);
        }}
        onLayout={({ nativeEvent }) =>
          setStreetBottom(nativeEvent.layout.y + nativeEvent.layout.height)
        }
        {...inputFeedback("address")}
        style={[field, border("address")]}
        {...autofill("street-address")}
        placeholder="Calle, número y entrecalles"
        accessibilityLabel="Dirección"
        placeholderTextColor={colors.icon}
        value={address}
        onFocus={() => {
          setShowPlaces(true);
          onFieldFocus?.();
        }}
        onBlur={() => setShowPlaces(false)}
        returnKeyType="next"
        onSubmitEditing={() => {
          setShowPlaces(false);
          // Android's municipality is a button that opens its own list.
          if (Platform.OS === "android") phoneRef.current?.focus();
          else cityRef.current?.focus();
        }}
        onChangeText={(value) => {
          setShowPlaces(true);
          if (location && value !== address) onLocationChange?.(null);
          onAddressChange(value);
        }}
      />
      {feedback("address")}
      {showPlaces && suggestions ? (
        <View
          {...(Platform.OS === "web"
            ? { onMouseDown: (event: React.MouseEvent) => event.preventDefault() }
            : {})}
          style={[
            styles.suggestions,
            {
              top: streetBottom + 4,
              borderColor: colors.border,
              backgroundColor: colors.cardBackground,
            },
          ]}
        >
          {suggestions}
        </View>
      ) : null}

      {label("Municipio de La Habana")}
      {Platform.OS === "android" ? (
        <MunicipalityPicker
          value={city}
          onChange={chooseCity}
          invalid={!!errors?.city || (!!city && !findMunicipality(city))}
          triggerRef={(node) => onInputRef?.("city", node)}
        />
      ) : (
        <ComboBox
          value={city}
          onChange={chooseCity}
          options={HAVANA_MUNICIPALITIES}
          maxSuggestions={HAVANA_MUNICIPALITIES.length}
          scrollable
          {...(Platform.OS === "web" ? autofill("address-level2") : {})}
          strict
          ambiguous={HAVANA_PROVINCE}
          unknownHint={NOT_A_MUNICIPALITY}
          onSubmitEditing={() => phoneRef.current?.focus()}
          placeholder="Escribe y elige el municipio"
          accessibilityLabel="Municipio de La Habana"
          inputStyle={[field, border("city")]}
          inputRef={(node) => {
            cityRef.current = node;
            onInputRef?.("city", node);
          }}
          errorId={errors?.city ? issueId("city") : undefined}
          style={styles.comboSpace}
        />
      )}
      {feedback("city") ??
        (Platform.OS === "android" && city && !findMunicipality(city) ? (
          <DeliveryFieldError
            id={issueId("city")}
            message={NOT_A_MUNICIPALITY}
            color={colors.error}
          />
        ) : null)}
    </>
  );
  const fields = (
    <>
      <View style={styles.row}>
        <View style={styles.halfInput}>
          {label("Nombre")}
          <TextInput
            ref={(node) => onInputRef?.("firstName", node)}
            {...inputFeedback("firstName")}
            style={[field, border("firstName")]}
            {...autofill("given-name")}
            accessibilityLabel="Nombre"
            placeholderTextColor={colors.icon}
            value={firstName}
            onFocus={onFieldFocus}
            onChangeText={onFirstNameChange}
            returnKeyType="next"
            onSubmitEditing={() => lastNameRef.current?.focus()}
          />
          {feedback("firstName")}
        </View>
        <View style={styles.halfInput}>
          {label("Apellidos")}
          <TextInput
            ref={(node) => {
              lastNameRef.current = node;
              onInputRef?.("lastName", node);
            }}
            {...inputFeedback("lastName")}
            style={[field, border("lastName")]}
            {...autofill("family-name")}
            accessibilityLabel="Apellidos"
            placeholderTextColor={colors.icon}
            value={lastName}
            onFocus={onFieldFocus}
            onChangeText={onLastNameChange}
            returnKeyType="next"
            onSubmitEditing={() => (personOnly ? phoneRef : addressRef).current?.focus()}
          />
          {feedback("lastName")}
        </View>
      </View>
    </>
  );
  const map = onLocationChange ? (
    <DeliveryLocation
      address={address}
      city={city}
      location={location}
      wide={wide}
      onLocationChange={onLocationChange}
      onAddressChange={onAddressChange}
      onCityChange={onCityChange}
      onSuggestions={setFound}
    />
  ) : null;
  const phoneField = (
    <>
      {label("Teléfono")}
      <TextInput
        ref={(node) => {
          phoneRef.current = node;
          onInputRef?.("phone", node);
        }}
        {...inputFeedback("phone")}
        style={[field, border("phone")]}
        {...autofill("tel")}
        placeholder="5 123 4567"
        accessibilityLabel="Teléfono"
        placeholderTextColor={colors.icon}
        value={phone}
        onFocus={onFieldFocus}
        onChangeText={onPhoneChange}
        keyboardType="phone-pad"
        returnKeyType="done"
        onSubmitEditing={onSubmit}
      />
      {feedback("phone")}
    </>
  );

  // Keep the floating rows within their native touch parent, above the municipality and phone.
  const form = (
    <>
      {fields}
      <View style={showPlaces && suggestions ? { zIndex: 50 } : undefined}>
        {personOnly ? null : street}
        {phoneField}
      </View>
    </>
  );

  // Wide browsers: the fields on the left and the map, always open, on the right, so the step
  // fits on the screen without scrolling.
  if (wide && onLocationChange && !personOnly) {
    return (
      <View style={styles.wideRow}>
        <View style={styles.wideFields}>{form}</View>
        <View style={styles.wideMap}>{map}</View>
      </View>
    );
  }
  return (
    <>
      {form}
      {personOnly ? null : map}
    </>
  );
}

export function DeliveryFieldError({
  id,
  message,
  color,
}: {
  id: string;
  message: string;
  color: string;
}) {
  return (
    <Text nativeID={id} style={[styles.error, { color }]}>
      {message}
    </Text>
  );
}

const styles = StyleSheet.create({
  error: { fontSize: 13, fontWeight: "600", marginTop: -7, marginBottom: 9 },
  comboSpace: { marginBottom: 0 },
  suggestions: {
    borderWidth: 1,
    borderRadius: 12,
    overflow: "hidden",
    position: "absolute",
    left: 0,
    right: 0,
    zIndex: 50,
    elevation: 8,
    boxShadow: "0 5px 14px rgba(0,0,0,0.16)",
  },
  suggestion: {
    minHeight: 52,
    paddingHorizontal: 12,
    paddingVertical: 7,
    justifyContent: "center",
  },
  suggestionStatus: { fontSize: 13, padding: 12 },
  wideRow: { flexDirection: "row", gap: 20, alignItems: "flex-start" },
  wideFields: { flex: 1, minWidth: 0 },
  wideMap: { width: 340 },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    minHeight: 48,
    fontSize: 16,
    marginBottom: 12,
  },
  row: {
    flexDirection: "row",
    gap: 12,
  },
  halfInput: {
    flex: 1,
    minWidth: 0,
  },
  label: { fontSize: 13, marginBottom: 6 },
  mapBox: { gap: 8, marginBottom: 12 },
  mapActions: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  pickerBox: { borderWidth: 1, borderRadius: 12, marginBottom: 12, overflow: "hidden" },
  picker: {
    width: "100%",
    height: Platform.OS === "web" ? 46 : 54,
    borderWidth: 0,
    paddingHorizontal: 8,
    fontSize: 16,
  },
});
