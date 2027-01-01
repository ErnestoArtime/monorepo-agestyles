import { havanaDay } from "@agestyles/api-client/havana";
import { MAX_SALE_DAYS, MAX_TIERS } from "@agestyles/api-client/offer-discounts";
import { Icon } from "@agestyles/icons";
import { AppSwitch, Button, PillGroup } from "@agestyles/ui-native";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useNotice } from "../hooks/use-notice";
import { money, serverMessage } from "../lib/admin";
import { DateRangePicker } from "./date-range";
import {
  reducedValue,
  saleLabel,
  saleSummary,
  tierRows,
  type ReducedKind,
  type TierDraft,
  type VariantDiscount,
} from "../lib/product-discounts";
import { isDefaultVariant, type SellerVariant } from "../lib/product-edit";

const ALL = "__all__";
/** Lengths most sales have; any other is chosen in the calendar. */
const DURATIONS = [3, 7, 15, 30];
const inDays = (days: number) => havanaDay(new Date(Date.now() + days * 86_400_000));
const emptyTiers = (): TierDraft[] => [{ units: "", value: "" }];

/**
 * «Rebaja» and «Por cantidad» of a product (AG-225), closed until needed. Each one is saved on its
 * own and applies at once, like the price: AgeStyles does not review it.
 */
