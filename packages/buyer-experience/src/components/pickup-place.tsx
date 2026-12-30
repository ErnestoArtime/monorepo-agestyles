import {
  addressLine,
  getPublicStoreInfo,
  hoursSummary,
  mapsHref,
  storeOpenStatus,
  whatsappHref,
  type StoreInfo,
} from "@agestyles/api-client/store-info";
import { Icon } from "@agestyles/icons";
import { useUiTheme } from "@agestyles/ui-native";
import { useEffect, useState } from "react";
import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { sdk } from "../config";

/** Where and when an order is picked up (AG-255): in the purchase, its confirmation and the order. */
export function PickupPlace({
  sellerId,
  name,
  contact = false,
}: {
  sellerId: string;
  name?: string;
  /** Once there is an order, whoever hides its place is asked for it here. */
  contact?: boolean;
}) {
  const { color } = useUiTheme();
  const [info, setInfo] = useState<StoreInfo | null | undefined>(undefined);
  useEffect(() => {
    let active = true;
    setInfo(undefined);
    void getPublicStoreInfo(sdk.client, { sellerId }).then((found) => {
      if (active) setInfo(found);
    });
    return () => {
      active = false;
    };
  }, [sellerId]);

  if (info === undefined)
    return <Text style={{ color: color.muted }}>Buscando la dirección de la tienda…</Text>;
  const shown = info && info.location_public !== false ? info : null;
  const landmark = !shown ? info?.pickup_reference : null;
  const { line, reference, area } = info?.address ?? {};
  const place = shown && (line || reference) ? addressLine(shown) : null;
  const map = shown && place ? mapsHref(shown) : null;
  const hours = hoursSummary(info?.hours ?? null);
  const status = info?.hours ? storeOpenStatus(info) : null;
  const whatsapp = info?.whatsapp;
  const link = (label: string, url: string) => (
    <Pressable
      accessibilityRole="link"
      onPress={() => void Linking.openURL(url).catch(() => undefined)}
      style={styles.link}
    >
      <Text style={{ color: color.action, fontWeight: "600" }}>{label}</Text>
      <Icon name="arrowUpRight" size={15} color={color.action} />
    </Pressable>
  );
  return (
    <View style={[styles.box, { backgroundColor: color.quietSurface }]}>
      <Icon name="mapPin" size={18} color={color.muted} />
      <View style={styles.text}>
        <Text style={[styles.strong, { color: color.text }]}>
          {name ? `Lo recoges en ${name}` : "Lo recoges aquí"}
        </Text>
        {landmark ? (
          <>
            <Text selectable style={{ color: color.text }}>
              {[area, landmark].filter(Boolean).join(" · ")}
            </Text>
            <Text style={{ color: color.muted }}>
              Ubicación aproximada. Confirma el punto con la tienda.
            </Text>
          </>
        ) : place ? (
          <>
            <Text selectable style={{ color: color.text }}>
              {place}
            </Text>
            {reference ? <Text style={{ color: color.muted }}>{reference}</Text> : null}
          </>
        ) : (
          <Text style={{ color: color.text }}>
            {area ? `${area}. ` : ""}
            {whatsapp
              ? "La tienda te dirá dónde por WhatsApp."
              : "La tienda te dirá dónde al acordar el pedido."}
          </Text>
        )}
        {hours.map((row) => (
          <Text key={row.days} style={{ color: color.muted }}>
            {row.days}: {row.hours}
          </Text>
        ))}
        {status && status.state !== "unknown" ? (
          <Text style={{ color: status.state === "open" ? color.success : color.muted }}>
            {status.label}
          </Text>
        ) : null}
        {map ? link("Cómo llegar", map) : null}
        {!place && whatsapp && (contact || !landmark)
          ? link("Coordinar por WhatsApp", whatsappHref(whatsapp))
          : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: "row", gap: 10, padding: 12, borderRadius: 12 },
  text: { flex: 1, gap: 3 },
  strong: { fontSize: 15, fontWeight: "600" },
  link: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 5 },
});
