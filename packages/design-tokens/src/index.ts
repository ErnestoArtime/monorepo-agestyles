export const palette = {
  ivory: "#F7F7F4",
  white: "#FFFFFF",
  graphite: "#171717",
  graphiteSoft: "#6F6F6B",
  nightBlue: "#17283D",
  nightBlueHover: "#223A57",
  champagne: "#B69A72",
  border: "#E4E4DF",
  placeholder: "#ECECE8",
  danger: "#B42318",
  warning: "#A15C00",
  success: "#287A46",
} as const;

export const colors = {
  light: {
    text: palette.graphite,
    background: palette.ivory,
    surface: palette.white,
    action: palette.nightBlue,
    onAction: palette.white,
    actionHover: palette.nightBlueHover,
    accent: palette.champagne,
    muted: palette.graphiteSoft,
    border: palette.border,
    placeholder: palette.placeholder,
    quietSurface: "#E9EBEE",
    selectedSurface: "#EEF0F3",
    error: palette.danger,
    onError: palette.white,
    warning: palette.warning,
    success: palette.success,
    onSuccess: palette.white,
    /** Soft backgrounds for status badges; success/error/warning text stays AA on them. */
    successSoft: "#E7F4EC",
    errorSoft: "#FDECEA",
    warningSoft: "#FEF3E2",
  },
  dark: {
    text: "#F4F2EE",
    background: "#151718",
    surface: "#1E2021",
    action: "#B9CBE0",
    onAction: "#151718",
    actionHover: "#D6E2EF",
    accent: "#D2B88F",
    muted: "#A5A49F",
    border: "#3A3B39",
    placeholder: "#2A2C2B",
    quietSurface: "#262828",
    selectedSurface: "#383329",
    error: "#F97066",
    onError: "#2A1010",
    warning: "#FDB022",
    success: "#75C99A",
    onSuccess: "#10251A",
    successSoft: "#1C2E24",
    errorSoft: "#3A1E1C",
    warningSoft: "#3A2E14",
  },
} as const;

export const typography = {
  family: {
    sans: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
    serif: "Georgia, 'Times New Roman', serif",
  },
  size: { caption: 12, body: 16, subtitle: 20, title: 28, display: 40 },
  lineHeight: { body: 1.5, heading: 1.15 },
} as const;

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, "2xl": 32, "3xl": 48 } as const;
export const radius = { sm: 6, md: 10, lg: 16, pill: 999 } as const;
export const touchTarget = { minimum: 44 } as const;

/** Shared interaction timing. Narrative and celebratory effects can keep their own rhythm. */
export const motion = {
  brief: 160,
  standard: 240,
  shared: 300,
  easeOut: [0.22, 0.74, 0.27, 1],
  easeIn: [0.4, 0, 1, 1],
  spring: { stiffness: 400, damping: 28, mass: 0.8 },
} as const;

export type ColorScheme = keyof typeof colors;
export type SemanticColor = keyof typeof colors.light;

/**
 * AG-80: the accents a store may pick for its public page (`@agestyles/domain/store-template`).
 * Each is an action/onAction pair checked for WCAG AA in both schemes; «azul» is the platform's
 * own action color. Catálogo mirrors these in `seller-pages.css` (it follows prefers-color-scheme).
 */
export const storeAccents = {
  azul: {
    light: { action: "#17283D", onAction: "#FFFFFF" },
    dark: { action: "#B9CBE0", onAction: "#151718" },
  },
  verde: {
    light: { action: "#1F6B45", onAction: "#FFFFFF" },
    dark: { action: "#7FD1A1", onAction: "#10251A" },
  },
  granate: {
    light: { action: "#8F2A3A", onAction: "#FFFFFF" },
    dark: { action: "#F0A3AE", onAction: "#2A1015" },
  },
} as const;