export function ProductDiscounts({
  productId,
  loaded,
  variants,
  canSell,
  onChanged,
}: {
  productId: string;
  /** Already read with the sheet; without them it asks for its own. */
  loaded?: VariantDiscount[];
  variants: SellerVariant[];
  canSell: boolean;
  onChanged: (discounts: VariantDiscount[]) => void;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { request } = useBusiness();
  const path = `/vendor/agestyles/products/${productId}/discounts`;
  const [rows, setRows] = useState<VariantDiscount[] | null>(loaded ?? null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<"sale" | "tiers" | null>(null);
  const [target, setTarget] = useState(ALL);
  const [kind, setKind] = useState<ReducedKind>("percent");
  const [value, setValue] = useState("");
  const [startsOn, setStartsOn] = useState("");
  const [endsOn, setEndsOn] = useState(() => inDays(7));
  const [otherDates, setOtherDates] = useState(false);
  /** Null until touched: then a sale that is changed keeps what it had. */
  const [showEnd, setShowEnd] = useState<boolean | null>(null);
  const [tierKind, setTierKind] = useState<ReducedKind>("amount");
  const [tiers, setTiers] = useState<TierDraft[]>(emptyTiers);
  const [error, setError] = useState("");
  const [notice, setNotice] = useNotice();
  const [saving, setSaving] = useState("");
  const submitting = useRef(false);

  const load = useCallback(() => {
    setFailed(false);
    request<{ discounts: VariantDiscount[] }>(path)
      .then(({ discounts }) => setRows(discounts))
      .catch(() => setFailed(true));
  }, [path, request]);
  useEffect(() => {
    if (loaded) setRows(loaded);
    else load();
  }, [load, loaded]);

  if (failed)
    return (
      <View style={styles.section}>
        <Text style={styles.hint}>No se pudieron consultar las rebajas.</Text>
        <Button title="Reintentar" variant="secondary" onPress={load} />
      </View>
    );
  if (!rows?.length) return null;

  const nameOf = (id: string) => {
    const variant = variants.find((row) => row.id === id);
    return !variant || isDefaultVariant(variant) ? "Variante única" : (variant.title ?? "");
  };
  const chosen = target === ALL ? rows : rows.filter((row) => row.variant_id === target);
  const ids = chosen.map((row) => row.variant_id);
  const reduced = chosen.filter((row) => row.sale);
  const endShown = showEnd ?? !reduced.some((row) => row.sale!.hide_end);
  const withTiers = rows.filter((row) => row.tiers.length);

  /** The saved quantities of one variant are what its fields start from. */
  function fillTiers(next: string) {
    const saved = (next === ALL ? rows![0] : rows!.find((row) => row.variant_id === next))?.tiers;
    setTierKind("amount");
    setTiers(
      saved?.length
        ? saved.map((tier) => ({
            units: String(tier.min_quantity),
            value: String(tier.amount).replace(".", ","),
          }))
        : emptyTiers(),
    );
  }

  async function send(name: string, body: Record<string, unknown>, done: string) {
    if (submitting.current) return;
    submitting.current = true;
    setSaving(name);
    setError("");
    try {
      const { discounts } = await request<{ discounts: VariantDiscount[] }>(path, "POST", {
        variant_ids: ids,
        ...body,
      });
      setRows(discounts);
      setNotice(done);
      onChanged(discounts);
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo guardar. Revisa los datos e inténtalo de nuevo."));
    } finally {
      submitting.current = false;
      setSaving("");
    }
  }

  function saveSale() {
    const typed = reducedValue(kind, value);
    if (!typed)
      return setError(
        kind === "percent" ? "Escribe el porcentaje de rebaja." : "Escribe el precio rebajado.",
      );
    if (!endsOn.trim()) return setError("Elige cuánto dura la rebaja.");
    void send(
      "sale",
      {
        action: "sale",
        ...typed,
        ...(startsOn.trim() ? { starts_on: startsOn.trim() } : {}),
        ends_on: endsOn.trim(),
        ...(endShown ? {} : { hide_end: true }),
      },
      "Rebaja guardada.",
    );
  }

  function saveTiers() {
    const list = tierRows(tierKind, tiers);
    if (!list) return setError("Completa las unidades y el precio de cada cantidad.");
    if (!list.length) return setError("Escribe al menos una cantidad.");
    void send("tiers", { action: "tiers", tiers: list }, "Precios por cantidad guardados.");
  }

  const input = (
    label: string,
    text: string,
    onChange: (text: string) => void,
    options: { keyboard?: "decimal-pad" | "number-pad"; placeholder?: string } = {},
  ) => (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={text}
        onChangeText={(next) => {
          setError("");
          onChange(next);
        }}
        editable={!saving}
        keyboardType={options.keyboard ?? "default"}
        placeholder={options.placeholder}
        placeholderTextColor={theme.placeholderText}
        style={styles.input}
      />
    </View>
  );
  const kinds = (current: ReducedKind, change: (kind: ReducedKind) => void) => (
    <PillGroup
      accessibilityLabel="Tipo de descuento"
      value={current}
      onChange={change}
      options={[
        { value: "percent", label: "Porcentaje" },
        { value: "amount", label: "Precio en USD" },
      ]}
    />
  );
  const picker =
    rows.length > 1 ? (
      <View style={styles.field}>
        <Text style={styles.label}>Variantes</Text>
        <PillGroup
          accessibilityLabel="Variantes"
          value={target}
          onChange={(next) => {
            setTarget(next);
            setShowEnd(null);
            setError("");
            if (open === "tiers") fillTiers(next);
          }}
          options={[
            { value: ALL, label: "Todas" },
            ...rows.map((row) => ({ value: row.variant_id, label: nameOf(row.variant_id) })),
          ]}
        />
      </View>
    ) : null;
  const problem = error ? (
    <Text accessibilityRole="alert" style={styles.error}>
      {error}
    </Text>
  ) : null;
  const toggle = (block: "sale" | "tiers") => {
    setError("");
    setNotice("");
    if (block === "tiers" && open !== "tiers") fillTiers(target);
    setOpen(open === block ? null : block);
  };

  return (
    <>
      <Block
        title="Rebaja"
        summary={saleSummary(rows)}
        open={open === "sale"}
        onToggle={() => toggle("sale")}
      >
        {picker}
        {reduced.map((row) => (
          <Text key={row.variant_id} style={styles.text}>
            {rows.length > 1 ? `${nameOf(row.variant_id)}: ` : ""}
            {money(row.sale!.amount)} en lugar de {money(Math.min(row.price, row.sale!.before))}.{" "}
            {row.sale!.amount < row.price
              ? `${saleLabel(row.sale!)}${row.sale!.hide_end ? ", sin enseñar la fecha" : ""}.`
              : "No se aplica: el precio normal ya es menor."}
          </Text>
        ))}
        {canSell ? (
          <>
            {kinds(kind, (next) => {
              setKind(next);
              setValue("");
            })}
            {input(
              kind === "percent" ? "Rebaja (%)" : "Precio rebajado (USD)",
              value,
              setValue,
              kind === "percent"
                ? { keyboard: "number-pad", placeholder: "20" }
                : { keyboard: "decimal-pad", placeholder: "0,00" },
            )}
            <View style={styles.field}>
              <Text style={styles.label}>Cuánto dura</Text>
              <PillGroup
                accessibilityLabel="Cuánto dura la rebaja"
                wrap
                value={otherDates ? "other" : endsOn}
                onChange={(next) => {
                  setOtherDates(next === "other");
                  if (next === "other") return;
                  setStartsOn("");
                  setEndsOn(next);
                }}
                options={[
                  ...DURATIONS.map((days) => ({ value: inDays(days), label: `${days} días` })),
                  { value: "other", label: "Otras fechas" },
                ]}
              />
            </View>
            {otherDates ? (
              <>
                <DateRangePicker
                  value={{ from: startsOn, to: endsOn }}
                  onChange={({ from, to }) => {
                    setError("");
                    setStartsOn(from);
                    setEndsOn(to);
                  }}
                />
                {startsOn ? null : (
                  <Text style={styles.hint}>Sin fecha de inicio, la rebaja empieza hoy.</Text>
                )}
              </>
            ) : null}
            <View style={styles.switchRow}>
              <View style={styles.headerText}>
                <Text style={styles.label}>Enseñar cuándo termina</Text>
                <Text style={styles.hint}>
                  {endShown
                    ? "El comprador ve hasta qué día dura la rebaja."
                    : "El comprador ve la rebaja, pero no hasta qué día dura."}
                </Text>
              </View>
              <AppSwitch
                accessibilityLabel="Enseñar cuándo termina"
                value={endShown}
                onValueChange={setShowEnd}
                disabled={!!saving}
              />
            </View>
            <Text style={styles.hint}>
              Dura hasta el final de ese día en La Habana, {MAX_SALE_DAYS} días como máximo, y
              termina sola. La Tienda enseña tachado tu precio normal. Los cupones descuentan sobre
              el precio rebajado.
            </Text>
            {problem}
            <Button
              title={reduced.length ? "Cambiar la rebaja" : "Rebajar"}
              loading={saving === "sale"}
              disabled={!!saving}
              onPress={saveSale}
            />
            {reduced.length ? (
              <Button
                title="Terminar la rebaja ahora"
                variant="secondary"
                loading={saving === "end"}
                disabled={!!saving}
                onPress={() => void send("end", { action: "end_sale" }, "Rebaja terminada.")}
              />
            ) : null}
          </>
        ) : null}
      </Block>
      <Block
        title="Por cantidad"
        summary={
          !withTiers.length
            ? "Sin precios por cantidad"
            : withTiers.length === rows.length
              ? `Desde ${Math.min(...withTiers.map((row) => row.tiers[0].min_quantity))} unidades`
              : `En ${withTiers.length} de ${rows.length} variantes`
        }
        open={open === "tiers"}
        onToggle={() => toggle("tiers")}
      >
        {picker}
        {canSell ? (
          <>
            {kinds(tierKind, (next) => {
              setTierKind(next);
              setTiers((all) => all.map((tier) => ({ ...tier, value: "" })));
            })}
            {tiers.map((tier, index) => {
              const change = (patch: Partial<TierDraft>) =>
                setTiers((all) =>
                  all.map((row, at) => (at === index ? { ...row, ...patch } : row)),
                );
              return (
                <View key={index} style={styles.tier}>
                  <View style={styles.tierField}>
                    {input("Desde (unidades)", tier.units, (units) => change({ units }), {
                      keyboard: "number-pad",
                      placeholder: "10",
                    })}
                  </View>
                  <View style={styles.tierField}>
                    {input(
                      tierKind === "percent" ? "Rebaja (%)" : "Cada una (USD)",
                      tier.value,
                      (next) => change({ value: next }),
                      {
                        keyboard: "decimal-pad",
                        placeholder: tierKind === "percent" ? "10" : "0,00",
                      },
                    )}
                  </View>
                </View>
              );
            })}
            {tiers.length < MAX_TIERS ? (
              <Pressable
                accessibilityRole="button"
                disabled={!!saving}
                onPress={() => setTiers((all) => [...all, ...emptyTiers()])}
                style={styles.add}
              >
                <Icon name="plus" size={18} color={theme.action} />
                <Text style={styles.link}>Añadir otra cantidad</Text>
              </Pressable>
            ) : null}
            <Text style={styles.hint}>
              Si también hay una rebaja, el comprador paga el precio más bajo de los dos.
            </Text>
            {problem}
            <Button
              title="Guardar precios por cantidad"
              loading={saving === "tiers"}
              disabled={!!saving}
              onPress={saveTiers}
            />
            {chosen.some((row) => row.tiers.length) ? (
              <Button
                title="Quitar los precios por cantidad"
                variant="secondary"
                loading={saving === "clear"}
                disabled={!!saving}
                onPress={() => {
                  setTiers(emptyTiers());
                  void send(
                    "clear",
                    { action: "tiers", tiers: [] },
                    "Precios por cantidad quitados.",
                  );
                }}
              />
            ) : null}
          </>
        ) : (
          chosen.flatMap((row) =>
            row.tiers.map((tier) => (
              <Text key={`${row.variant_id}-${tier.min_quantity}`} style={styles.text}>
                {rows.length > 1 ? `${nameOf(row.variant_id)}: ` : ""}
                Desde {tier.min_quantity} unidades, {money(tier.amount)} cada una.
              </Text>
            )),
          )
        )}
      </Block>
      {notice ? (
        <Text accessibilityRole="alert" style={styles.hint}>
          {notice}
        </Text>
      ) : null}
    </>
  );
}

/** A block of the sheet that stays closed, saying what it holds, until it is pressed. */
function Block({
  title,
  summary,
  open,
  onToggle,
  children,
}: {
  title: string;
  summary: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  return (
    <View style={styles.section}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${title}. ${summary}`}
        accessibilityState={{ expanded: open }}
        onPress={onToggle}
        style={styles.header}
      >
        <View style={styles.headerText}>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.hint}>{summary}</Text>
        </View>
        <Icon name={open ? "chevronUp" : "chevronDown"} size={20} color={theme.muted} />
      </Pressable>
      {open ? children : null}
    </View>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    section: {
      gap: 12,
      paddingTop: 14,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.border,
    },
    header: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 12 },
    headerText: { flex: 1, gap: 2 },
    title: { color: theme.text, fontSize: 17, fontWeight: "700" },
    text: { color: theme.text, fontSize: 14, lineHeight: 20 },
    hint: { color: theme.muted, fontSize: 13, lineHeight: 19 },
    error: { color: theme.error, fontSize: 14, lineHeight: 20 },
    field: { gap: 6 },
    label: { color: theme.text, fontSize: 14, fontWeight: "600" },
    input: theme.field,
    switchRow: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 12 },
    // Side by side, or one under the other with large text on a narrow phone.
    tier: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
    tierField: { flexGrow: 1, flexBasis: 130 },
    add: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6 },
    link: { color: theme.action, fontSize: 14, fontWeight: "600" },
  });
