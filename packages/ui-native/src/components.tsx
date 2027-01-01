import { Icon, type IconName } from "@agestyles/icons";
import React from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type StyleProp,
  type SwitchProps,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import { useAndroidTracking } from "./use-android-tracking";
import { CoverPhoto } from "./cover-photo";
import { PressScale } from "./motion";
import { useUiTheme } from "./theme";

/** Large left-aligned screen title, as in the reference POS («Carrito», «Pedidos»). */
export function LargeTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  const { color } = useUiTheme();
  return (
    <View style={styles.titleBlock}>
      <Text accessibilityRole="header" style={[styles.largeTitle, { color: color.text }]}>
        {title}
      </Text>
      {subtitle ? <Text style={[styles.subtitle, { color: color.muted }]}>{subtitle}</Text> : null}
    </View>
  );
}

/** Rounded search field with icon and clear button. */
export function SearchField({
  value,
  onChangeText,
  placeholder = "Buscar",
  onFocus,
  onBlur,
  style,
  ...props
}: TextInputProps & { value: string; onChangeText: (text: string) => void }) {
  const { color } = useUiTheme();
  const [focused, setFocused] = React.useState(false);
  return (
    <View
      style={[
        styles.search,
        { borderColor: focused ? color.action : color.border, backgroundColor: color.surface },
        Platform.OS === "web" && {
          minHeight: 40,
          borderRadius: 12,
          boxShadow: focused ? `0 0 0 3px ${color.action}24` : "none",
        },
      ]}
    >
      <Icon name="search" size={18} color={color.muted} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={color.muted}
        accessibilityLabel={placeholder}
        returnKeyType="search"
        onFocus={(event) => {
          setFocused(true);
          onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          onBlur?.(event);
        }}
        style={[
          styles.searchInput,
          { color: color.text },
          Platform.OS === "web" && {
            outlineWidth: 0,
            outlineStyle: "solid",
            minWidth: 0,
            paddingVertical: 7,
            fontSize: 14,
          },
          style,
        ]}
        {...props}
      />
      {value ? (
        <Pressable
          onPress={() => onChangeText("")}
          accessibilityRole="button"
          accessibilityLabel="Borrar búsqueda"
          hitSlop={15}
        >
          <Icon name="close" size={18} color={color.muted} />
        </Pressable>
      ) : null}
    </View>
  );
}

type ButtonVariant = "primary" | "secondary" | "danger";

/** Filled (primary), outlined (secondary) or destructive button, 48 px tall. */
export function Button({
  title,
  onPress,
  variant = "primary",
  disabled,
  loading,
  icon,
  style,
  accessibilityLabel,
}: {
  title: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  loading?: boolean;
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}) {
  const { color } = useUiTheme();
  const tracking = useAndroidTracking();
  const filled = variant === "primary" || variant === "danger";
  const { width } = useWindowDimensions();
  const wide = Platform.OS === "web" && width >= 900;
  const background =
    variant === "primary" ? color.action : variant === "danger" ? color.error : color.surface;
  const foreground =
    variant === "primary" ? color.onAction : variant === "danger" ? color.onError : color.text;
  const inactive = disabled || loading;
  return (
    <PressScale
      onPress={onPress}
      disabled={inactive}
      scaleTo={0.97}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      style={({ pressed, hovered }) => [
        styles.button,
        // In a wide browser a button is as long as needs be, not as the page (AG-304).
        wide && styles.buttonWide,
        {
          backgroundColor: hovered && !filled && !inactive ? color.quietSurface : background,
          borderColor: filled ? background : color.border,
          opacity: inactive ? 0.45 : pressed ? 0.85 : hovered && filled ? 0.92 : 1,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={foreground} />
      ) : (
        <>
          {icon ? <Icon name={icon} size={18} color={foreground} /> : null}
          <Text style={[styles.buttonText, { color: foreground, letterSpacing: tracking }]}>
            {title}
          </Text>
        </>
      )}
    </PressScale>
  );
}

/**
 * A row of chips. In a wide browser they wrap; on phones and small screens they stay on one
 * line and scroll sideways, so a filter bar never grows into several rows.
 */
export function ChipRow({
  children,
  accessibilityRole,
  accessibilityLabel,
  wrap = false,
  wrapWithLargeText = false,
}: {
  children: React.ReactNode;
  accessibilityRole?: "radiogroup" | "tablist" | "none";
  accessibilityLabel?: string;
  wrap?: boolean;
  wrapWithLargeText?: boolean;
}) {
  const { width, fontScale } = useWindowDimensions();
  const wide = Platform.OS === "web" && width >= 900;
  if (wide || wrap || (wrapWithLargeText && fontScale >= 1.2)) {
    return (
      <View
        style={styles.pills}
        accessibilityRole={accessibilityRole}
        accessibilityLabel={accessibilityLabel}
      >
        {children}
      </View>
    );
  }
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      style={styles.chipScroll}
      contentContainerStyle={styles.chipScrollContent}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel}
    >
      {children}
    </ScrollView>
  );
}

