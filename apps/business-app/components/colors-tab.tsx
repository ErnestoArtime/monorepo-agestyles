import { AppSwitch, BottomSheet, Button, useDialog } from "@agestyles/ui-native";
import { Icon } from "@agestyles/icons";
import { useRef, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useAdmin } from "../context/admin-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useDiscard } from "../hooks/use-discard";
import { useResponsive } from "../hooks/use-responsive";
import {
  handleFrom,
  movedIds,
  sortedValues,
  usedText,
  type Attribute,
  type AttributeValue,
} from "../lib/codifiers";
import { Action, askRemoval, Position, RenameField } from "./codifier-actions";
import { Section } from "./operation-list";

/** Set by the server when the usual colours are written in the list (`color-rules`). */
const READY = "agestyles_colors_ready";

/** The colours every store chooses from: order, name and which are offered (AG-254). */
export function ColorsTab({
  attribute,
  onDone,
  onFail,
}: {
  attribute: Attribute | null;
  onDone: (notice: string) => Promise<void>;
  onFail: (cause: unknown, fallback: string) => void;
}) {
  const theme = useBusinessTheme();
  const { adminRequest } = useAdmin();
  const dialog = useDialog();
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [chosen, setChosen] = useState<string | null>(null);
  const [used, setUsed] = useState<number | null>(null);
  const discard = useDiscard();
  const { isWideWeb } = useResponsive();
  const renamed = useRef(false);

  async function run(work: () => Promise<unknown>, notice: string, failure: string, keep = false) {
    if (busy) return;
    setBusy(true);
    try {
      await work();
      if (!keep) setChosen(null);
      await onDone(notice);
    } catch (cause) {
      onFail(cause, failure);
    } finally {
      setBusy(false);
    }
  }

  if (!attribute?.metadata?.[READY])
    return (
      <Section title="Colores">
        <View style={styles.pad}>
          <Text style={[styles.text, { color: theme.muted }]}>
            Las tiendas ya eligen entre los colores habituales. Prepara la lista para ordenarlos,
            cambiarles el nombre, dejar de ofrecer alguno o añadir otros.
          </Text>
          <Button
            title="Preparar la lista de colores"
            loading={busy}
            style={isWideWeb && styles.start}
            onPress={() =>
              void run(
                () => adminRequest("/admin/agestyles/codifiers/colors", "POST", {}),
                "Lista de colores preparada.",
                "No se pudo preparar la lista de colores.",
              )
            }
          />
        </View>
      </Section>
    );

  const list = attribute;
  const colors = sortedValues(list);
  const color = colors.find(({ id }) => id === chosen) ?? null;
  const own = `/admin/agestyles/codifiers/attributes/${list.id}`;

  async function open(value: AttributeValue) {
    setChosen(value.id);
    setUsed(null);
    try {
      const usage = await adminRequest<{ values: Record<string, number> }>(own);
      setUsed(usage.values[value.id] ?? 0);
    } catch (cause) {
      setChosen(null);
      onFail(cause, "No se pudo comprobar qué productos lo usan.");
    }
  }

  async function add() {
    const clean = name.trim().replace(/\s+/g, " ");
    if (!clean) return;
    if (colors.some((value) => handleFrom(value.name) === handleFrom(clean)))
      return void dialog.notify({
        title: "Ese color ya está en la lista",
        message: `Búscalo como «${clean}». Si no se ofrece, puedes volver a activarlo.`,
      });
    await run(
      () =>
        adminRequest(`/admin/product-attributes/${list.id}/values`, "POST", {
          values: [
            ...colors.map(({ id }) => ({ id })),
            { name: clean, rank: Math.max(-1, ...colors.map(({ rank }) => rank ?? 0)) + 1 },
          ],
        }),
      `«${clean}» añadido.`,
      "No se pudo añadir el color.",
    );
    setName("");
  }

  async function toggle(value: AttributeValue, confirmed = false) {
    const offered = value.is_active !== false;
    if (
      offered &&
      !confirmed &&
      !(await dialog.confirm({
        tone: "warning",
        icon: "eyeOff",
        title: `¿Dejar de ofrecer «${value.name}»?`,
        message:
          "Las tiendas no podrán elegirlo en productos nuevos. Los que ya lo usan lo conservan.",
        confirmLabel: "Dejar de ofrecerlo",
      }))
    )
      return;
    await run(
      () =>
        adminRequest(`/admin/product-attributes/${list.id}/values/${value.id}`, "POST", {
          is_active: !offered,
        }),
      offered ? `«${value.name}» deja de ofrecerse.` : `«${value.name}» se vuelve a ofrecer.`,
      "No se pudo cambiar el color.",
    );
  }

  async function remove(value: AttributeValue) {
    const answer = await askRemoval(dialog, {
      name: value.name,
      count: used ?? 0,
      article: "lo",
      active: value.is_active !== false,
    });
    if (answer === "deactivate") await toggle(value, true);
    if (answer === "delete")
      await run(
        () => adminRequest(`${own}/values/${value.id}`, "DELETE"),
        `«${value.name}» eliminado.`,
        "No se pudo eliminar el color.",
      );
  }

  return (
    <>
      <View style={styles.add}>
        <TextInput
          value={name}
          maxLength={30}
          onChangeText={setName}
          onSubmitEditing={() => void add()}
          placeholder="Otro color"
          placeholderTextColor={theme.muted}
          accessibilityLabel="Nombre del color nuevo"
          returnKeyType="done"
          style={[theme.field, styles.grow]}
        />
        <Button
          title="Añadir"
          icon="plus"
          disabled={!name.trim() || busy}
          onPress={() => void add()}
        />
      </View>
      <Section title={`Colores (${colors.length})`}>
        {colors.map((value) => (
          <View key={value.id} style={[styles.row, { borderBottomColor: theme.border }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${value.name}: cambiar el nombre, el orden o eliminar`}
              onPress={() => void open(value)}
              style={({ pressed }) => [styles.name, pressed && { opacity: 0.6 }]}
            >
              <Text
                style={[
                  styles.title,
                  { color: value.is_active === false ? theme.muted : theme.text },
                ]}
              >
                {value.name}
              </Text>
              <Icon name="more" size={20} color={theme.muted} />
            </Pressable>
            <AppSwitch
              value={value.is_active !== false}
              onValueChange={() => void toggle(value)}
              accessibilityLabel={`Ofrecer el color ${value.name}`}
            />
          </View>
        ))}
      </Section>
      <BottomSheet
        visible={!!color}
        onClose={() => void discard(renamed.current, () => setChosen(null))}
        title={color?.name}
      >
        {color ? (
          <>
            <Text style={[styles.text, { color: theme.muted }]}>
              {used === null
                ? "Comprobando qué productos lo usan…"
                : used
                  ? `${usedText(used, "lo")}: su nombre no se puede cambiar.`
                  : `${usedText(0, "lo")}.`}
            </Text>
            {used === 0 ? (
              <RenameField
                key={color.id}
                name={color.name}
                busy={busy}
                written={renamed}
                onSave={(next) =>
                  void run(
                    () => adminRequest(`${own}/values/${color.id}`, "POST", { name: next }),
                    `«${color.name}» ahora se llama «${next}».`,
                    "No se pudo cambiar el nombre.",
                  )
                }
              />
            ) : null}
            <View>
              <Position
                index={colors.findIndex(({ id }) => id === color.id)}
                total={colors.length}
                busy={busy}
                onMove={(delta) => {
                  const ids = movedIds(colors, color.id, delta);
                  if (ids)
                    void run(
                      () =>
                        adminRequest("/admin/agestyles/codifiers/order", "POST", {
                          list: list.id,
                          ids,
                        }),
                      "Orden guardado.",
                      "No se pudo cambiar el orden.",
                      true,
                    );
                }}
              />
              <Action
                icon={color.is_active === false ? "eye" : "eyeOff"}
                label={color.is_active === false ? "Volver a ofrecerlo" : "Dejar de ofrecerlo"}
                onPress={() => void toggle(color)}
              />
              {used === null ? null : (
                <Action
                  icon="trash"
                  label="Eliminar color"
                  danger
                  onPress={() => void remove(color)}
                />
              )}
            </View>
          </>
        ) : null}
      </BottomSheet>
    </>
  );
}

const styles = StyleSheet.create({
  pad: { padding: 14, gap: 12 },
  text: { fontSize: 14, lineHeight: 20 },
  add: { flexDirection: "row", alignItems: "center", gap: 8 },
  grow: { flex: 1 },
  start: { alignSelf: "flex-start" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  name: {
    flex: 1,
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  title: { flexShrink: 1, fontSize: 15, fontWeight: "600" },
});
