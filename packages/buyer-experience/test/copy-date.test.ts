import assert from "node:assert/strict";
import test from "node:test";
import { copyDateLabel } from "../src/lib/copy-date.ts";

test("la fecha de la copia se dice como la diría el comprador", () => {
  const now = new Date(2026, 11, 16, 10, 0);
  const label = (date: Date) => copyDateLabel(date.getTime(), now);
  assert.match(label(new Date(2026, 11, 16, 9, 5)), /^hoy 0?9:05$/);
  assert.match(label(new Date(2026, 11, 15, 23, 40)), /^ayer 23:40$/);
  assert.match(label(new Date(2026, 11, 12, 21, 40)), /^12 dic 21:40$/);
});
