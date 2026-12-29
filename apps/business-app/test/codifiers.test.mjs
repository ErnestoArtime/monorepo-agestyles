import assert from "node:assert/strict";
import test from "node:test";
import { familyRemovalText, usedText } from "../lib/codifiers.ts";

const category = (id, parent = null) => ({ id, name: id, parent_category_id: parent });
const family = (id, category_id, is_active = true) => ({ id, name: id, category_id, is_active });

test("El uso se dice en singular, plural o ninguno", () => {
  assert.equal(usedText(0, "la"), "No la usa ningún producto");
  assert.equal(usedText(1, "lo"), "Lo usa 1 producto");
  assert.equal(usedText(3, "la"), "La usan 3 productos");
});

test("Al eliminar una familia se avisa de las subcategorías que la heredan", () => {
  const tree = [
    category("Moda"),
    category("Calzado", "Moda"),
    category("Botas", "Calzado"),
    category("Tenis", "Calzado"),
    category("Running", "Tenis"),
  ];
  const shoes = family("Zapatos", "Calzado");
  assert.match(
    familyRemovalText(shoes, [shoes], tree),
    /«Calzado» y sus 3 subcategorías dejarán de tener/,
  );
  // Tenis has its own family, so neither it nor what hangs from it is affected.
  assert.match(
    familyRemovalText(shoes, [shoes, family("Deporte", "Tenis")], tree),
    /«Calzado» y su subcategoría dejarán/,
  );
  assert.match(
    familyRemovalText(shoes, [shoes, family("Ropa", "Moda")], tree),
    /pedirán las características de «Ropa»/,
  );
  // One that is not offered any more no longer applies to new products.
  assert.match(familyRemovalText(shoes, [shoes, family("Ropa", "Moda", false)], tree), /dejarán/);
  assert.equal(familyRemovalText(family("Zapatos", "Calzado", false), [], tree), "");
});
