import { colors, type ColorScheme } from "@agestyles/design-tokens";
import { useThemePreference } from "@agestyles/buyer-experience/context/theme-preference";
import { useMemo } from "react";
import { useColorScheme } from "react-native";

export function useBusinessTheme() {
  const systemScheme = useColorScheme();
  // Unless light or dark was chosen in «Ajustes de la app» or in the menu (AG-243).
  const { preference } = useThemePreference();
  const chosen = preference === "system" ? systemScheme : preference;
  const scheme: ColorScheme = chosen === "dark" ? "dark" : "light";
  const tokens = colors[scheme];
  const isDark = scheme === "dark";

  return useMemo(
    () => ({
      ...tokens,
      field: {
        minHeight: 48,
        borderWidth: 1,
        borderColor: tokens.border,
        backgroundColor: tokens.quietSurface,
        color: tokens.text,
        borderRadius: 12,
        paddingHorizontal: 12,
        fontSize: 16,
      },
      scheme,
      isDark,
      ink: tokens.text,
      paper: tokens.background,
      white: tokens.surface,
      line: tokens.border,
      navy: tokens.action,
      red: tokens.error,
      onAction: tokens.onAction,
      placeholderText: tokens.muted,
      quietSurface: tokens.quietSurface,
      selectedSurface: tokens.selectedSurface,
      successText: tokens.success,
      statusBarStyle: isDark ? ("light" as const) : ("dark" as const),
    }),
    [tokens, scheme, isDark],
  );
}

export type BusinessTheme = ReturnType<typeof useBusinessTheme>;
