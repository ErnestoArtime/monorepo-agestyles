import { findMunicipality, HAVANA_MUNICIPALITIES } from "@agestyles/api-client/havana";
import { Button, MapPicker, useToast, currentPosition, type MapPoint } from "@agestyles/ui-native";
import { Colors } from "../../constants/theme";
import { useColorScheme } from "../../hooks/use-color-scheme";
import { Picker } from "@react-native-picker/picker";
import React, { useRef, useState } from "react";
import { Linking } from "react-native";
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
}: AddressFormProps) {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme ?? "light"];
  const lastNameRef = useRef<TextInput>(null);
  const addressRef = useRef<TextInput>(null);
  const municipality = findMunicipality(city) ?? "";
  const toast = useToast();
  const [mapOpen, setMapOpen] = useState(Boolean(location));

  async function locateMe() {
    const result = await currentPosition();
    if (result.ok) {
      onLocationChange?.({ lat: result.lat, lng: result.lng });
      setMapOpen(true);
      return toast.show("Ubicación colocada en el mapa.", "success");
    }
    toast.show(
      result.reason === "unavailable"
        ? "No se pudo obtener tu ubicación. Márcala en el mapa."
        : result.reason === "blocked"
          ? "El permiso de ubicación está bloqueado. Actívalo en los ajustes."
          : "Necesitamos el permiso de ubicación para usar tu posición.",
      "error",
      result.reason === "blocked"
        ? { label: "Ajustes", onPress: () => void Linking.openSettings().catch(() => undefined) }
        : { label: "Reintentar", onPress: () => void locateMe() },
    );
  }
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

      {onLocationChange ? (
        <View style={styles.mapBox}>
          <Text style={[styles.label, { color: colors.icon }]}>
            Ubicación en el mapa (opcional). Algunas tiendas calculan la entrega por distancia.
          </Text>
          <View style={styles.mapActions}>
            <Button
              title={mapOpen ? "Ocultar mapa" : "Marcar en el mapa"}
              variant="secondary"
              onPress={() => setMapOpen((value) => !value)}
            />
            <Button title="Usar mi ubicación" variant="secondary" onPress={() => void locateMe()} />
          </View>
          {mapOpen ? (
            <MapPicker value={location ?? null} onChange={(point) => onLocationChange(point)} />
          ) : null}
          {location ? (
            <Text style={[styles.label, { color: colors.icon }]}>
              Punto marcado. Puedes moverlo en el mapa.
            </Text>
          ) : null}
        </View>
      ) : null}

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
  mapBox: { gap: 8, marginBottom: 12 },
  mapActions: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  pickerBox: { borderWidth: 1, borderRadius: 8, marginBottom: 12, overflow: "hidden" },
  picker: {
    width: "100%",
    height: Platform.OS === "web" ? 46 : 54,
    borderWidth: 0,
    paddingHorizontal: 8,
    fontSize: 16,
  },
});