/** Single-choice pills (variant options, filters); the selected one is filled. */
export function PillGroup<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
  wrap,
}: {
  options: { value: T; label: string; disabled?: boolean; soldOut?: boolean }[];
  value: T | null | undefined;
  onChange: (value: T) => void;
  accessibilityLabel: string;
  wrap?: boolean;
}) {
  const { color } = useUiTheme();
  return (
    <ChipRow
      accessibilityRole="radiogroup"
      accessibilityLabel={accessibilityLabel}
      wrap={wrap}
      wrapWithLargeText
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            accessibilityLabel={option.soldOut ? option.label + " · Agotada" : option.label}
            disabled={option.disabled}
            accessibilityRole="radio"
            aria-checked={selected}
            accessibilityState={{ selected, disabled: !!option.disabled }}
            style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [
              styles.pill,
              {
                backgroundColor: selected
                  ? color.action
                  : hovered && !option.disabled
                    ? color.quietSurface
                    : color.surface,
                borderColor: selected ? color.action : color.border,
                opacity: option.disabled ? 0.4 : 1,
              },
            ]}
          >
            <Text
              style={[
                styles.pillText,
                { color: selected ? color.onAction : color.text },
                option.soldOut && {
                  textDecorationLine: "line-through",
                  color: selected ? color.onAction : color.muted,
                },
                selected && styles.pillTextSelected,
              ]}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </ChipRow>
  );
}

/** − n + quantity selector. */
export function Stepper({
  value,
  onChange,
  min = 1,
  max,
  compact,
  label = "Cantidad",
}: {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  compact?: boolean;
  label?: string;
}) {
  const { color } = useUiTheme();
  const size = compact ? 36 : 44;
  const button = (delta: number, icon: IconName, name: string) => {
    const next = value + delta;
    const blocked = next < min || (max !== undefined && next > max);
    return (
      <Pressable
        onPress={() => onChange(next)}
        disabled={blocked}
        hitSlop={compact ? 6 : undefined}
        accessibilityRole="button"
        accessibilityLabel={name}
        style={[styles.stepperButton, { width: size, height: size, opacity: blocked ? 0.35 : 1 }]}
      >
        <Icon name={icon} size={compact ? 16 : 20} color={color.text} />
      </Pressable>
    );
  };
  return (
    <View
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ now: value, min, max }}
      style={[styles.stepper, compact && { borderColor: color.border, borderWidth: 1 }]}
    >
      {button(-1, "minus", `Reducir ${label.toLowerCase()}`)}
      <Text style={[styles.stepperValue, { color: color.text, minWidth: compact ? 24 : 36 }]}>
        {value}
      </Text>
      {button(1, "plus", `Aumentar ${label.toLowerCase()}`)}
    </View>
  );
}

export type BadgeTone = "success" | "error" | "warning" | "neutral";

/** In a table cell of the web there is no flex around it, and the badge took the whole width. */
const fitWeb = Platform.OS === "web" ? ({ width: "fit-content", maxWidth: "100%" } as never) : null;

/** Status badge with soft background, as in the reference order list. */
export function StatusBadge({
  label,
  tone = "neutral",
  icon,
}: {
  label: string;
  tone?: BadgeTone;
  icon?: IconName;
}) {
  const { color } = useUiTheme();
  const palette = {
    success: { fg: color.success, bg: color.successSoft },
    error: { fg: color.error, bg: color.errorSoft },
    warning: { fg: color.warning, bg: color.warningSoft },
    neutral: { fg: color.muted, bg: color.quietSurface },
  }[tone];
  return (
    <View style={[styles.badge, fitWeb, { backgroundColor: palette.bg }]}>
      {icon ? <Icon name={icon} size={14} color={palette.fg} /> : null}
      <Text style={[styles.badgeText, { color: palette.fg }]}>{label}</Text>
    </View>
  );
}

/** Bordered surface; pressable when `onPress` is given. */
export function Card({
  children,
  onPress,
  onLongPress,
  accessibilityHint,
  accessibilityLabel,
  style,
}: {
  children: React.ReactNode;
  onPress?: () => void;
  onLongPress?: () => void;
  accessibilityHint?: string;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { color } = useUiTheme();
  const base = [styles.card, { borderColor: color.border, backgroundColor: color.surface }, style];
  return onPress ? (
    <PressScale
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityHint={accessibilityHint}
      scaleTo={0.985}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed, hovered }) => [
        base,
        hovered && { borderColor: color.muted },
        pressed && { opacity: 0.75 },
      ]}
    >
      {children}
    </PressScale>
  ) : (
    <View style={base}>{children}</View>
  );
}

