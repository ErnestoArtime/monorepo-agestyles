import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

test("mobile shares a CSV file with exactly one BOM and defers deletion", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const modules = {
    "react-native": 'export const Platform={OS:"android"},Share={};',
    "@agestyles/api-client/error-cause": "export const explainError=()=>{};",
    "expo-file-system/legacy": `
 export const cacheDirectory="file:///cache/";
 export const files=new Map();
 export const writeAsStringAsync=async (path,body)=>files.set(path,body);
 export const deleteAsync=async path=>files.delete(path);`,
    "expo-sharing": `
 export const isAvailableAsync=async()=>true;
 export const shared=[];
 export const shareAsync=async(path,options)=>shared.push({path,options});`,
  };
  const hooks = registerHooks({
    resolve(name, context, next) {
      if (Object.hasOwn(modules, name))
        return {
          shortCircuit: true,
          url: "data:text/javascript," + encodeURIComponent(modules[name]),
        };
      return next(name, context);
    },
  });
  t.after(() => hooks.deregister());
  const { deliverCsv } = await import("../lib/inventory-movements.ts");
  const { files } = await import("expo-file-system/legacy");
  const { shared } = await import("expo-sharing");
  for (const bom of ["", "\uFEFF"]) {
    await deliverCsv(bom + "Comisión;SKU", "ventas.csv");
    const { path, options } = shared.at(-1);
    assert.match(path, /-ventas\.csv$/);
    assert.equal(options.mimeType, "text/csv");
    assert.equal(files.get(path), "\uFEFFComisión;SKU");
    t.mock.timers.tick(300000);
    assert.equal(files.size, 0);
  }
});

test("movement pages and the CSV share one fixed window and the same filters", async (t) => {
  const hooks = registerHooks({
    resolve(name, context, next) {
      if (name === "react-native")
        return {
          shortCircuit: true,
          url: "data:text/javascript,export const Platform={},Share={}",
        };
      if (name === "@agestyles/api-client/error-cause")
        return { shortCircuit: true, url: "data:text/javascript,export const explainError=()=>{}" };
      return next(name, context);
    },
  });
  t.after(() => hooks.deregister());
  const { movementQuery } = await import("../lib/inventory-movements.ts");
  const filters = {
    period: "7",
    asOf: Date.parse("2026-03-01T10:00:00Z"),
    type: "venta",
    actorId: "a",
    inventoryItemId: "i",
  };
  const csv = new URLSearchParams(movementQuery(filters));
  const page = new URLSearchParams(movementQuery({ ...filters, limit: 30, offset: 30 }));
  assert.equal(page.get("offset"), "30");
  page.delete("offset");
  page.delete("limit");
  assert.equal(page.toString(), csv.toString());
  assert.equal(csv.get("from"), "2026-02-22T10:00:00.000Z");
  assert.equal(csv.get("to"), "2026-03-01T10:00:00.000Z");
  assert.equal(
    new URLSearchParams(movementQuery({ ...filters, period: "all" })).has("from"),
    false,
  );
});
