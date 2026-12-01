import { findMunicipality, HAVANA_MUNICIPALITIES } from "@agestyles/api-client/havana";
import { Colors } from "../../constants/theme";
import { useColorScheme } from "../../hooks/use-color-scheme";
import { Picker } from "@react-native-picker/picker";
import React, { useRef } from "react";
import { Platform, StyleSheet, Text, TextInput, View } from "react-native";

interface AddressFormProps {
  firstName: string;
  lastName: string;
  address: string;
  /** Municipality of La Habana, kept in the address `city`. */
  city: string;
  phone: string;
  onFirstNameChange: (value: string) => void;
  onLastNameChange: (value: string) => void;
  onAddressChange: (value: string) => void;
  onCityChange: (value: string) => void;
  onPhoneChange: (value: string) => void;
}

/** Delivery address inside La Habana: who receives it, street, municipality and phone. */
export function AddressForm({
  firstName,
  lastName,
  address,
  city,
  phone,
  onFirstNameChange,
  onLastNameChange,
  onAddressChange,
  onCityChange,
  onPhoneChange,
}: AddressFormProps) {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme ?? "light"];
  const lastNameRef = useRef<TextInput>(null);
  const addressRef = useRef<TextInput>(null);
  const municipality = findMunicipality(city) ?? "";
  const field = [styles.input, { color: colors.text, borderColor: colors.icon + "30" }];

  return (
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
        onChangeText={onAddressChange}
      />

      <Text style={[styles.label, { color: colors.icon }]}>Municipio de La Habana</Text>
      <View style={[styles.pickerBox, { borderColor: colors.icon + "30" }]}>
        <Picker
          accessibilityLabel="Municipio de La Habana"
          selectedValue={municipality}
          onValueChange={(value) => onCityChange(String(value))}
          dropdownIconColor={colors.icon}
          style={[
            styles.picker,
            { color: colors.text },
            Platform.OS === "web" && { backgroundColor: colors.background },
          ]}
        >
          <Picker.Item label="Elige el municipio" value="" />
          {HAVANA_MUNICIPALITIES.map((name) => (
            <Picker.Item key={name} label={name} value={name} />
          ))}
        </Picker>
      </View>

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
}

const styles = StyleSheet.create({
  input: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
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
  pickerBox: { borderWidth: 1, borderRadius: 8, marginBottom: 12, overflow: "hidden" },
  picker: {
    width: "100%",
    height: Platform.OS === "web" ? 46 : 54,
    borderWidth: 0,
    paddingHorizontal: 8,
    fontSize: 16,
  },
});
