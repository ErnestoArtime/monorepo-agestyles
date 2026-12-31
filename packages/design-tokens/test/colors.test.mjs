import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { colors, motion, storeAccents } from "../src/index.ts";

function luminance(hex) {
  const rgb = hex.match(/[\da-f]{2}/gi)?.map((part) => Number.parseInt(part, 16) / 255);
  assert.equal(rgb?.length, 3, `Expected a six-digit hex color: ${hex}`);

  const linear = rgb.map((value) =>
    value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
  );

  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
}

function contrastRatio(foreground, background) {
  const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

const css = await readFile(new URL("../tokens.css", import.meta.url), "utf8");

for (const [mode, tokenSet] of Object.entries(colors)) {
  for (const [foreground, background] of [
    [tokenSet.text, tokenSet.background],
    [tokenSet.text, tokenSet.quietSurface],
    [tokenSet.text, tokenSet.selectedSurface],
    [tokenSet.onAction, tokenSet.action],
    [tokenSet.onError, tokenSet.error],
    [tokenSet.onSuccess, tokenSet.success],
    [tokenSet.success, tokenSet.successSoft],
    [tokenSet.error, tokenSet.errorSoft],
    [tokenSet.warning, tokenSet.warningSoft],
  ]) {
    assert.ok(
      contrastRatio(foreground, background) >= 4.5,
      `${mode} contrast ${foreground} on ${background} must meet WCAG AA for normal text`,
    );
  }

  for (const [name, value] of Object.entries({
    text: tokenSet.text,
    background: tokenSet.background,
    surface: tokenSet.surface,
    action: tokenSet.action,
    "on-action": tokenSet.onAction,
    "quiet-surface": tokenSet.quietSurface,
    "selected-surface": tokenSet.selectedSurface,
    error: tokenSet.error,
    "on-error": tokenSet.onError,
    success: tokenSet.success,
    "on-success": tokenSet.onSuccess,
    "success-soft": tokenSet.successSoft,
    "error-soft": tokenSet.errorSoft,
    "warning-soft": tokenSet.warningSoft,
  })) {
    assert.match(
      css,
      new RegExp(`--as-color-${name}:\\s*${value}`, "i"),
      `${mode} CSS token ${name} must match TypeScript`,
    );
  }
}

console.log("PASS: light/dark semantic color pairs meet WCAG AA and match web CSS tokens");

// AG-80: every accent a store may pick is AA in both schemes and is mirrored in Catálogo's CSS.
const accentCss = await readFile(
  new URL("../../../apps/storefront-web/src/app/seller-pages.css", import.meta.url),
  "utf8",
);
for (const [name, schemes] of Object.entries(storeAccents)) {
  for (const [mode, pair] of Object.entries(schemes)) {
    assert.ok(
      contrastRatio(pair.onAction, pair.action) >= 4.5,
      `accent ${name} (${mode}) ${pair.onAction} on ${pair.action} must meet WCAG AA`,
    );
    if (name !== "azul") {
      assert.match(accentCss, new RegExp(pair.action, "i"), `${name} ${mode} action in CSS`);
      assert.match(accentCss, new RegExp(pair.onAction, "i"), `${name} ${mode} onAction in CSS`);
    }
  }
}

// The exported native and CSS timing contracts must stay in sync.
for (const key of ["brief", "standard", "shared"]) {
  assert.ok(motion[key] > 0);
  assert.ok(css.includes(`--as-motion-${key}: ${motion[key]}ms;`));
}
assert.ok(motion.brief < motion.standard && motion.standard < motion.shared);
for (const [key, curve] of [
  ["ease-out", motion.easeOut],
  ["ease-in", motion.easeIn],
]) {
  assert.ok(css.includes(`--as-motion-${key}: cubic-bezier(${curve.join(", ")});`));
}
assert.ok(Object.values(motion.spring).every((value) => Number.isFinite(value) && value > 0));
console.log("PASS: motion duration, easing and spring tokens");
