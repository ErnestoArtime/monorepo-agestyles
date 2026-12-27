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
