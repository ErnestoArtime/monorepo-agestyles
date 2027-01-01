import { Icon } from "@agestyles/icons";
import { BottomSheet, Button, SearchField } from "@agestyles/ui-native";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useAdmin } from "../context/admin-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { SELLER_STATUS } from "../lib/admin";

type Store = { id: string; name: string; status?: string };
const plain = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const SHOWN = 40;

/**
 * Chooses one store, or all of them, for the administration's lists (AG-254). With `required` it is
 * the field of a form, which needs one: until then it asks for it, and «todas» is not a choice.
 */
export function StoreFilter({
  value,
  onChange,
  required = false,
}: {
  value: string;
  onChange: (id: string) => void;
  required?: boolean;
}) {
  const theme = useBusinessTheme();
  const { adminRequest } = useAdmin();
  const [stores, setStores] = useState<Store[]>([]);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  useEffect(() => {
    let active = true;
    adminRequest<{ sellers: Store[] }>("/admin/sellers?limit=1000&fields=id,name,status&order=name")
      .then(({ sellers }) => active && setStores(sellers ?? []))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [adminRequest]);
  const chosen = stores.find(({ id }) => id === value);
  const search = plain(query.trim());
  const found = stores.filter(({ name }) => !search || plain(name).includes(search));
  const choose = (id: string) => {
    onChange(id);
    setOpen(false);
    setQuery("");
  };
  const none = required ? "Elegir tienda" : "Todas las tiendas";
  return (
    <View style={styles.row}>
      <Button
        title={value ? (chosen?.name ?? "Una tienda") : none}
        icon="store"
        variant="secondary"
        accessibilityLabel={
          value || !required
            ? `Tienda: ${value ? (chosen?.name ?? "una") : "todas"}. Cambiar`
            : none
        }
        onPress={() => setOpen(true)}
      />
      {value && !required ? (
        <Button title="Ver todas" variant="secondary" onPress={() => choose("")} />
      ) : null}
      <BottomSheet visible={open} onClose={() => setOpen(false)} title="Elegir tienda">
        <SearchField value={query} onChangeText={setQuery} placeholder="Buscar tienda" />
        <View>
          {[...(required ? [] : [{ id: "", name: none } as Store]), ...found.slice(0, SHOWN)].map(
            (store) => (
              <Pressable
                key={store.id || "all"}
                accessibilityRole="radio"
                accessibilityState={{ checked: store.id === value }}
                onPress={() => choose(store.id)}
                style={({ pressed }) => [
                  styles.option,
                  { borderBottomColor: theme.border },
                  pressed && { backgroundColor: theme.quietSurface },
                ]}
              >
                <View style={styles.copy}>
                  <Text style={[styles.name, { color: theme.text }]}>{store.name}</Text>
                  {store.status && store.status !== "open" ? (
                    <Text style={{ color: theme.muted }}>
                      {SELLER_STATUS[store.status]?.label ?? ""}
                    </Text>
                  ) : null}
                </View>
                {store.id === value ? <Icon name="check" size={20} color={theme.action} /> : null}
              </Pressable>
            ),
          )}
          {found.length > SHOWN ? (
            <Text style={[styles.more, { color: theme.muted }]}>
              Hay {found.length - SHOWN} más: escribe parte del nombre.
            </Text>
          ) : null}
        </View>
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  option: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  copy: { flex: 1 },
  name: { fontSize: 16 },
  more: { paddingVertical: 12 },
});
