import { findMunicipality, HAVANA_MUNICIPALITIES } from "@agestyles/api-client/havana";
import {
  Button,
  MapPicker,
  currentPosition,
  reverseGeocode,
  useToast,
  type MapPoint,
} from "@agestyles/ui-native";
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
  const municipality = findMunicipality(city) ?? "";
  const toast = useToast();
  const [mapOpen, setMapOpen] = useState(Boolean(location));
  // What the map filled in last, so a later point can replace it without touching what the
  // buyer typed by hand.
  const autoStreet = useRef("");
  const autoCity = useRef("");
  const [filledHint, setFilledHint] = useState(false);
  const lookup = useRef(0);

  /** A point was chosen (map, search or own location): fill the street and the municipality. */
  async function pointChosen(point: MapPoint) {
    onLocationChange?.(point);
    const ticket = ++lookup.current;
    const found = await reverseGeocode(point);
    if (!found || ticket !== lookup.current) return;
    if (found.street && (!address.trim() || address === autoStreet.current)) {
      autoStreet.current = found.street;
      onAddressChange(found.street);
      setFilledHint(true);
    }
    const match = findMunicipality(found.municipality);
    if (match && (!municipality || city === autoCity.current)) {
      autoCity.current = match;
      onCityChange(match);
      setFilledHint(true);
    }
  }

  async function locateMe() {
    const result = await currentPosition();
    if (result.ok) {
      setMapOpen(true);
      toast.show("Ubicación colocada en el mapa.", "success");
      await pointChosen({ lat: result.lat, lng: result.lng });
      return;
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
        onChangeText={onAddressChange}
      />
      {filledHint ? (
        <Text style={[styles.label, { color: colors.icon }]}>
          Dirección completada desde el mapa: revisa el número y añade las entrecalles.
        </Text>
      ) : null}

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
    </>
  );
  const map = (
    <>
      {onLocationChange ? (
        <View style={styles.mapBox}>
          <Text style={[styles.label, { color: colors.icon }]}>
            Ubicación en el mapa (opcional). Algunas tiendas calculan la entrega por distancia.
          </Text>
          <View style={styles.mapActions}>
            {wide ? null : (
              <Button
                title={mapOpen ? "Ocultar mapa" : "Marcar en el mapa"}
                variant="secondary"
                onPress={() => setMapOpen((value) => !value)}
              />
            )}
            <Button title="Usar mi ubicación" variant="secondary" onPress={() => void locateMe()} />
          </View>
          {mapOpen || wide ? (
            <MapPicker
              value={location ?? null}
              onChange={(point) => void pointChosen(point)}
              height={wide ? 280 : 320}
            />
          ) : null}
          {location ? (
            <Text style={[styles.label, { color: colors.icon }]}>
              Punto marcado. Puedes moverlo en el mapa.
            </Text>
          ) : null}
        </View>
      ) : null}
    </>
  );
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
  wideRow: { flexDirection: "row", gap: 20, alignItems: "flex-start" },
  wideFields: { flex: 1, minWidth: 0 },
  wideMap: { width: 340 },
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
