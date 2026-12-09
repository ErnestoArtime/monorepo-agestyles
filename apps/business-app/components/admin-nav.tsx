import { Icon } from "@agestyles/icons";
import { NotificationBell } from "@agestyles/features-notifications";
import { BottomSheet } from "@agestyles/ui-native";
import { usePathname, useRouter, type Href } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { MenuButton } from "./mobile-menu";

const GROUPS = [
  {
    label: "Operación",
    sections: [
      { path: "/admin/resumen", title: "Resumen del marketplace" },
      { path: "/admin/avisos", title: "Avisos de Administración" },
      { path: "/admin/pedidos", title: "Pedidos del marketplace" },
      { path: "/admin/revision", title: "Productos en revisión" },
    ],
  },
  {
    label: "Tiendas y catálogo",
    sections: [
      { path: "/admin/tiendas", title: "Tiendas del marketplace" },
      { path: "/admin/usuarios", title: "Usuarios" },
      { path: "/admin/planes", title: "Planes" },
      { path: "/admin/portada", title: "Portada de la Tienda" },
      { path: "/admin/codificadores", title: "Codificadores" },
      { path: "/admin/categorias", title: "Solicitudes de categoría" },
    ],
  },
  {
    label: "Configuración",
    sections: [
      { path: "/admin/entregas", title: "Entregas" },
      { path: "/admin/moneda", title: "Moneda" },
      { path: "/admin/subdominios", title: "Direcciones web" },
      { path: "/admin/mantenimiento", title: "Mantenimiento" },
    ],
  },
] as const;

export function AdminNav() {
  const theme = useBusinessTheme();
  const router = useRouter();
  const pathname = usePathname();
  const { seller } = useBusiness();
  const [open, setOpen] = useState(false);
  const activePath =
    pathname === "/admin"
      ? "/admin/resumen"
      : pathname === "/admin/tienda-info"
        ? "/admin/tiendas"
        : pathname;
  const title =
    pathname === "/admin/tienda-info"
      ? "Información de la tienda"
      : (GROUPS.flatMap((group) => [...group.sections]).find(
          (section) => section.path === activePath,
        )?.title ?? "Administración");

  return (
    <SafeAreaView edges={["top"]} style={{ backgroundColor: theme.surface }}>
      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <MenuButton />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${title}. Secciones de Administración`}
          accessibilityState={{ expanded: open }}
          onPress={() => setOpen(true)}
          style={styles.sectionTrigger}
        >
          <Text style={[styles.title, { color: theme.text }]}>{title}</Text>
          <Icon name="chevronDown" size={18} color={theme.action} />
        </Pressable>
        <NotificationBell onPress={() => router.push("/notifications")} />
      </View>
      <BottomSheet visible={open} onClose={() => setOpen(false)} title="Administración">
        {GROUPS.map((group) => (
          <View key={group.label}>
            <Text accessibilityRole="header" style={[styles.groupTitle, { color: theme.muted }]}>
              {group.label}
            </Text>
            {group.sections.map((section) => {
              const selected = section.path === activePath;
              return (
                <Pressable
                  key={section.path}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => {
                    setOpen(false);
                    if (section.path !== pathname) router.push(section.path as Href);
                  }}
                  style={({ pressed }) => [
                    styles.item,
                    (selected || pressed) && { backgroundColor: theme.selectedSurface },
                  ]}
                >
                  <Text style={[styles.itemTitle, { color: theme.text }]}>{section.title}</Text>
                  {selected ? <Icon name="check" size={18} color={theme.action} /> : null}
                </Pressable>
              );
            })}
          </View>
        ))}
        {seller ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setOpen(false);
              router.replace("/(tabs)");
            }}
            style={styles.item}
          >
            <Text style={[styles.itemTitle, { color: theme.action }]}>Volver a Mi negocio</Text>
          </Pressable>
        ) : null}
      </BottomSheet>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  sectionTrigger: {
    flex: 1,
    minHeight: 48,
    paddingHorizontal: 8,
    paddingVertical: 4,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  title: { flexShrink: 1, fontSize: 17, fontWeight: "600" },
  groupTitle: { fontSize: 13, fontWeight: "600", marginHorizontal: 12, marginBottom: 4 },
  item: {
    minHeight: 48,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  itemTitle: { fontSize: 16, flex: 1 },
});
