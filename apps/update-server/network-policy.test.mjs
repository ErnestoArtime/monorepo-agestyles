import test from "node:test";
import assert from "node:assert/strict";
import { acceptsNetwork, downloadMode } from "../../packages/app-updates/src/network-policy.ts";

test("Conserva las elecciones anteriores y permite datos móviles por defecto", () => {
  assert.equal(downloadMode(null), "auto");
  assert.equal(downloadMode("on"), "wifi");
  assert.equal(downloadMode("off"), "off");
  assert.equal(downloadMode("unknown"), "off");
  for (const mode of ["auto", "wifi", "off"]) {
    assert.equal(downloadMode(mode), mode);
    const connected = { isConnected: true };
    assert.equal(acceptsNetwork(mode, { ...connected, type: "WIFI" }), mode !== "off");
    assert.equal(acceptsNetwork(mode, { ...connected, type: "CELLULAR" }), mode === "auto");
    assert.equal(acceptsNetwork(mode, { ...connected, type: "UNKNOWN" }), false);
    assert.equal(acceptsNetwork(mode, { isConnected: false, type: "WIFI" }), false);
    assert.equal(
      acceptsNetwork(mode, { ...connected, type: "CELLULAR", isInternetReachable: false }),
      false,
    );
  }
});
