import {
  pricesMode,
  type DeliveryMode,
  type DeliverySettings,
  type StoreDelivery,
} from "@agestyles/api-client/delivery";
import {
  StoreAddressFields,
  pickupMode,
  type StoreAddress,
} from "../components/store-address-fields";
import { AppSwitch } from "@agestyles/ui-native";
import { Link, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import {
  DeliveryTariffEditor,
  draftToBody,
  tariffToDraft,
  type TariffDraft,
} from "../components/delivery-tariff-editor";
import { OperationList, Section } from "../components/operation-list";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useNotice } from "../hooks/use-notice";
import { useUnsaved } from "../hooks/use-unsaved";
import { serverMessage } from "../lib/admin";

/** Whether the store takes orders home, its fixed price (AG-212) and pickup (AG-257). */
type HomeDelivery = {
  mode: DeliveryMode;
  offered: boolean;
  price: number | null;
  delivery_note: string | null;
  pickup: boolean;
  line?: string | null;
  city?: string | null;
  location?: { lat: number; lng: number } | null;
  pickup_reference?: string | null;
  has_whatsapp?: boolean;
  area: string | null;
  reference: string | null;
  location_public: boolean;
  decided: boolean;
  can_edit: boolean;
};
type Response = {
  settings: DeliverySettings;
  store: StoreDelivery;
  has_location: boolean;
  can_edit: boolean;
};

const MODE_NAME: Record<DeliveryMode, string> = {
  fixed: "con un precio fijo por tienda",
  municipality: "por municipio",
  distance: "por distancia",
};

/**
 * «Entrega y recogida»: the only place that decides how the buyer receives an order (AG-257),
 * both what the store's page says and what the purchase offers. With the marketplace's way of
 * pricing delivery and, when the administration allows it, the store's own amounts (AG-77).
 */
