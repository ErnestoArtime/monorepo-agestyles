import { colors, palette } from "@agestyles/design-tokens";

/**
 * Colors of the marketplace administration in the menu and the page bar: night blue in both
 * themes, while a store's follow the theme, so the two are told apart at a glance (AG-185).
 */
export const ADMIN_BAR = {
  background: palette.nightBlue,
  text: palette.white,
  accent: colors.dark.accent,
} as const;
