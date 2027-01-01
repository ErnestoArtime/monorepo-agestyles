import {
  addressLine,
  emailHref,
  fulfillmentSummary,
  getPublicStoreInfo,
  hoursSummary,
  mapsHref,
  phoneHref,
  SOCIAL_KEYS,
  SOCIAL_LABEL,
  storeOpenStatus,
  whatsappHref,
  type StoreInfo,
} from "@agestyles/api-client/store-info";
import { Icon, type IconName } from "@agestyles/icons";
import { SkeletonBlock } from "@agestyles/ui-native";
import React, { useEffect, useMemo, useState } from "react";
import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { sdk } from "../config";
import { Colors } from "../constants/theme";
import { useColorScheme } from "../hooks/use-color-scheme";
import { useResponsive } from "../hooks/use-responsive";
import { useStoreDirectory } from "../hooks/use-store-directory";

type Palette = (typeof Colors)[keyof typeof Colors];

const open = (url: string) => void Linking.openURL(url).catch(() => undefined);

/**
 * The public «Información» of a store (AG-55) on its page: whether it is open now and how it
 * serves orders at a glance, and — opened — pickup/delivery, hours, contacts, address with a map
 * link and social networks. Renders nothing when the store published no information.
 */
export function StoreInfoPanel({ sellerId }: { sellerId: string }) {
  const colors = Colors[useColorScheme() ?? "light"];
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { isWideWeb } = useResponsive();
  const closure = useStoreDirectory().get(sellerId)?.closure;
  const [info, setInfo] = useState<StoreInfo | null | undefined>(undefined);
  const [expanded, setExpanded] = useState(false);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let active = true;
    setInfo(undefined);
    setExpanded(false);
    getPublicStoreInfo(sdk.client, { sellerId }).then((result) => {
      if (active) setInfo(result);
    });
    return () => {
      active = false;
    };
  }, [sellerId]);

  // «Abierto ahora» stays right while the page is left open.
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  if (info === null) return null;
  if (info === undefined) {
    return (
      <View style={styles.card} accessibilityLabel="Cargando la información de la tienda">
        <SkeletonBlock width="55%" height={16} />
        <SkeletonBlock width="35%" height={12} />
      </View>
    );
  }

  // A store closed for now is closed whatever its opening hours say.
  const status = closure
    ? ({ state: "closed", label: "Cerrada por ahora" } as const)
    : info.hours
      ? storeOpenStatus(info, now)
      : null;
  const fulfillment = fulfillmentSummary(info);
  const address = addressLine(info);
  const map = mapsHref(info);
  const hours = hoursSummary(info.hours);
  const socials = SOCIAL_KEYS.filter((key) => info.socials[key]);
  const hasLocation = !!(hours.length || address || info.fulfillment.delivery_note);
  const hasContact = !!(info.phones.length || info.whatsapp || info.email || socials.length);
  const expandable = hasLocation || hasContact;
  const showFull = expanded && expandable;

  const row = (icon: IconName, content: React.ReactNode) => (
    <View style={styles.row}>
      <Icon name={icon} size={18} color={colors.tint} />
      <View style={styles.rowBody}>{content}</View>
    </View>
  );
  const link = (label: string, url: string, hint?: string) => (
    <Pressable
      key={url}
      onPress={() => open(url)}
      accessibilityRole="link"
      style={({ pressed }) => [styles.contactLink, pressed && { opacity: 0.68 }]}
      accessibilityLabel={hint ?? label}
    >
      {({ hovered }: { hovered?: boolean; pressed: boolean }) => (
        <>
          <Text style={[styles.link, hovered && styles.linkHover]}>{label}</Text>
          <Icon name="arrowUpRight" size={15} color={colors.tint} />
        </>
      )}
    </Pressable>
  );

  return (
    <View style={styles.card} accessibilityLabel="Información de la tienda">
      <Pressable
        disabled={!expandable}
        accessibilityRole={expandable ? "button" : undefined}
        accessibilityState={expandable ? { expanded } : undefined}
        aria-expanded={expandable ? expanded : undefined}
        onPress={() => setExpanded((v) => !v)}
        style={({ pressed }) => [styles.summary, pressed && { opacity: 0.72 }]}
      >
        <View style={styles.icon}>
          <Icon name="store" size={21} color={colors.tint} />
        </View>
        <View style={styles.rowBody}>
          <Text style={styles.strong}>Información de la tienda</Text>
          {fulfillment ? <Text style={styles.muted}>{fulfillment}</Text> : null}
          {status ? (
            <View style={styles.chip}>
              <View
                style={[
                  styles.dot,
                  {
                    backgroundColor:
                      status.state === "open"
                        ? colors.success
                        : status.state === "closed"
                          ? colors.error
                          : colors.icon,
                  },
                ]}
              />
              <Text style={styles.chipText}>{status.label}</Text>
            </View>
          ) : null}
        </View>
        {expandable ? (
          <Icon name={expanded ? "chevronUp" : "chevronDown"} size={19} color={colors.tint} />
        ) : null}
      </Pressable>
      {showFull ? (
        <View style={[styles.detail, isWideWeb && styles.detailWide]}>
          {hasLocation ? (
            <View style={isWideWeb ? styles.column : styles.mobileColumn}>
              {info.fulfillment.delivery_note
                ? row(
                    "truck",
                    <>
                      <Text style={styles.strong}>Envío a domicilio</Text>
                      <Text style={styles.muted}>{info.fulfillment.delivery_note}</Text>
                    </>,
                  )
                : null}
              {hours.length
                ? row(
                    "list",
                    <>
                      <Text style={styles.strong}>Horario</Text>
                      {hours.map((line) => (
                        <Text key={line.days} style={styles.muted}>
                          {line.days}: {line.hours}
                        </Text>
                      ))}
                    </>,
                  )
                : null}
              {address
                ? row(
                    "mapPin",
                    <>
                      <Text style={styles.strong}>{address}</Text>
                      {!info.location_public && info.fulfillment.pickup ? (
                        <Text style={styles.muted}>
                          {info.pickup_reference
                            ? "Ubicación aproximada"
                            : info.whatsapp
                              ? "Coordina la recogida por WhatsApp"
                              : "Coordina la recogida con la tienda"}
                        </Text>
                      ) : null}
                      {info.address.reference ? (
                        <Text style={styles.muted}>{info.address.reference}</Text>
                      ) : null}
                      {map ? link("Cómo llegar", map, "Cómo llegar, abre el mapa") : null}
                    </>,
                  )
                : null}
            </View>
          ) : null}
          {hasContact ? (
            <View style={isWideWeb ? styles.column : styles.mobileColumn}>
              {info.phones.length || info.whatsapp || info.email
                ? row(
                    "phone",
                    <>
                      <Text style={styles.strong}>Contacto</Text>
                      <View style={styles.socials}>
                        {info.phones.map((phone) =>
                          link(phone, phoneHref(phone), `Llamar al ${phone}`),
                        )}
                        {info.whatsapp
                          ? link("WhatsApp", whatsappHref(info.whatsapp), "Escribir por WhatsApp")
                          : null}
                        {info.email ? link(info.email, emailHref(info.email)) : null}
                      </View>
                    </>,
                  )
                : null}
              {socials.length
                ? row(
                    "share",
                    <>
                      <Text style={styles.strong}>Redes sociales</Text>
                      <View style={styles.socials}>
                        {socials.map((key) =>
                          link(
                            SOCIAL_LABEL[key],
                            info.socials[key] as string,
                            `${SOCIAL_LABEL[key]} de la tienda`,
                          ),
                        )}
                      </View>
                    </>,
                  )
                : null}
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const createStyles = (colors: Palette) =>
  StyleSheet.create({
    card: {
      gap: 12,
      padding: 12,
      borderRadius: 14,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.cardBackground,
    },
    summary: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 },
    icon: {
      width: 40,
      height: 40,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: colors.surfaceMuted,
      borderRadius: 13,
    },
    chip: { flexDirection: "row", alignItems: "center", gap: 6 },
    chipText: { flexShrink: 1, color: colors.text, fontSize: 13, fontWeight: "600" },
    dot: { width: 8, height: 8, borderRadius: 4 },
    detail: {
      gap: 18,
      paddingTop: 16,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    detailWide: { flexDirection: "row", alignItems: "flex-start", gap: 32 },
    mobileColumn: { gap: 14 },
    contactLink: {
      alignSelf: "flex-start",
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      paddingHorizontal: 11,
      borderRadius: 12,
      backgroundColor: colors.surfaceMuted,
      minHeight: 44,
      justifyContent: "center",
      maxWidth: "100%",
    },
    column: { flex: 1, minWidth: 0, gap: 14 },
    row: { flexDirection: "row", gap: 12 },
    rowBody: { flex: 1, minWidth: 0, gap: 3 },
    strong: { color: colors.text, fontSize: 15, fontWeight: "600" },
    muted: { color: colors.icon, fontSize: 14, lineHeight: 20 },
    link: { flexShrink: 1, color: colors.tint, fontSize: 14, fontWeight: "600" },
    linkHover: { textDecorationLine: "underline" },
    socials: { flexDirection: "row", flexWrap: "wrap", marginTop: 5, gap: 6 },
  });
