import { useReducedMotion } from "@agestyles/ui-native";
import { Stack } from "expo-router";
import { AdminGate } from "../../components/admin-gate";
import { useBusinessTheme } from "../../hooks/use-business-theme";

/** Marketplace administration (AG-32): users, stores, orders and products under review. */
export default function AdminLayout() {
  const reduced = useReducedMotion();
  const theme = useBusinessTheme();
  return (
    <AdminGate>
      <Stack
        screenOptions={{
          ...(reduced ? { animation: "none" as const } : {}),
          headerShown: false,
          contentStyle: { backgroundColor: theme.background },
        }}
      />
    </AdminGate>
  );
}
