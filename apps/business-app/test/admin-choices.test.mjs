import assert from "node:assert/strict";
import test from "node:test";
import {
  chosen,
  emptyChoices,
  distinct,
  compatibleSizes,
  matchingPeople,
  inviteIssue,
  calendarMonth,
  validDay,
} from "../lib/admin-choices.ts";

test("Guardar conserva la última opción, acepta listas y evita duplicados", () => {
  assert.deepEqual(chosen(emptyChoices()), []);
  assert.deepEqual(
    chosen(
      { values: ["Azul, claro", "Azul marino"], pending: "AZUL  MARINO,Verde;rojo\n beige  " },
      ["ROJO"],
    ),
    ["Azul, claro", "Azul marino", "Verde", "beige"],
  );
  assert.deepEqual(distinct(["  ", "L", "l", " XL "]), ["L", "XL"]);
});
test("Las tallas sugeridas respetan el tipo y excluyen las ya elegidas", () => {
  const pool = ["XS", "M", "L", "38", "38.5", "40"];
  assert.deepEqual(compatibleSizes(pool, ["m"]), ["XS", "L"]);
  assert.deepEqual(compatibleSizes(pool, ["38"]), ["38.5", "40"]);
  assert.deepEqual(compatibleSizes(pool, []), pool);
});
test("Directorio busca por nombre o correo y excluye al equipo y al seleccionado", () => {
  const jose = { first_name: "José", last_name: "Pérez", email: "jp@example.com" };
  const people = [jose, ...Array.from({ length: 8 }, (_, i) => ({ email: i + "@example.com" }))];
  assert.deepEqual(matchingPeople(people, "jose perez", []), [jose]);
  assert.deepEqual(matchingPeople(people, "JP@", ["JP@example.com"]), []);
  assert.deepEqual(matchingPeople(people, jose.email, []), []);
  assert.equal(matchingPeople(people, "example", []).length, 6);
});
test("Invitaciones validan dirección, equipo e invitaciones pendientes", () => {
  const email = "a@example.com";
  assert.match(inviteIssue("Nombre", []), /válido/);
  assert.match(inviteIssue(email, [email.toUpperCase()]), /equipo/);
  assert.match(inviteIssue(email, [], [" " + email]), /pendiente/);
  assert.equal(inviteIssue(email, []), "");
});
test("Calendario empieza en lunes, cambia de año y valida años bisiestos", () => {
  assert.deepEqual(calendarMonth("2024-01"), {
    previous: "2023-12",
    next: "2024-02",
    days: 31,
    offset: 0,
  });
  assert.equal(calendarMonth("2026-12").next, "2027-01");
  assert.ok(validDay("2024-02-29"));
  for (const value of ["2025-02-29", "2026-12-00", "2026-13-15", "2026-04-31", ""])
    assert.equal(validDay(value), false);
});
