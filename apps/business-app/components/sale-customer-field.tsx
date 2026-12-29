import { Button, SearchField } from "@agestyles/ui-native";
import { useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { findCustomers, saleCustomerName, type SaleCustomer } from "../lib/customers";
import type { QueuedSale } from "../lib/sales-queue";
import { Row } from "./operation-list";

export type ChosenCustomer = NonNullable<QueuedSale["customer"]> | null;

/** Who buys in a manual sale (AG-252): one of the store's customers or a new one. */
export function SaleCustomerField({
  customers,
  value,
  onChange,
}: {
  customers: SaleCustomer[];
  value: ChosenCustomer;
  onChange: (value: ChosenCustomer) => void;
}) {
  const theme = useBusinessTheme();
  const [text, setText] = useState("");
  const remove = (
    <Button
      variant="secondary"
      icon="close"
      title="Quitar cliente"
      onPress={() => onChange(null)}
    />
  );

  if (value && "key" in value) {
    const known = customers.find(({ key }) => key === value.key);
    return (
      <>
        <Row
          icon="user"
          title={saleCustomerName(
            known ?? { name: null, phone: /^\d/.test(value.key) ? `+${value.key}` : null },
          )}
          detail="La venta saldrá en su ficha."
        />
        <View style={styles.block}>{remove}</View>
      </>
    );
  }
  if (value)
    return (
      <View style={styles.block}>
        <TextInput
          value={value.name}
          onChangeText={(name) => onChange({ ...value, name })}
          accessibilityLabel="Nombre del cliente"
          placeholder="Nombre"
          placeholderTextColor={theme.placeholderText}
          autoCapitalize="words"
          maxLength={80}
          style={theme.field}
        />
        <TextInput
          value={value.phone}
          onChangeText={(phone) => onChange({ ...value, phone })}
          accessibilityLabel="Teléfono del cliente"
          placeholder="Teléfono: 5123 4567"
          placeholderTextColor={theme.placeholderText}
          keyboardType="phone-pad"
          maxLength={24}
          style={theme.field}
        />
        <Text style={[styles.hint, { color: theme.muted }]}>
          Se añadirá a Clientes al registrar la venta. Si ya lo tienes con ese teléfono, irá a su
          ficha.
        </Text>
        {remove}
      </View>
    );

  const found = findCustomers(customers, text);
  const typedPhone = /^[+\d\s().-]+$/.test(text.trim());
  return (
    <>
      <View style={styles.block}>
        {customers.length ? (
          <SearchField
            value={text}
            onChangeText={setText}
            placeholder="Busca por nombre o teléfono"
            accessibilityLabel="Buscar cliente"
          />
        ) : null}
        {text.trim() && !found.length ? (
          <Text style={[styles.hint, { color: theme.muted }]}>Ningún cliente coincide.</Text>
        ) : null}
      </View>
      {found.map((customer) => (
        <Row
          key={customer.key}
          title={customer.name ?? "Comprador sin nombre"}
          detail={customer.phone ?? undefined}
          action={() => {
            setText("");
            onChange({ key: customer.key });
          }}
        />
      ))}
      <View style={styles.block}>
        <Button
          variant="secondary"
          icon="plus"
          title="Cliente nuevo"
          onPress={() => {
            setText("");
            onChange({
              name: typedPhone ? "" : text.trim(),
              phone: typedPhone ? text.trim() : "",
            });
          }}
        />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  block: { padding: 14, gap: 10, alignItems: "stretch" },
  hint: { fontSize: 13, lineHeight: 18 },
});
