import assert from "node:assert/strict";
import { test } from "node:test";
import { houseNumber, keepDoor, namesDoor } from "../src/lib/house-number.ts";

test("the house number is told apart from a street that is a number", () => {
  assert.equal(houseNumber("Calle 23 451 entre J y K"), "451");
  assert.equal(houseNumber("Calle 23 entre J y K"), null);
  assert.equal(houseNumber("23 y 12"), null);
  assert.equal(houseNumber("Calle 2"), null);
  assert.equal(houseNumber("San Lázaro 1207A e/ M y N"), "1207A");
  assert.equal(houseNumber("Calle 13 No. 51"), "51");
  assert.equal(houseNumber("Calle 13 #51"), "51");
  assert.equal(houseNumber("10 de Octubre 1234"), "1234");
  assert.equal(houseNumber("San Lázaro apto 5"), null);
  assert.equal(houseNumber("Neptuno 12, piso 3"), "12");
});

test("choosing a suggestion keeps the number and the flat already written", () => {
  const chosen = "Calle 23 entre Calle J y Calle K";
  assert.equal(
    keepDoor("Calle 23 451 entre J y K", chosen),
    "Calle 23 #451 entre Calle J y Calle K",
  );
  assert.equal(
    keepDoor("23 #451 apto 5", "Calle 23 e/ Calle J y Calle K"),
    "Calle 23 #451 e/ Calle J y Calle K, apto 5",
  );
  assert.equal(keepDoor("Calle 2", chosen), chosen);
  assert.equal(keepDoor("calle 13 51", "Calle 13 #51"), "Calle 13 #51");
  assert.equal(keepDoor("San Lázaro 12 altos", "San Lázaro"), "San Lázaro #12, altos");
});

test("a street without a door asks for it", () => {
  assert.equal(namesDoor("Calle 23 entre Calle J y Calle K"), false);
  assert.equal(namesDoor("Calle 23 #451"), true);
  assert.equal(namesDoor("Calle 23, edificio 4"), true);
});