export default function StoreDeliveryScreen() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { request } = useBusiness();
  // Null while the plan does not include the store's own tariffs: the rest still works.
  const [data, setData] = useState<Response | null>(null);
  const [home, setHome] = useState<HomeDelivery | null>(null);
  const [offered, setOffered] = useState(false);
  const [price, setPrice] = useState("");
  const [note, setNote] = useState("");
  const [privateOrigin, setPrivateOrigin] = useState(false);
  const [pickup, setPickup] = useState(false);
  const [address, setAddress] = useState<StoreAddress>({
    area: "",
    line: "",
    city: "",
    reference: "",
    lat: "",
    lng: "",
    pickupMode: "exact",
    publicReference: "",
  });
  const [useOwn, setUseOwn] = useState(false);
  const [tariff, setTariff] = useState<TariffDraft>(tariffToDraft());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useNotice();

  const unsaved = useUnsaved(
    [offered, price, note, pickup, address, useOwn, tariff, privateOrigin],
    Boolean(home),
  );
  const { reset } = unsaved;
  const show = useCallback(
    (delivery: HomeDelivery, response: Response | null) => {
      setHome(delivery);
      setData(response);
      reset();
      setOffered(delivery.offered);
      setNote(delivery.delivery_note ?? "");
      setPickup(delivery.pickup);
      setPrivateOrigin(!delivery.pickup && !delivery.location_public && Boolean(delivery.location));
      setAddress({
        area: delivery.area ?? "",
        reference: delivery.reference ?? "",
        line: delivery.line ?? "",
        city: delivery.city ?? "",
        lat: delivery.location ? String(delivery.location.lat) : "",
        lng: delivery.location ? String(delivery.location.lng) : "",
        pickupMode: pickupMode(delivery),
        publicReference: delivery.pickup_reference ?? "",
      });
      setPrice(delivery.price === null ? "" : String(delivery.price).replace(".", ","));
      if (!response) return;
      setUseOwn(response.store.use_own);
      setTariff(tariffToDraft(response.store.use_own ? response.store : response.settings));
    },
    [reset],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const delivery = await request<HomeDelivery>("/vendor/agestyles/home-delivery");
      const response =
        delivery.mode === "fixed"
          ? null
          : await request<Response>("/vendor/agestyles/delivery").catch((cause) => {
              if ((cause as { status?: number } | null)?.status === 403) return null;
              throw cause;
            });
      show(delivery, response);
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo cargar la entrega y recogida."));
    } finally {
      setLoading(false);
    }
  }, [request, show]);

  useEffect(() => {
    void load();
  }, [load]);

  // Adding a WhatsApp in store information should not discard this screen's unsaved address.
  const needsContact = pickup && address.pickupMode === "whatsapp" && home?.has_whatsapp === false;
  useFocusEffect(
    useCallback(() => {
      if (!needsContact) return;
      let active = true;
      void request<HomeDelivery>("/vendor/agestyles/home-delivery")
        .then((updated) => {
          if (active && updated.has_whatsapp)
            setHome((previous) => previous && { ...previous, has_whatsapp: true });
        })
        .catch(() => undefined);
      return () => {
        active = false;
      };
    }, [needsContact, request]),
  );

  const mode = home?.mode ?? "fixed";
  const fixed = mode === "fixed";
  const amount = Number(price.trim().replace(",", "."));
  const deliveryOnly = !pickup && offered && privateOrigin;
  const problem =
    deliveryOnly && !(address.lat && address.lng && address.area.trim())
      ? "Elige la zona y marca el punto privado de salida."
      : !pickup && !offered
        ? "Elige al menos una forma de entregar: recogida o domicilio."
        : pickup && !address.area.trim()
          ? "Indica el municipio o barrio."
          : pickup &&
              address.pickupMode === "exact" &&
              !(address.line.trim() && address.lat && address.lng && address.reference.trim())
            ? "Completa la calle, el número, la referencia y el pin."
            : pickup && address.pickupMode === "approximate" && !address.publicReference.trim()
              ? "Indica una referencia pública."
              : pickup && address.pickupMode === "whatsapp" && !home?.has_whatsapp
                ? "Añade un WhatsApp en Información de la tienda."
                : fixed && offered && !/^\d{1,4}([.,]\d{1,2})?$/.test(price.trim())
                  ? "Escribe cuánto cobras por la entrega. Pon 0 si es gratis."
                  : "";
  const editable = Boolean(offered && data?.can_edit && data.settings.allow_store_prices);

  async function save() {
    setSaving(true);
    setError("");
    try {
      const response = editable
        ? await request<Response>("/vendor/agestyles/delivery", "POST", {
            use_own: useOwn,
            ...draftToBody(tariff),
          })
        : data;
      show(
        await request<HomeDelivery>("/vendor/agestyles/home-delivery", "POST", {
          offered,
          pickup,
          area: address.area,
          reference: address.reference,
          line: address.line,
          city: address.city,
          location: address.lat && address.lng ? { lat: address.lat, lng: address.lng } : null,
          ...(deliveryOnly ? { private_origin: true } : {}),
          location_public: !deliveryOnly && address.pickupMode === "exact",
          pickup_mode: deliveryOnly
            ? address.publicReference.trim()
              ? "approximate"
              : "whatsapp"
            : address.pickupMode,
          pickup_reference:
            deliveryOnly || address.pickupMode === "approximate" ? address.publicReference : null,
          delivery_note: note,
          ...(fixed && offered ? { price: amount } : {}),
        }),
        response,
      );
      setNotice(
        offered && pickup
          ? "Guardado. El comprador elige entre recoger y recibir en casa."
          : offered
            ? "Guardado. Tu tienda entrega solo a domicilio."
            : "Guardado. Tu tienda atiende solo con recogida.",
      );
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo guardar la entrega y recogida."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <OperationList
      title="Entrega y recogida"
      subtitle="Lo que marques aquí es lo que anuncia tu tienda y lo que el comprador puede elegir al pagar."
      loading={loading && !home}
      error={error}
      onRefresh={() => void load()}
      save={
        home?.can_edit
          ? {
              dirty: unsaved.dirty,
              problem,
              saving,
              onSave: () => void save(),
            }
          : undefined
      }
    >
      {notice ? (
        <Text accessibilityRole="alert" style={styles.notice}>
          {notice}
        </Text>
      ) : null}
      {home ? (
        <Section icon="store" title="Recogida en tu tienda">
          <View style={styles.form}>
            <View style={styles.switchRow}>
              <View style={styles.switchText}>
                <Text style={styles.label}>Se puede recoger en mi tienda</Text>
                <Text style={styles.hint}>Gratis para el comprador.</Text>
              </View>
              <AppSwitch
                accessibilityLabel="Se puede recoger en mi tienda"
                value={pickup}
                disabled={!home.can_edit}
                onValueChange={(next) => {
                  if (next && privateOrigin)
                    setAddress((prev) => ({
                      ...prev,
                      pickupMode: prev.publicReference.trim() ? "approximate" : "whatsapp",
                    }));
                  if (!next && address.pickupMode !== "exact" && address.lat && address.lng)
                    setPrivateOrigin(true);
                  setPickup(next);
                }}
              />
            </View>
            {pickup && address.pickupMode === "whatsapp" && !home.has_whatsapp ? (
              <Link href="/store-info" style={styles.link}>
                Añadir WhatsApp de la tienda
              </Link>
            ) : null}
          </View>
          {!pickup && offered && home.can_edit && (
            <View style={styles.form}>
              <Text style={styles.label}>Punto fijo privado para los envíos</Text>
              <Text style={styles.hint}>
                {privateOrigin
                  ? "Solo se mostrarán la zona y la referencia pública que escribas. La calle y el punto de salida serán privados."
                  : "Configura un origen privado para calcular los kilómetros sin mostrar el punto ni la calle al comprador."}
              </Text>
              {!privateOrigin && (
                <Pressable accessibilityRole="button" onPress={() => setPrivateOrigin(true)}>
                  <Text style={styles.link}>Configurar origen privado</Text>
                </Pressable>
              )}
            </View>
          )}
          {pickup || deliveryOnly ? (
            <StoreAddressFields
              deliveryOnly={deliveryOnly}
              value={deliveryOnly ? { ...address, pickupMode: "approximate" } : address}
              radiusKm={
                offered &&
                mode === "distance" &&
                data &&
                !(editable && useOwn ? tariff.byRoute : data.settings.distance.by_route)
                  ? Number(
                      (editable && useOwn
                        ? tariff.max_km
                        : String(data.settings.distance.max_km ?? "")
                      ).replace(",", "."),
                    )
                  : undefined
              }
              editable={home.can_edit && !saving}
              onChange={(patch) => setAddress((previous) => ({ ...previous, ...patch }))}
            />
          ) : null}
        </Section>
      ) : null}
      {home ? (
        <Section icon="truck" title="Entrega a domicilio">
          <View style={styles.form}>
            <View style={styles.switchRow}>
              <View style={styles.switchText}>
                <Text style={styles.label}>Llevo pedidos a domicilio</Text>
                <Text style={styles.hint}>
                  Si no, los compradores solo podrán recoger en tu tienda.
                </Text>
              </View>
              <AppSwitch
                accessibilityLabel="Llevo pedidos a domicilio"
                value={offered}
                disabled={!home.can_edit}
                onValueChange={setOffered}
              />
            </View>
            {offered && fixed ? (
              <View style={styles.field}>
                <Text style={styles.label}>Precio de la entrega (USD)</Text>
                <TextInput
                  accessibilityLabel="Precio de la entrega en USD"
                  value={price}
                  onChangeText={setPrice}
                  keyboardType="decimal-pad"
                  editable={home.can_edit}
                  maxLength={7}
                  placeholder="Por ejemplo, 3"
                  placeholderTextColor={theme.muted}
                  style={styles.input}
                />
                <Text style={styles.hint}>
                  Es el mismo para todas las direcciones. Pon 0 si es gratis.
                </Text>
              </View>
            ) : null}
            {offered ? (
              <View style={styles.field}>
                <Text style={styles.label}>Nota sobre la entrega (opcional)</Text>
                <TextInput
                  accessibilityLabel="Nota sobre la entrega"
                  value={note}
                  onChangeText={setNote}
                  editable={home.can_edit}
                  maxLength={160}
                  placeholder="Por ejemplo, solo en La Habana, de lunes a sábado"
                  placeholderTextColor={theme.muted}
                  style={styles.wide}
                />
              </View>
            ) : null}
          </View>
        </Section>
      ) : null}
      {data && offered ? (
        <>
          <Section icon="info" title="Cómo se calcula en el marketplace">
            <View style={styles.form}>
              <Text style={styles.label}>La entrega se calcula {MODE_NAME[mode]}.</Text>
              {mode === "distance" &&
              !(pickup || deliveryOnly ? address.lat && address.lng : data.has_location) ? (
                <Text accessibilityRole="alert" style={styles.warning}>
                  Tu tienda aún no tiene ubicación en el mapa, así que no se puede calcular la
                  distancia y los compradores no verán la entrega a domicilio.{" "}
                  <Link href="/store-info" style={styles.link}>
                    Marcar mi ubicación
                  </Link>
                </Text>
              ) : null}
              {!data.settings.allow_store_prices && mode !== "fixed" ? (
                <Text style={styles.hint}>
                  La administración fija los precios de entrega; ahora no puedes cambiarlos.
                </Text>
              ) : null}
            </View>
          </Section>

          {mode !== "fixed" ? (
            <Section title={editable && useOwn ? "Tus precios" : "Precios del marketplace"}>
              <View style={styles.form}>
                {data.settings.allow_store_prices ? (
                  <View style={styles.switchRow}>
                    <View style={styles.switchText}>
                      <Text style={styles.label}>Usar mis propios precios</Text>
                      <Text style={styles.hint}>
                        Si no, tu tienda cobra los precios del marketplace.
                      </Text>
                    </View>
                    <AppSwitch
                      accessibilityLabel="Usar mis propios precios"
                      value={useOwn}
                      disabled={!editable}
                      onValueChange={(value) => {
                        setUseOwn(value);
                        setTariff(tariffToDraft(value ? data.store : data.settings));
                      }}
                    />
                  </View>
                ) : null}
                {editable && useOwn && !pricesMode(mode, data.store) ? (
                  <Text style={styles.warning}>
                    Todavía no has guardado precios{" "}
                    {mode === "distance" ? "por distancia" : "por municipio"}: mientras tanto se
                    cobran los del marketplace.
                  </Text>
                ) : null}
                <DeliveryTariffEditor
                  mode={mode}
                  value={tariff}
                  onChange={setTariff}
                  editable={editable && useOwn}
                />
              </View>
            </Section>
          ) : null}
        </>
      ) : null}
    </OperationList>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    notice: { color: theme.successText, fontSize: 14, lineHeight: 20, marginBottom: 12 },
    form: { padding: 14, gap: 12 },
    hint: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    label: { color: theme.text, fontSize: 15, fontWeight: "600" },
    warning: { color: theme.error, fontSize: 14, lineHeight: 20 },
    link: { color: theme.action, fontWeight: "600", paddingVertical: 10 },
    switchRow: { flexDirection: "row", alignItems: "center", gap: 12 },
    switchText: { flex: 1, gap: 2 },
    field: { gap: 2 },
    input: { ...theme.field, paddingVertical: 10, marginVertical: 4, maxWidth: 260 },
    wide: { ...theme.field, paddingVertical: 10, marginVertical: 4 },
  });
