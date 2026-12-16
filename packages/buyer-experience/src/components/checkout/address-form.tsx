import { findMunicipality, HAVANA_MUNICIPALITIES } from "@agestyles/api-client/havana";
import {
  Button,
  ComboBox,
  MapPicker,
  currentPosition,
  reverseGeocode,
  useToast,
  type MapPoint,
} from "@agestyles/ui-native";
import type { AddressErrors, AddressField } from "../../lib/delivery-validation";
import { Colors } from "../../constants/theme";
import { useColorScheme } from "../../hooks/use-color-scheme";
import React, { useRef, useState } from "react";

import { Linking, Platform, StyleSheet, Text, TextInput, View } from "react-native";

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
  validationGroup?: "shipping" | "billing";
  errors?: AddressErrors;
  onInputRef?: (field: AddressField, node: TextInput | null) => void;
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
  validationGroup,
  errors,
  onInputRef,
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
  const field = [
    styles.input,
    { color: colors.text, borderColor: colors.border, backgroundColor: colors.surfaceMuted },
  ];

  const issueId = (name: AddressField) => `checkout-${validationGroup}-${name}-error`;
  const feedback = (name: AddressField) =>
    errors?.[name] ? (
      <DeliveryFieldError id={issueId(name)} message={errors[name]} color={colors.error} />
    ) : null;
  const inputFeedback = (name: AddressField) =>
    errors?.[name] ? { "aria-invalid": true, "aria-describedby": issueId(name) } : {};
  const border = (name: AddressField) => errors?.[name] && { borderColor: colors.error };

  const fields = (
    <>
      <View style={styles.row}>
        <View style={styles.halfInput}>
          <TextInput
            ref={(node) => onInputRef?.("firstName", node)}
            {...inputFeedback("firstName")}
            style={[field, border("firstName")]}
            placeholder="Nombre"
            accessibilityLabel="Nombre"
            placeholderTextColor={colors.icon}
            value={firstName}
            onChangeText={onFirstNameChange}
            returnKeyType="next"
            onSubmitEditing={() => lastNameRef.current?.focus()}
          />
          {feedback("firstName")}
        </View>
        <View style={styles.halfInput}>
          <TextInput
            ref={(node) => {
              lastNameRef.current = node;
              onInputRef?.("lastName", node);
            }}
            {...inputFeedback("lastName")}
            style={[field, border("lastName")]}
            placeholder="Apellido"
            accessibilityLabel="Apellido"
            placeholderTextColor={colors.icon}
            value={lastName}
            onChangeText={onLastNameChange}
            returnKeyType="next"
            onSubmitEditing={() => addressRef.current?.focus()}
          />
          {feedback("lastName")}
        </View>
      </View>

      <TextInput
        ref={(node) => {
          addressRef.current = node;
          onInputRef?.("address", node);
        }}
        {...inputFeedback("address")}
        style={[field, border("address")]}
        placeholder="Calle, número y entrecalles"
        accessibilityLabel="Dirección"
        placeholderTextColor={colors.icon}
        value={address}
        onChangeText={onAddressChange}
      />
      {feedback("address")}
      {filledHint ? (
        <Text style={[styles.label, { color: colors.icon }]}>
          Dirección completada desde el mapa: revisa el número y añade las entrecalles.
        </Text>
      ) : null}

      <Text style={[styles.label, { color: colors.icon }]}>Municipio de La Habana</Text>
      <ComboBox
        value={city}
        onChange={onCityChange}
        options={HAVANA_MUNICIPALITIES}
        strict
        placeholder="Escribe y elige el municipio"
        accessibilityLabel="Municipio de La Habana"
        inputStyle={[field, border("city")]}
        inputRef={(node) => onInputRef?.("city", node)}
        errorId={errors?.city ? issueId("city") : undefined}
        style={styles.comboSpace}
      />
      {feedback("city")}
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
        ref={(node) => onInputRef?.("phone", node)}
        {...inputFeedback("phone")}
        style={[field, border("phone")]}
        placeholder="Número de teléfono"
        accessibilityLabel="Número de teléfono"
        placeholderTextColor={colors.icon}
        value={phone}
        onChangeText={onPhoneChange}
        keyboardType="phone-pad"
        returnKeyType="done"
      />
      {feedback("phone")}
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
