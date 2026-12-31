import { DeviceGate } from "../components/device-gate";
import { BusinessHeader } from "../components/business-header";
import { ConnectionNotice } from "../components/connection-notice";
import { UpdateNotice } from "@agestyles/app-updates";
import { ThemePreferenceProvider } from "@agestyles/buyer-experience/context/theme-preference";
import { Stack, usePathname, useRouter } from "expo-router";
import { useEffect } from "react";
import { View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { StatusBar } from "expo-status-bar";
import { configurePushStorage } from "@agestyles/features-notifications";
import { MobileMenuProvider } from "../components/mobile-menu";
import { AdminNav } from "../components/admin-nav";
import { NotificationsShell } from "../components/notifications-shell";
import { WebSidebar } from "../components/web-sidebar";
import { AdminProvider, useAdmin } from "../context/admin-context";
import { BusinessProvider, useBusiness } from "../context/business-context";
import { SalesQueueProvider } from "../context/sales-queue";
import { useResponsive } from "../hooks/use-responsive";
import { useBusinessTheme } from "../hooks/use-business-theme";
import {
  DialogProvider,
  KeyboardArea,
  useReducedMotion,
  ToastProvider,
  UiThemeProvider,
  useWebTooltips,
} from "@agestyles/ui-native";

import * as SecureStore from "expo-secure-store";

configurePushStorage(SecureStore);

const AUTH_PATHS = [
  "/forgot-password",
  "/reset-password",
  "/aceptar-invitacion",
  "/aceptar-equipo",
  "/alta-negocio",
];
/** What can be opened without a session: the entry, the account pages and the Tienda. */
/** Finishing the orders of a suspended store needs a session, but no open store (AG-253). */
const isPublicPath = (path: string) =>
  path === "" ||
  path === "/" ||
  [...AUTH_PATHS, "/entrada", "/tienda", "/closing-orders"].some(
    (open) => path === open || path.startsWith(`${open}/`),
  );

/** Wide browsers with a store selected get a fixed side menu next to the pages (web layout). */
function Shell() {
  const reduced = useReducedMotion();
  const theme = useBusinessTheme();
  const { ready, seller } = useBusiness();
  const { admin, adminReady } = useAdmin();
  const router = useRouter();
  const { isWideWeb } = useResponsive();
  const pathname = usePathname();

  // A link or a notice opened without a session, or a session that ended with the app open: the
  // way in instead of a page that cannot load anything (AG-196).
  const lost = ready && adminReady && !seller && !admin && !isPublicPath(pathname);
  useEffect(() => {
    if (lost) router.replace("/entrada");
  }, [lost, router]);

  // Phones and narrow browsers: every page after sign-in gets the app header (menu button,
  // title, bell). The pages that are not part of the managed area (sign-in, recovery, the
  // shared Tienda, tabs which bring their own header) opt out below.
  const signedIn = !!seller || !!admin;
  const appHeader = !isWideWeb && signedIn;
  const stack = (
    <Stack
      screenOptions={{
        ...(reduced ? { animation: "none" as const } : {}),
        headerShown: appHeader,
        header: ({ options }) => <BusinessHeader title={options.title} back />,
        contentStyle: { backgroundColor: theme.background },
      }}
    >
      {/* The tabs, the shared Tienda and the entry screen draw their own header. */}
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="tienda" options={{ headerShown: false }} />
      <Stack.Screen name="(buyer)" options={{ headerShown: false }} />
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="entrada" options={{ headerShown: false }} />
      <Stack.Screen name="aceptar-equipo" options={{ headerShown: false }} />
      <Stack.Screen name="forgot-password" options={{ headerShown: false }} />
      <Stack.Screen name="reset-password" options={{ headerShown: false }} />
      <Stack.Screen name="aceptar-invitacion" options={{ headerShown: false }} />
      <Stack.Screen name="alta-negocio" options={{ headerShown: false }} />
      {/* Page names for the phone header (Spanish; the route names are not user-facing). */}
      <Stack.Screen name="pos" options={{ title: "Punto de venta" }} />
      <Stack.Screen name="analytics" options={{ title: "Análisis" }} />
      <Stack.Screen name="catalog-import" options={{ title: "Importar catálogo" }} />
      <Stack.Screen name="catalog-request" options={{ title: "Trae tu catálogo" }} />
      <Stack.Screen name="category-requests" options={{ title: "Solicitar categoría" }} />
      <Stack.Screen name="commissions" options={{ title: "Comisiones" }} />
      <Stack.Screen name="purchases" options={{ title: "Compras y proveedores" }} />
      <Stack.Screen name="store-reviews" options={{ title: "Opiniones" }} />
      <Stack.Screen name="store-customers" options={{ title: "Clientes" }} />
      <Stack.Screen name="store-customer" options={{ title: "Cliente" }} />
      <Stack.Screen name="store-restock" options={{ title: "Agotados y reposición" }} />
      <Stack.Screen name="movements" options={{ title: "Movimientos" }} />
      <Stack.Screen name="product-new" options={{ title: "Nuevo producto" }} />
      <Stack.Screen name="product-photos" options={{ title: "Productos desde fotos" }} />
      <Stack.Screen name="store-home" options={{ title: "Portada" }} />
      <Stack.Screen name="store-info" options={{ title: "Información de la tienda" }} />
      <Stack.Screen name="store-delivery" options={{ title: "Entrega y recogida" }} />
      <Stack.Screen name="store-payment" options={{ title: "Cómo te pagan" }} />
      <Stack.Screen name="store-size-guides" options={{ title: "Guía de tallas" }} />
      <Stack.Screen name="store-closure" options={{ title: "Vacaciones y cierre" }} />
      <Stack.Screen name="store-setup" options={{ title: "Primeros pasos" }} />
      <Stack.Screen name="store-profile" options={{ title: "Nombre, logo y descripción" }} />
      <Stack.Screen name="store-sections" options={{ title: "Secciones" }} />
      <Stack.Screen name="store-template" options={{ title: "Diseño" }} />
      <Stack.Screen name="store-subdomain" options={{ title: "Dirección web" }} />
      <Stack.Screen name="closing-orders" options={{ title: "Pedidos por terminar" }} />
      <Stack.Screen name="my-plan" options={{ title: "Mi plan" }} />
      <Stack.Screen name="agent-sale" options={{ title: "Nuevo pedido manual" }} />
      <Stack.Screen name="manual-sale" options={{ title: "Venta manual" }} />
      <Stack.Screen name="pending-sales" options={{ title: "Ventas por enviar" }} />
      <Stack.Screen name="notifications" options={{ title: "Notificaciones" }} />
      <Stack.Screen name="my-account" options={{ title: "Mi cuenta" }} />
      <Stack.Screen name="settings" options={{ title: "Ajustes de la app" }} />
      <Stack.Screen name="notification-preferences" options={{ title: "Preferencias de avisos" }} />
      <Stack.Screen
        name="admin"
        options={{
          title: "Administración",
          header: appHeader && admin ? () => <AdminNav /> : undefined,
        }}
      />
    </Stack>
  );
  // The shared Tienda (/tienda) brings its own navigation and a «Mi negocio» way back.
  const inStore = pathname === "/tienda" || pathname.startsWith("/tienda/");
  // On the entry screen («/» before a store is chosen) the menu waits: while signing in or
  // choosing a store, a menu next to the form looked half loaded and invited to leave it.
  const choosing = !seller && ["/", "", "/entrada"].includes(pathname);
  const sidebar =
    isWideWeb &&
    (!!seller || !!admin) &&
    !choosing &&
    !inStore &&
    !AUTH_PATHS.some((path) => pathname.startsWith(path));
  // The same tree with or without the menu, so the navigator is never remounted.
  // The administration's bar is dark in both themes, so the clock above it is light.
  const darkBar = appHeader && !!admin && pathname.startsWith("/admin");
  return (
    <View style={{ flex: 1, flexDirection: "row", backgroundColor: theme.background }}>
      <StatusBar style={darkBar ? "light" : theme.statusBarStyle} />
      {sidebar ? <WebSidebar /> : null}
      <View style={{ flex: 1 }}>
        {stack}
        <ConnectionNotice />
      </View>
    </View>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemePreferenceProvider>
        <App />
      </ThemePreferenceProvider>
    </GestureHandlerRootView>
  );
}

function App() {
  const theme = useBusinessTheme();
  // Web: hover captions from each control's accessible label (icon buttons, collapsed menu…).
  useWebTooltips();

  return (
    <UiThemeProvider scheme={theme.scheme}>
      <ToastProvider bottomOffset={76}>
        <DialogProvider>
          <DeviceGate>
            <AdminProvider>
              <BusinessProvider>
                <SalesQueueProvider>
                  <NotificationsShell>
                    <MobileMenuProvider>
                      <KeyboardArea>
                        <Shell />
                      </KeyboardArea>
                      <UpdateNotice app="business" />
                    </MobileMenuProvider>
                  </NotificationsShell>
                </SalesQueueProvider>
              </BusinessProvider>
            </AdminProvider>
          </DeviceGate>
        </DialogProvider>
      </ToastProvider>
    </UiThemeProvider>
  );
}
