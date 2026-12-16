import { HAVANA_MUNICIPALITIES } from "@agestyles/api-client/havana";
import { ComboBox, type MapPoint } from "@agestyles/ui-native";
import { DeliveryLocation } from "./delivery-location";
import { Colors } from "../../constants/theme";
import { useColorScheme } from "../../hooks/use-color-scheme";
import React, { useRef } from "react";

import { Platform, StyleSheet, Text, TextInput, View } from "react-native";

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
}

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
}: AddressFormProps) {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme ?? "light"];
  const lastNameRef = useRef<TextInput>(null);
  const addressRef = useRef<TextInput>(null);
  const field = [
    styles.input,
    { color: colors.text, borderColor: colors.border, backgroundColor: colors.surfaceMuted },
  ];

  const fields = (
    <>
      <View style={styles.row}>
        <TextInput
          style={[field, styles.halfInput]}
          placeholder="Nombre"
          accessibilityLabel="Nombre"
          placeholderTextColor={colors.icon}
          value={firstName}
          onChangeText={onFirstNameChange}
          returnKeyType="next"
          onSubmitEditing={() => lastNameRef.current?.focus()}
        />
        <TextInput
          ref={lastNameRef}
          style={[field, styles.halfInput]}
          placeholder="Apellido"
          accessibilityLabel="Apellido"
          placeholderTextColor={colors.icon}
          value={lastName}
          onChangeText={onLastNameChange}
          returnKeyType="next"
          onSubmitEditing={() => addressRef.current?.focus()}
        />
      </View>

      <TextInput
        ref={addressRef}
        style={field}
        placeholder="Calle, número y entrecalles"
        accessibilityLabel="Dirección"
        placeholderTextColor={colors.icon}
        value={address}
        onChangeText={(value) => {
          if (location && value !== address) onLocationChange?.(null);
          onAddressChange(value);
        }}
      />

      <Text style={[styles.label, { color: colors.icon }]}>Municipio de La Habana</Text>
      <ComboBox
        value={city}
        onChange={(value) => {
          if (location && value !== city) onLocationChange?.(null);
          onCityChange(value);
        }}
        options={HAVANA_MUNICIPALITIES}
        strict
        placeholder="Escribe y elige el municipio"
        accessibilityLabel="Municipio de La Habana"
        inputStyle={field}
        style={styles.comboSpace}
      />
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
    />
  ) : null;
  const phoneField = (
    <>
      <TextInput
        style={field}
        placeholder="Número de teléfono"
        accessibilityLabel="Número de teléfono"
        placeholderTextColor={colors.icon}
        value={phone}
        onChangeText={onPhoneChange}
        keyboardType="phone-pad"
        returnKeyType="done"
      />
    </>
  );

  // Wide browsers: the fields on the left and the map, always open, on the right, so the step
  // fits on the screen without scrolling.
  if (wide && onLocationChange) {
    return (
      <View style={styles.wideRow}>
        <View style={styles.wideFields}>
          {fields}
          {phoneField}
        </View>
        <View style={styles.wideMap}>{map}</View>
      </View>
    );
  }
  return (
    <>
      {fields}
      {map}
      {phoneField}
    </>
  );
}

const styles = StyleSheet.create({
  comboSpace: { marginBottom: 0 },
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
