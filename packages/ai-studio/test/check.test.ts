import assert from "node:assert/strict";
import { checkDraft, hasErrors } from "../src/check.ts";

const rules = (issues: ReturnType<typeof checkDraft>) =>
  issues.filter((i) => i.severity === "error").map((i) => i.rule);

// A faithful draft passes.
{
  const issues = checkDraft(
    { title: "Camiseta Nike", brand: "Nike", notes: "Talla M, algodón, color negro" },
    {
      title: "Camiseta Nike negra",
      description:
        "Camiseta de la marca Nike en color negro, talla M, de algodón, para el día a día.",
    },
  );
  assert.equal(hasErrors(issues), false, JSON.stringify(issues));
}

// Invented numbers, price, warranty, shipping, material and size are errors.
{
  const issues = checkDraft(
    { title: "Mochila azul" },
    {
      title: "Mochila azul resistente",
      description:
        "Mochila azul de 25 litros en poliéster, con garantía de 2 años. Precio 15 USD y envío gratis. Talla L.",
    },
  );
  const found = rules(issues);
  for (const rule of [
    "número inventado",
    "material",
    "medida o capacidad",
    "garantía",
    "precio",
    "envío o entrega",
    "talla",
    "uso o beneficio",
  ]) {
    assert.ok(found.includes(rule), `falta ${rule}: ${found.join(", ")}`);
  }
}

// What the seller wrote is allowed to appear.
assert.equal(
  hasErrors(
    checkDraft(
      { title: "Taladro", notes: "Garantía de 6 meses, 750 W" },
      {
        title: "Taladro de 750 W",
        description: "Taladro con garantía de 6 meses para el hogar y el taller.",
      },
    ),
  ),
  false,
);

// English, a long title and made-up contact data.
{
  const found = rules(
    checkDraft(
      { title: "Gorra" },
      {
        title: "G".repeat(130),
        description:
          "This is the best cap for your head and the sun. Call +34 600 123 456 or visit www.gorra.com now.",
      },
    ),
  );
  for (const rule of ["idioma", "título largo", "enlace o contacto inventado"])
    assert.ok(found.includes(rule), rule);
}
assert.ok(
  rules(
    checkDraft(
      { title: "Taladro" },
      {
        title: "Taladro",
        description: "Taladro disponible en nuestra tienda en Cuba para tu taller.",
      },
    ),
  ).includes("nombra la tienda"),
);
assert.equal(
  hasErrors(
    checkDraft(
      { title: "Crema facial" },
      {
        title: "Crema facial",
        description: "Crema para cuidar la piel del rostro en tu rutina diaria.",
      },
    ),
  ),
  false,
);
{
  const issues = checkDraft(
    { title: "Interruptor" },
    {
      title: "Interruptor",
      description: "Interruptor de 100 A según la etiqueta de la foto del producto en venta.",
    },
    { photo: true },
  );
  assert.equal(hasErrors(issues), false);
  assert.ok(issues.some((i) => i.rule === "número leído de la foto"));
}
console.log("check: ok");
