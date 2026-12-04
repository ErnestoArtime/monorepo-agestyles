import assert from "node:assert/strict";
import { test } from "node:test";
import {
  readPublicTemplate,
  parseTemplateBody,
  readSellerTemplate,
} from "../src/lib/store-template.ts";

const scopeWith = (seller) => ({
  resolve: () => ({ graph: async () => ({ data: seller ? [seller] : [] }) }),
});

test("a store without a choice reads the default look", async () => {
  const template = await readSellerTemplate(scopeWith({ id: "sel_1", metadata: {} }), "sel_1");
  assert.deepEqual(template, {
    structure: "vitrina",
    accent: "azul",
    card: "vertical",
    header: "izquierda",
  });
});

test("an unknown store is not found", async () => {
  await assert.rejects(() => readSellerTemplate(scopeWith(null), "sel_x"), { type: "not_found" });
});

test("a body outside the options is rejected in Spanish", async () => {
  await assert.rejects(
    () => parseTemplateBody({ structure: "x", accent: "azul", card: "vertical", header: "texto" }),
    (error) => error.type === "invalid_data" && /estructura/.test(error.message),
  );
});

test("only an open store has a public look", async () => {
  const stored = { structure: "menu", accent: "verde", card: "cuadrada", header: "texto" };
  const open = await readPublicTemplate(
    scopeWith({ id: "sel_1", status: "open", metadata: { agestyles_template: stored } }),
    { handle: "x" },
  );
  assert.equal(open?.structure, "menu");
  const pending = await readPublicTemplate(
    scopeWith({
      id: "sel_1",
      status: "pending_approval",
      metadata: { agestyles_template: stored },
    }),
    { handle: "x" },
  );
  assert.equal(pending, null);
});

test("a store whose plan lacks the design shows the default look (AG-82)", async () => {
  const stored = { structure: "menu", accent: "verde", card: "cuadrada", header: "texto" };
  const plan = { id: "basico", name: "Básico", modules: [], limits: {} };
  const seller = {
    id: "sel_1",
    status: "open",
    metadata: { agestyles_template: stored, agestyles_plan: { plan_id: "basico" } },
  };
  const scope = {
    resolve: () => ({
      graph: async ({ entity }) =>
        entity === "store"
          ? { data: [{ id: "store_1", metadata: { agestyles_plans: [plan] } }] }
          : { data: [seller] },
    }),
  };
  assert.equal(await readPublicTemplate(scope, { handle: "x" }), null);
});
