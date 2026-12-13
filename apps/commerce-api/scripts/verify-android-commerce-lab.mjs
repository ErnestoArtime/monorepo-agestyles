/**
 * AG-118 · Read-only gate BEFORE bundling Tienda, in the same disposable CI job
 * as seed-lab-multistore-offers. Never point an installed pilot build at this job.
 * No accounts, writes, screenshots, environment dumps or external redirects.
 * Use adb reverse tcp:19081 tcp:19081 on the fresh, offline AVD. The generated
 * QA-only manifest must allow HTTP solely to 127.0.0.1. Do not copy it to releases.
 */
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const origin = "http://127.0.0.1:19081";

export async function checkAndroidLab(env, request = fetch) {
  const key = env.EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY;
  if (
    env.AGESTYLES_CI_DISPOSABLE !== "true" ||
    env.EXPO_NO_DOTENV !== "1" ||
    env.EXPO_PUBLIC_MEDUSA_URL !== origin ||
    !/^postgres(?:ql)?:\/\/agestyles_lab:[a-f0-9]+@127\.0\.0\.1:15472\/agestyles_mercur_lab$/.test(
      env.DATABASE_URL || "",
    ) ||
    !key?.startsWith("pk_") ||
    ["pk_lab_fixture", "pk_ci_placeholder"].includes(key) ||
    env.AG95_UPDATES_ORIGIN ||
    env.AGESTYLES_BUYER_EAS_PROJECT_ID ||
    env.AGESTYLES_BUYER_GOOGLE_SERVICES_FILE ||
    env.EXPO_PUBLIC_GA_MEASUREMENT_ID
  )
    throw Error("Use only a fresh local CI lab without OTA, push or analytics.");

  async function get(path, params = {}) {
    const url = new URL(path, origin);
    url.search = new URLSearchParams(params).toString();
    const res = await request(url, {
      method: "GET",
      headers: { "x-publishable-api-key": key },
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) throw Error("Lab API check failed: " + path + " (" + res.status + ")");
    return res.json();
  }

  // A fresh device selects the first region. A different first one invalidates the run.
  const { regions } = await get("/store/regions");
  const region = regions?.[0];
  assert(
    region?.id && region.currency_code === "eur",
    "Expected first region EUR in Spain fixture",
  );
  const { sellers } = await get("/store/sellers", { fields: "id,handle" });
  const ids = new Set();
  for (const [suffix, variant] of [
    ["A2", "01"],
    ["B2", "02"],
  ]) {
    const seller = sellers.find((s) => s.handle === "agestyles-lab-" + suffix.toLowerCase());
    assert(seller?.id && !ids.has(seller.id), "Two distinct lab sellers required");
    ids.add(seller.id);
    const { offers } = await get("/store/offers", {
      region_id: region.id,
      seller_id: seller.id,
      limit: "100",
      fields: "+in_stock,+calculated_price,*seller",
    });
    assert(
      offers.some(
        (o) => o.id && o.sku === "AGESTYLES-LAB-" + suffix + "-COMMON-" + variant && o.in_stock,
      ),
      "Mixed checkout offer missing or unavailable",
    );
  }
  await get("/store/agestyles/home", { region_id: region.id });
  const { products } = await get("/store/agestyles/catalog", {
    region_id: region.id,
    q: "Meridian",
  });
  assert(
    products.some(
      (p) =>
        p.id &&
        p.handle === "meridian-twin-strap-buckle-sandal" &&
        p.offers_count >= 2 &&
        [...ids].every((id) => p.sellers.some((s) => s.id === id)),
    ),
    "Both sellers must appear on the same visible catalog card",
  );
  return "Seed/catalog OK. Stop at unsent address: EUR/Spain shipping does not cover Cuba.";
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(await checkAndroidLab(process.env));
}
