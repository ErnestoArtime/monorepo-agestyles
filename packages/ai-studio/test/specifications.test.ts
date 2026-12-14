import assert from "node:assert/strict";
import {
  buildSpecificationPrompt,
  parseSpecificationSuggestions,
  type SuggestibleField,
} from "../src/specifications.ts";

/** Run with `node test/specifications.test.ts` (Node 24 strips the types). AG-127. */

const fields: SuggestibleField[] = [
  { key: "Material", type: "select", options: ["Cuero", "Sintético", "Textil"] },
  { key: "Usos", type: "multiselect", options: ["Casual", "Deportivo", "Formal"] },
  { key: "Impermeable", type: "boolean", options: [] },
  { key: "Peso", type: "number", options: [], unit_symbol: "g", minimum: 1, maximum: 5000 },
  { key: "Cuidados", type: "text", options: [] },
];

const prompt = buildSpecificationPrompt(fields, {
  title: "Botas de cuero",
  description: "Botas de piel para lluvia",
});
assert.match(prompt, /"Material": una de: Cuero \| Sintético \| Textil/);
assert.match(prompt, /"Peso": un número en g/);
assert.match(prompt, /Producto: Botas de cuero/);
assert.doesNotMatch(prompt, /Marca:/);

const reply = `Claro: {"material":"cuero","Usos":["casual","Nadar","Formal"],"Impermeable":"si",
"Peso":"850 g","Cuidados":"Limpiar con paño húmedo","Color":"Negro"}`;
assert.deepEqual(parseSpecificationSuggestions(reply, fields), {
  Material: "Cuero",
  Usos: "Casual, Formal",
  Impermeable: "Sí",
  Peso: "850",
  Cuidados: "Limpiar con paño húmedo",
});

// Values outside the field are dropped, never stored as-is.
assert.deepEqual(
  parseSpecificationSuggestions(
    '{"Material":"Plástico","Peso":"9000","Impermeable":"quizá","Usos":"Nadar"}',
    fields,
  ),
  {},
);
assert.deepEqual(parseSpecificationSuggestions("no sé", fields), {});
assert.deepEqual(parseSpecificationSuggestions('["Cuero"]', fields), {});
assert.deepEqual(parseSpecificationSuggestions('{"Peso":"ligero"}', fields), {});
assert.deepEqual(parseSpecificationSuggestions('{"Peso":"1.200 g"}', fields), { Peso: "1200" });
assert.deepEqual(parseSpecificationSuggestions('{"Peso":"1,5"}', fields), { Peso: "1.5" });

console.log("specifications: ok");
