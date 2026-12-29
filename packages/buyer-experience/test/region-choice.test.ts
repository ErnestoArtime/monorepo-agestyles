import assert from "node:assert/strict";
import { test } from "node:test";
import { chooseRegion, parseSavedRegions } from "../src/lib/region-choice.ts";

const cuba = { id: "reg_cu", countries: [{ iso_2: "cu" }] };
const other = { id: "reg_x", countries: [{ iso_2: "es" }, { iso_2: "fr" }] };

test("the saved region and country stay while they are still offered", () => {
  assert.deepEqual(chooseRegion([cuba, other], "reg_x", "fr"), {
    region: other,
    countryCode: "fr",
  });
  assert.deepEqual(chooseRegion([cuba, other], "reg_x", "cu"), {
    region: other,
    countryCode: "es",
  });
  assert.deepEqual(chooseRegion([cuba], "reg_gone", null), { region: cuba, countryCode: "cu" });
  assert.equal(chooseRegion([], "reg_cu", "cu"), null);
});

test("a damaged copy of the regions is the same as none", () => {
  assert.deepEqual(parseSavedRegions(JSON.stringify([cuba])), [cuba]);
  assert.deepEqual(parseSavedRegions("[{}, null]"), []);
  assert.deepEqual(parseSavedRegions("{"), []);
  assert.deepEqual(parseSavedRegions(null), []);
});