/** «Etiqueta    valor» row used in summaries and order details. */
export function KeyValueRow({
  label,
  value,
  emphasis,
  children,
}: {
  label: string;
  value?: string;
  emphasis?: boolean;
  children?: React.ReactNode;
}) {
  const { color } = useUiTheme();
  return (
    <View style={styles.keyValue}>
      <Text
        style={[
          emphasis ? styles.totalLabel : styles.keyLabel,
          { color: emphasis ? color.text : color.muted },
        ]}
      >
        {label}
      </Text>
      {children ?? (
        <Text
          style={[
            emphasis ? styles.totalValue : styles.keyValueText,
            { color: emphasis ? color.action : color.text },
          ]}
        >
          {value}
        </Text>
      )}
    </View>
  );
}

const spokenPrice = (previousPrice: string, price: string) =>
  `Antes ${previousPrice}, ahora ${price}`;

/** A reduced price with the normal one crossed out; read as «Antes 20 USD, ahora 16 USD». */
export function PriceNow({
  price,
  previousPrice,
  style,
}: {
  price: string;
  previousPrice: string;
  style?: StyleProp<TextStyle>;
}) {
  const { color } = useUiTheme();
  return (
    <Text
      accessibilityLabel={spokenPrice(previousPrice, price)}
      // A browser reads the text of a paragraph, not its label, unless it has a role.
      {...(Platform.OS === "web" ? { role: "img" as const } : {})}
      style={[style, { color: color.text }]}
    >
      {price} <Text style={[styles.previousPrice, { color: color.muted }]}>{previousPrice}</Text>
    </Text>
  );
}

