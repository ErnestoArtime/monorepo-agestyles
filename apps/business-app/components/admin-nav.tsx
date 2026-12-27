import { Icon } from "@agestyles/icons";

import { BottomSheet } from "@agestyles/ui-native";
import { useGlobalSearchParams, usePathname, useRouter, type Href } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { ADMIN_BAR } from "../lib/admin-bar";
import { BusinessHeader } from "./business-header";

const GROUPS = [
  {
    label: "Operación",
    sections: [
      { icon: "chart", path: "/admin/resumen", title: "Resumen del marketplace" },
      { icon: "bell", path: "/admin/avisos", title: "Avisos de Administración" },
      { icon: "shoppingBag", path: "/admin/pedidos", title: "Pedidos del marketplace" },
      { icon: "boxes", path: "/admin/revision", title: "Productos en revisión" },
    ],
  },
  {
    label: "Tiendas y catálogo",
    sections: [
      { icon: "store", path: "/admin/tiendas", title: "Tiendas del marketplace" },
      { icon: "userCircle", path: "/admin/usuarios", title: "Usuarios" },
      { icon: "creditCard", path: "/admin/planes", title: "Planes" },
      { icon: "monitor", path: "/admin/portada", title: "Portada de la Tienda" },
      { icon: "list", path: "/admin/codificadores", title: "Codificadores" },
      { icon: "tag", path: "/admin/categorias", title: "Solicitudes de categoría" },
    ],
  },
  {
    label: "Configuración",
    sections: [
      { icon: "truck", path: "/admin/entregas", title: "Entregas" },
      { icon: "creditCard", path: "/admin/moneda", title: "Moneda" },
      { icon: "code", path: "/admin/subdominios", title: "Direcciones web" },
      { icon: "settings", path: "/admin/mantenimiento", title: "Mantenimiento" },
    ],
  },
] as const;

export function AdminNav() {
  const theme = useBusinessTheme();
  const router = useRouter();
  const pathname = usePathname();
  const { name } = useGlobalSearchParams<{ name?: string }>();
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
      ? name
        ? `Información · ${name}`
        : "Información de la tienda"
      : (GROUPS.flatMap((group) => [...group.sections]).find(
          (section) => section.path === activePath,
        )?.title ?? "Administración");

  return (
    <>
      <BusinessHeader zone="admin">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${title}. Secciones de Administración`}
          accessibilityState={{ expanded: open }}
          onPress={() => setOpen(true)}
          style={styles.sectionTrigger}
        >
          <Text style={[styles.title, { color: ADMIN_BAR.text }]}>{title}</Text>
          <Icon name="chevronDown" size={18} color={ADMIN_BAR.accent} />
        </Pressable>
      </BusinessHeader>
      <BottomSheet
        visible={open}
        onClose={() => setOpen(false)}
        title="Administración de AgeStyles"
      >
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
                    (selected || pressed) && { backgroundColor: theme.quietSurface },
                  ]}
                >
                  <Icon
                    name={section.icon}
                    size={19}
                    color={selected ? theme.action : theme.muted}
                  />
                  <Text
                    style={[
                      styles.itemTitle,
                      { color: theme.text, fontWeight: selected ? "700" : "500" },
                    ]}
                  >
                    {section.title}
                  </Text>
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
            <Icon name="store" size={19} color={theme.action} />
            <Text style={[styles.itemTitle, { color: theme.action }]}>Volver a {seller.name}</Text>
          </Pressable>
        ) : null}
      </BottomSheet>
    </>
  );
}

const styles = StyleSheet.create({
  sectionTrigger: {
    minHeight: 40,
    paddingVertical: 2,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  title: { flexShrink: 1, fontSize: 20, fontWeight: "600" },
  groupTitle: {
    fontSize: 13,
    fontWeight: "600",
    marginHorizontal: 12,
    marginTop: 10,
    marginBottom: 4,
  },
  item: {
    minHeight: 48,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  itemTitle: { fontSize: 16, flex: 1 },
});
