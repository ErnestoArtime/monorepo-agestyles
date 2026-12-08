import { Stack } from "expo-router";
import { AdminGate } from "../../components/admin-gate";
import { useBusinessTheme } from "../../hooks/use-business-theme";

/** Marketplace administration (AG-32): users, stores, orders and products under review. */
export default function AdminLayout() {
  const theme = useBusinessTheme();
  return (
    <AdminGate>
      <Stack
        screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.background } }}
      />
    </AdminGate>
  );
}