/** Square product tile for the 2-column grid: photo on a quiet surface, name and bold price. */
export function ProductTile({
  title,
  price,
  previousPrice,
  priceNote,
  secondaryPrice,
  store,
  imageUrl,
  media,
  onPress,
  onTitlePress,
  badge,
  accessory,
  edgeToEdge,
  rating,
}: {
  /** Average of its reviews: `text` next to a star, `label` for screen readers. */
  rating?: { text: string; label: string } | null;
  /** Name of the store that sells it (or «N tiendas»), shown under the title. */
  store?: string | null;
  title: string;
  price: string;
  /** Normal price of something on sale, shown crossed out. */
  previousPrice?: string | null;
  /** What the sale is, under the price («-20 % · Hasta el 5 ene»). */
  priceNote?: string | null;
  secondaryPrice?: string | null;
  imageUrl?: string | null;
  /** Interactive media is kept outside the details button (no nested controls). */
  media?: React.ReactNode;
  onPress: () => void;
  onTitlePress: () => void;
  badge?: React.ReactNode;
  accessory?: React.ReactNode;
  /** In a bordered card, the image reaches the top corners while text stays inset. */
  edgeToEdge?: { cornerRadius: number; contentPadding: number };
}) {
  const { color } = useUiTheme();
  const details = (
    <>
      <Pressable
        onPress={onTitlePress}
        accessibilityRole="link"
        accessibilityLabel={`Ver ficha de ${title}`}
        hitSlop={{ top: 3, bottom: 3 }}
      >
        {({ pressed }) => (
          <Text
            numberOfLines={2}
            style={[
              styles.tileTitle,
              { color: color.text, textDecorationLine: pressed ? "underline" : "none" },
            ]}
          >
            {title}
          </Text>
        )}
      </Pressable>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={[
          `Vista rápida de ${title}`,
          previousPrice ? spokenPrice(previousPrice, price) : price,
          priceNote,
          secondaryPrice,
          rating?.label,
        ]
          .filter(Boolean)
          .join(". ")}
        style={styles.tileDetails}
      >
        {store ? (
          <View style={styles.tileStore}>
            <Icon name="store" size={12} color={color.muted} />
            <Text numberOfLines={2} style={[styles.tileStoreText, { color: color.muted }]}>
              {store}
            </Text>
          </View>
        ) : null}
        {rating ? (
          <View style={styles.tileStore}>
            <Icon name="star" size={13} color={color.warning} fill={color.warning} />
            <Text style={[styles.tileStoreText, { color: color.muted }]}>{rating.text}</Text>
          </View>
        ) : null}
        {previousPrice ? (
          <PriceNow price={price} previousPrice={previousPrice} style={styles.tilePrice} />
        ) : (
          <Text style={[styles.tilePrice, { color: color.text }]}>{price}</Text>
        )}
        {priceNote ? (
          <Text style={[styles.tileNote, { color: color.error }]}>{priceNote}</Text>
        ) : null}
        {secondaryPrice ? (
          <Text style={[styles.tileSecondary, { color: color.muted }]}>{secondaryPrice}</Text>
        ) : null}
      </Pressable>
    </>
  );
  const image = (
    <View
      style={[
        styles.tileImage,
        { backgroundColor: color.placeholder },
        edgeToEdge && {
          borderRadius: 0,
          borderTopLeftRadius: edgeToEdge.cornerRadius,
          borderTopRightRadius: edgeToEdge.cornerRadius,
        },
      ]}
    >
      {media ?? (
        <PressScale
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={`Vista rápida de ${title}`}
          style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}
        >
          {imageUrl ? (
            <CoverPhoto uri={imageUrl} />
          ) : (
            <Icon name="package" size={28} color={color.muted} />
          )}
        </PressScale>
      )}
      {badge ? <View style={styles.tileBadge}>{badge}</View> : null}
      {accessory ? <View style={styles.tileAccessory}>{accessory}</View> : null}
    </View>
  );
  return (
    <View style={styles.tile}>
      {image}
      <View
        style={[styles.tileDetails, edgeToEdge && { paddingHorizontal: edgeToEdge.contentPadding }]}
      >
        {details}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  titleBlock: { gap: 4, marginBottom: 16 },
  largeTitle: { fontSize: 32, lineHeight: 38, fontWeight: "700", letterSpacing: -0.5 },
  subtitle: { fontSize: 15, lineHeight: 21 },
  search: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 22,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  searchInput: { flex: 1, fontSize: 15, paddingVertical: 10 },
  button: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  buttonWide: { maxWidth: 440 },
  buttonText: { flexShrink: 1, fontSize: 16, fontWeight: "600", textAlign: "center" },
  pills: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chipScroll: { flexGrow: 0 },
  chipScrollContent: { flexDirection: "row", gap: 8, paddingRight: 8 },
  pill: {
    minHeight: 48,
    minWidth: 48,
    maxWidth: "100%",
    flexShrink: 0,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 24,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  pillText: { fontSize: 14, textAlign: "center" },
  pillTextSelected: { fontWeight: "600" },
  stepper: { flexDirection: "row", alignItems: "center", borderRadius: 10 },
  stepperButton: { alignItems: "center", justifyContent: "center" },
  stepperValue: { fontSize: 17, fontWeight: "600", textAlign: "center" },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    alignSelf: "flex-start",
  },
  badgeText: { fontSize: 12, fontWeight: "600", flexShrink: 1 },
  card: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 8 },
  keyValue: {
    minHeight: 32,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  keyLabel: { fontSize: 14 },
  keyValueText: { fontSize: 14, fontWeight: "500", textAlign: "right", flexShrink: 1 },
  totalLabel: { fontSize: 17, fontWeight: "600" },
  totalValue: { fontSize: 17, fontWeight: "700" },
  tile: { flex: 1, gap: 6 },
  tileDetails: { gap: 6 },
  tileImage: {
    aspectRatio: 1,
    borderRadius: 12,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  tileBadge: { position: "absolute", left: 8, top: 8 },
  tileAccessory: { position: "absolute", right: 8, top: 8 },
  tileTitle: { fontSize: 14, lineHeight: 19 },
  tileStore: { flexDirection: "row", alignItems: "center", gap: 4 },
  tileStoreText: { flexShrink: 1, fontSize: 12 },
  tilePrice: { fontSize: 15, fontWeight: "700" },
  tileSecondary: { fontSize: 12 },
  tileNote: { fontSize: 12, fontWeight: "600" },
  previousPrice: { fontSize: 13, fontWeight: "400", textDecorationLine: "line-through" },
});

/**
 * On/off switch with the app palette in both themes. The thumb always stands out from its track
 * (the platform default vanished in dark mode, and each screen picked its own colours).
 */
export function AppSwitch(props: Omit<SwitchProps, "trackColor" | "thumbColor">) {
  const { color } = useUiTheme();
  return (
    <Switch
      {...props}
      // Android: a full-strength thumb on a faded track of the same color, so both are seen in the
      // two themes. The two at full strength were one blot in light and a hole in dark (AG-203).
      trackColor={
        Platform.OS === "android"
          ? { false: `${color.muted}55`, true: `${color.action}66` }
          : { false: color.border, true: color.action }
      }
      thumbColor={
        !props.value ? color.muted : Platform.OS === "android" ? color.action : color.onAction
      }
      ios_backgroundColor={color.border}
      // react-native-web ignores `thumbColor` while the switch is on and takes this instead.
      {...({ activeThumbColor: color.onAction } as object)}
    />
  );
}
