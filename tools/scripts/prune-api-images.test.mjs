import assert from "node:assert/strict";
import { test } from "node:test";
import { ownTags, selectOld } from "./prune-api-images.mjs";

const image = (day) => ({
  id: "i" + day,
  created: `2026-12-${String(day).padStart(2, "0")}T00:00:00Z`,
});
const images = [3, 6, 1, 5, 2, 4].map(image);
const old = (current, used = []) =>
  selectOld(images, "i" + current, new Set(used)).map(({ id }) => id);

test("conserva la actual, las dos anteriores y cualquier otra más nueva", () => {
  assert.deepEqual(old(6), ["i3", "i2", "i1"]);
  assert.deepEqual(old(4), ["i1"], "tras volver atrás no borra las nuevas");
  assert.deepEqual(old(2), []);
});

test("no borra lo que usa un contenedor ni decide sin conocer la actual", () => {
  assert.deepEqual(old(6, ["i2"]), ["i3", "i1"]);
  assert.deepEqual(old(9), []);
});

test("solo toca etiquetas propias y respeta una imagen compartida", () => {
  const api = "ghcr.io/ernestoartime/agestyles-commerce-api:sha-1";
  const rollback = "agestyles/commerce-api:rollback-ag1";
  assert.deepEqual(ownTags([api, rollback]), [api, rollback]);
  for (const other of [
    "agestyles/commerce-api:buyer-preview",
    "otra/api:1",
    api.replace("api:", "api-x:"),
  ])
    assert.deepEqual(ownTags([api, other]), []);
  assert.deepEqual(ownTags([]), []);
});
