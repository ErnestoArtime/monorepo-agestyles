import { useColorScheme } from "../../../../hooks/use-color-scheme";
import { useResponsive } from "../../../../hooks/use-responsive";
import { webContentStyle, webPageHeaderOption } from "../../../../components/web-page-header";
import { DrawerActions } from "@react-navigation/native";
import { Stack, useNavigation } from "expo-router";
import React from "react";
import { TouchableOpacity, Platform } from "react-native";

import { IconSymbol } from "../../../../components/ui/icon-symbol";
import { Colors } from "../../../../constants/theme";

export default function CartStackLayout() {
  const colorScheme = useColorScheme();
  const { isWideWeb } = useResponsive();
  const navigation = useNavigation();
  const colors = Colors[colorScheme ?? "light"];

  return (
    <Stack
      screenOptions={{
        // Wide browsers: a page heading under the website top bar, not a second app bar.
        ...webPageHeaderOption(isWideWeb),
        ...(isWideWeb ? { contentStyle: webContentStyle } : {}),
        // In a browser the bar above the page belongs to the browser; Android Chrome still
        // reports a top safe-area inset, which doubled the header height (AG-24).
        ...(Platform.OS === "web" ? { headerStatusBarHeight: 0 } : {}),
        headerShown: true,
      }}
    >
      <Stack.Screen
        // Its own address, so a reload or a shared link open the cart and not the home page.
        name="carrito"
        options={{
          title: "Carrito",
          headerStyle: { backgroundColor: colors.cardBackground },
          headerTintColor: colors.text,
          headerShadowVisible: false,
          headerLeft: () => (
            <TouchableOpacity
              onPress={() => navigation.dispatch(DrawerActions.openDrawer())}
              accessibilityRole="button"
              accessibilityLabel="Abrir menú de navegación"
              style={{
                height: 44,
                width: 44,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <IconSymbol size={24} name="line.3.horizontal" color={colors.icon} />
            </TouchableOpacity>
          ),
        }}
      />
    </Stack>
  );
}
