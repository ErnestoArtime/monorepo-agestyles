import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const hooks = registerHooks({
  resolve: (name, context, next) =>
    next(/^\.\.?\/[\w-]+$/.test(name) ? `${name}.ts` : name, context),
});
const { createBody, exportCsv, importMark, parseStoreCsv, planImport } =
  await import("../lib/catalog-csv-store.ts");
hooks.deregister();

const option = (title, value) => ({ value, option: { title } });
const store = {
  products: [
    {
      id: "prod_1",
      title: "Blusa",
      description: 'Con "lazo"; fina',
      variants: [
        { id: "v1", title: "S / Azul", options: [option("Talla", "S"), option("Color", "Azul")] },
        { id: "v2", title: "M / Azul", options: [option("Talla", "M"), option("Color", "Azul")] },
      ],
    },
    { id: "prod_2", title: "Gorra", variants: [{ id: "v3", title: "Única", sku: "G-1" }] },
  ],
  offers: [
    { product_id: "prod_1", variant_id: "v1", sku: "B-S", price: 10, available: 3 },
    { product_id: "prod_1", variant_id: "v2", sku: "B-M", price: 10, available: 0 },
  ],
  sizeLists: [{ id: "shirts", name: "Talla de camiseta", values: ["S", "M", "L"] }],
  colors: ["Azul", "Rojo"],
  canPrice: true,
  canStock: true,
};
const plan = (csv, extra = {}) => {
  const { rows, errors, ignored } = parseStoreCsv(csv);
  assert.deepEqual(errors, []);
  return { ...planImport(rows, { ...store, ...extra }), ignored };
};

test("columns that are not used are named; the first of two names for the same one wins", () => {
  const { rows, ignored } = parseStoreCsv(
    "SKU;Título;nombre;Proveedor;Precio USD\nA;Camisa;otra;Juan;12,5",
  );
  assert.deepEqual(ignored, ["nombre", "Proveedor"]);
  assert.deepEqual([rows[0].title, rows[0].price], ["Camisa", 12.5]);
  assert.match(parseStoreCsv("precio\n5").errors[0], /titulo/);
  assert.match(parseStoreCsv("titulo;precio\nA;caro").errors[0], /precio «caro»/);
});

test("several rows with the same name make one product with its sizes and colours", () => {
  const { plans, errors } = plan(
    "sku;titulo;descripcion;talla;color;precio;existencias\nP-1;Pulóver;Fino;s;azul;12;3\nP-2;Pulóver;;M;Rojo;13;",
  );
  assert.deepEqual(errors, []);
  assert.equal(plans.length, 1);
  assert.equal(plans[0].sizeListId, "shirts");
  const body = createBody(plans[0], "Color");
  assert.deepEqual(body.variants[0], {
    title: "S / Azul",
    options: { "Talla de camiseta": "S", Color: "Azul" },
    sku: "P-1",
  });
  assert.deepEqual(body.sales, [
    { title: "S / Azul", price: 12, stock: 3 },
    { title: "M / Rojo", price: 13 },
  ]);
  assert.match(body.request_id, /^[\w-]{8,64}$/);
  assert.equal(importMark(plans[0]), body.request_id);
  assert.notEqual(importMark({ ...plans[0], title: "Otro" }), body.request_id);
});

test("what would be guessed is refused", () => {
  for (const [csv, reason] of [
    ["titulo;talla\nPulóver;S\nPulóver;", /falta la talla/],
    ["titulo\nPulóver\nPulóver", /talla o el color de cada fila/],
    ["titulo;talla\nPulóver;S\nPulóver;s", /dos veces/],
    ["titulo;talla\nPulóver;45", /ninguna lista/],
    ["titulo;color\nPulóver;Ocre", /«Ocre»/],
    ["sku;titulo;precio\nX;blusa;5", /ya tienes/],
    ["titulo;precio\nblusa;5", /indica cuál/],
    ["titulo;existencias\nTaza;5", /también el precio/],
    ["sku;precio\nNADA;5", /hace falta el título/],
    ["product_id;precio\nprod_9;5", /no es de esta tienda/],
    ["product_id;precio\nprod_1;5", /indica cuál/],
    ["product_id;talla;precio\nprod_1;L;5", /no está en «Blusa»/],
    ["sku;talla\nB-S;M", /no coinciden/],
    ["sku;precio\nB-S;5\nb-s;6", /más de una vez/],
  ])
    assert.match(plan(csv).errors.join(" "), reason, csv);
});

test("corrections only carry what changes, with the units counted apart", () => {
  const { plans, errors } = plan(
    "sku;titulo;precio;existencias\nB-S;Blusa;12;5\nB-M;;10;0\nG-1;;6;4",
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(plans[0].body, { sale: [{ variant_id: "v1", price: 12 }] });
  assert.deepEqual(plans[0].stock, [{ variant_id: "v1", units: 5 }]);
  assert.deepEqual(plans[0].changes, [
    "S / Azul: de 10,00 USD a 12,00 USD",
    "S / Azul: de 3 a 5 unidades",
  ]);
  // Never had inventory: its first units go with the price.
  assert.deepEqual(plans[1].body.sale, [{ variant_id: "v3", price: 6, stock: 4 }]);
  const limited = plan("sku;precio;existencias\nB-S;12;5", { canPrice: false, canStock: false });
  assert.deepEqual([limited.plans[0].body, limited.plans[0].stock], [{}, []]);
});

test("a new product without SKU imported twice is found by its name", () => {
  const { plans, errors } = plan("titulo;precio\ngorra;6");
  assert.deepEqual(errors, []);
  assert.deepEqual([plans[0].kind, plans[0].id], ["update", "prod_2"]);
});

test("what is exported can be imported again and changes nothing", () => {
  const csv = exportCsv(store.products, store.offers);
  assert.match(csv, /"Con ""lazo""; fina"/);
  const { plans, errors, ignored } = plan(csv);
  assert.deepEqual([errors, ignored], [[], []]);
  assert.ok(plans.length === 2 && plans.every(({ changes }) => !changes.length));
});
