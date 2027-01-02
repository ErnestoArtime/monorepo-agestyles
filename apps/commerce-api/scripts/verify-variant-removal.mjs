import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { SellerRole } from "@mercurjs/types";

const base = process.env.EXPO_PUBLIC_MEDUSA_URL;
const key = process.env.EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY;
const seededPassword = process.env.AGESTYLES_LAB_SEEDED_PASSWORD;
assert.equal(
  process.env.AGESTYLES_CI_DISPOSABLE,
  "true",
  "This verifier may only run against disposable CI data",
);
assert.equal(base, "http://127.0.0.1:19081", "Use the local disposable Mercur API only");
assert(key?.startsWith("pk_"), "Set the disposable publishable API key");
assert(seededPassword?.length >= 12, "Set the disposable seller password");

const runId = randomUUID();
const storefrontHeaders = { "x-publishable-api-key": key };

async function request(path, { method = "GET", headers = {}, body } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: { ...headers, ...(body && { "content-type": "application/json" }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data;
  try {
    data = await response.json();
  } catch {
    data = undefined;
  }
  return { status: response.status, data };
}

async function expectStatus(path, options, status) {
  const result = await request(path, options);
  assert.equal(
    result.status,
    status,
    `${options?.method ?? "GET"} ${path}: ${result.data?.message ?? result.status}`,
  );
  return result.data;
}

async function authenticate(credentials, register = false) {
  const { token } = await expectStatus(
    `/auth/member/emailpass${register ? "/register" : ""}`,
    { method: "POST", body: credentials },
    200,
  );
  assert(token);
  return { authorization: `Bearer ${token}` };
}

const { sellers } = await expectStatus(
  "/store/sellers?fields=id,name",
  { headers: storefrontHeaders },
  200,
);
const store = sellers.find(({ name }) => name === "Sole Society");
assert(store?.id, "The seeded Sole Society store is required");
const ownerHeaders = {
  ...(await authenticate({ email: "seller@mercur.dev", password: seededPassword })),
  "x-seller-id": store.id,
};
const { seller_member: owner } = await expectStatus(
  "/vendor/members/me?fields=id,is_owner,permissions",
  { headers: ownerHeaders },
  200,
);
assert(owner.is_owner);
assert.equal(owner.permissions?.products, "manage");

const { products } = await expectStatus(
  "/vendor/products?limit=100&fields=id,title,variants.id,variants.title",
  { headers: ownerHeaders },
  200,
);
const product = products.find((candidate) => candidate.variants?.some((variant) => variant.id));
const variant = product?.variants?.find(({ id }) => id);
assert(product?.id && variant?.id, "A seeded seller product with a variant is required");

const membersPath = `/vendor/sellers/${store.id}/members`;
const actors = [];

async function createActor(slug, role) {
  const credentials = { email: `${slug}+${runId}@agestyles.example`, password: randomUUID() };
  const { member_invite: invite } = await expectStatus(
    membersPath,
    { method: "POST", headers: ownerHeaders, body: { email: credentials.email, role_id: role } },
    201,
  );
  assert(invite.token);
  await expectStatus(
    "/vendor/members/invites/accept",
    {
      method: "POST",
      headers: await authenticate(credentials, true),
      body: { invite_token: invite.token, first_name: "AgeStyles CI" },
    },
    200,
  );
  const headers = { ...(await authenticate(credentials)), "x-seller-id": store.id };
  const { seller_member: membership } = await expectStatus(
    "/vendor/members/me?fields=id,is_owner,permissions",
    { headers },
    200,
  );
  actors.push({ headers, membership });
  return headers;
}

try {
  const inventoryManagerHeaders = await createActor(
    "variant-inventory",
    SellerRole.INVENTORY_MANAGEMENT,
  );
  const readerHeaders = await createActor("variant-reader", SellerRole.SUPPORT);
  const path = `/vendor/products/${product.id}/variants/${variant.id}`;

  for (const [name, headers] of [
    ["inventory manager", inventoryManagerHeaders],
    ["read-only member", readerHeaders],
  ]) {
    const result = await request(path, { method: "DELETE", headers });
    assert.equal(result.status, 403, `${name} must not remove a product variant`);
    assert.equal(result.data?.code, "MISSING_PERMISSION");
  }

  const removal = await expectStatus(path, { method: "DELETE", headers: ownerHeaders }, 202);
  assert(removal.product_change?.id, "Owner removal must create a reviewable product change");
  console.log("PASS: only the store owner can request variant removal; CI data is disposable");

  const storeAdminHeaders = await createActor("catalog-admin", SellerRole.SELLER_ADMINISTRATION);
  const publicationPath = "/vendor/agestyles/products";
  // AG-222: imported garments have an exclusive Talla axis, separate from the shared size list.
  const { product_attributes } = await expectStatus(
    "/vendor/product-attributes?limit=200&fields=id,name,metadata,is_variant_axis,product_id,*values",
    { headers: ownerHeaders },
    200,
  );
  const sizes = product_attributes.find((a) => !a.product_id && a.name === "Talla de camiseta");
  assert(sizes?.id && sizes.metadata?.agestyles_codifier === "size");
  const { product: shirt } = await expectStatus(
    publicationPath,
    {
      method: "POST",
      headers: ownerHeaders,
      body: {
        title: "Camiseta AG-222 " + runId,
        attributes: [
          { title: "Talla", type: "multi_select", is_variant_axis: true, values: ["L"] },
        ],
        variants: [{ title: "L", options: { Talla: "L" } }],
      },
    },
    201,
  );
  const addSize = (value, status) =>
    expectStatus(
      publicationPath + "/" + shirt.id + "/changes",
      {
        method: "POST",
        headers: ownerHeaders,
        body: {
          variants: { size_list_id: sizes.id, add: [{ title: value, options: { Talla: value } }] },
        },
      },
      status,
    );
  await addSize("42", 400);
  const added = await addSize("M", 200);
  assert.equal(added.status, "applied");
  const { variants } = await expectStatus(
    "/vendor/products/" +
      shirt.id +
      "/variants?limit=100&fields=id,title,options.value,options.option.title",
    { headers: ownerHeaders },
    200,
  );
  assert.deepEqual(
    variants.map((v) => v.options.find((o) => o.option.title === "Talla")?.value).sort(),
    ["L", "M"],
  );
  console.log("PASS: new sizes on imported garments retain the original variant");
  const entry = { title: `Ficha AG-86 ${runId}`, variants: [{ title: "Única" }] };
  for (const headers of [inventoryManagerHeaders, readerHeaders]) {
    await expectStatus(publicationPath, { method: "POST", headers, body: entry }, 403);
  }
  const otherStore = sellers.find(({ name }) => name === "Kickz Corner");
  assert(otherStore?.id, "The other seeded store is required");
  await expectStatus(
    publicationPath,
    {
      method: "POST",
      headers: { ...storeAdminHeaders, "x-seller-id": otherStore.id },
      body: entry,
    },
    403,
  );

  const { product: proposal } = await expectStatus(
    publicationPath,
    {
      method: "POST",
      headers: storeAdminHeaders,
      body: entry,
    },
    201,
  );
  // The store's administration runs it like its owner (AG-248).
  assert.equal(proposal.status, "published");
  const { product: published } = await expectStatus(
    publicationPath,
    { method: "POST", headers: ownerHeaders, body: { ...entry, title: entry.title + " titular" } },
    201,
  );
  assert.equal(published.status, "published");
  const changes = publicationPath + "/" + published.id + "/changes";
  const direct = await expectStatus(
    changes,
    { method: "POST", headers: ownerHeaders, body: { title: "Cambio directo " + runId } },
    200,
  );
  assert.equal(direct.status, "applied");
  const reviewed = await expectStatus(
    changes,
    {
      method: "POST",
      headers: storeAdminHeaders,
      body: { title: "Cambio de Administración " + runId },
    },
    200,
  );
  assert.equal(reviewed.status, "applied");
  await expectStatus(
    changes,
    { method: "POST", headers: readerHeaders, body: { title: "Sin permiso " + runId } },
    403,
  );
  const detail = `/vendor/products/${published.id}?fields=id,status`;
  const { product: saved } = await expectStatus(detail, { headers: ownerHeaders }, 200);
  assert.equal(saved.status, "published");
  const { seller_members: memberships } = await expectStatus(
    "/vendor/sellers?limit=50",
    { headers: ownerHeaders },
    200,
  );
  const secondStore = memberships.find(
    ({ seller }) => seller?.handle === "agestyles-lab-a2",
  )?.seller;
  assert(secondStore?.id, "The owner's second store is required");
  await expectStatus(
    detail,
    {
      headers: { ...ownerHeaders, "x-seller-id": secondStore.id },
    },
    404,
  );
  console.log("PASS: only who runs the store publishes and directly edits its exclusive products");

  // AG-306: a draft gets a publication date only when its shop really publishes it.
  // Everything below runs on the disposable CI marketplace.
  const publicationKey = "agestyles_first_published_at";
  const { info } = await expectStatus(
    "/vendor/agestyles/store-info",
    { headers: ownerHeaders },
    200,
  );
  if (!info.whatsapp && !info.phones.length)
    await expectStatus(
      "/vendor/agestyles/store-info",
      {
        method: "POST",
        headers: ownerHeaders,
        body: { ...info, phones: ["+12025550100"] },
      },
      200,
    );
  const { product: draft } = await expectStatus(
    publicationPath,
    {
      method: "POST",
      headers: ownerHeaders,
      body: {
        title: "Novedad AG-306 " + runId,
        draft: true,
        variants: [{ title: "Única" }],
        sale: { price: 12, stock: 1 },
      },
    },
    201,
  );
  assert.equal(draft.status, "draft");
  const draftDetail = "/vendor/products/" + draft.id + "?fields=id,status,created_at,metadata";
  const readDraft = async () =>
    (await expectStatus(draftDetail, { headers: ownerHeaders }, 200)).product;
  const before = await readDraft();
  assert.equal(before.metadata?.[publicationKey], undefined);
  const draftChanges = publicationPath + "/" + draft.id + "/changes";
  const started = Date.now();
  const publish = () =>
    expectStatus(
      draftChanges,
      {
        method: "POST",
        headers: ownerHeaders,
        body: { publish: true },
      },
      200,
    );
  await publish();
  const first = await readDraft();
  assert.equal(first.status, "published");
  const date = first.metadata?.[publicationKey];
  assert(
    Date.parse(date) >= started - 1000 && Date.parse(date) <= Date.now(),
    "The publication date comes from the server",
  );
  await publish();
  await expectStatus(
    draftChanges,
    {
      method: "POST",
      headers: ownerHeaders,
      body: { title: "Editado AG-306 " + runId },
    },
    200,
  );
  assert.equal((await readDraft()).metadata?.[publicationKey], date);
  const forged = await request("/vendor/products/" + draft.id, {
    method: "POST",
    headers: ownerHeaders,
    body: { metadata: { [publicationKey]: "2099-01-01T00:00:00Z" } },
  });
  assert(
    forged.status >= 400 && forged.status < 500,
    "A seller cannot change the publication date",
  );
  assert.equal((await readDraft()).metadata?.[publicationKey], date);
  await expectStatus(
    draftChanges,
    {
      method: "POST",
      headers: ownerHeaders,
      body: { action: "hide" },
    },
    200,
  );
  await publish();
  assert.equal(
    (await readDraft()).metadata?.[publicationKey],
    date,
    "Re-listing does not make it new",
  );
  const { regions } = await expectStatus(
    "/store/regions?limit=1",
    { headers: storefrontHeaders },
    200,
  );
  assert(regions[0]?.id);
  const publicList = await expectStatus(
    "/store/agestyles/catalog?sort=newest&region_id=" + encodeURIComponent(regions[0].id),
    { headers: storefrontHeaders },
    200,
  );
  assert(Array.isArray(publicList.products));
  console.log(
    "PASS: AG-306 first publication, retry, edit, protected date, re-listing and public catalog",
  );
  // AG-307: receive a new unit after truly depleting a previously published product.
  const { product: newer } = await expectStatus(
    publicationPath,
    {
      method: "POST",
      headers: ownerHeaders,
      body: {
        title: "Editado AG-306 " + runId + " comparador",
        variants: [{ title: "Única" }],
        sale: { price: 12, stock: 1 },
      },
    },
    201,
  );
  const { product: withInventory } = await expectStatus(
    "/vendor/products/" +
      draft.id +
      "?fields=id,variants.id,variants.inventory_items.inventory_item_id",
    { headers: ownerHeaders },
    200,
  );
  const itemId = withInventory.variants?.[0]?.inventory_items?.[0]?.inventory_item_id;
  assert(itemId, "Draft's physical inventory item required for restock");
  const { inventory_levels: levels } = await expectStatus(
    "/vendor/inventory-items/" +
      itemId +
      "/location-levels?fields=location_id,stocked_quantity,reserved_quantity",
    { headers: ownerHeaders },
    200,
  );
  assert.equal(levels.length, 1, "Synthetic product uses just one warehouse");
  assert.equal(Number(levels[0].stocked_quantity), 1);
  const move = (type, quantity, attempt) =>
    expectStatus(
      "/vendor/agestyles/inventory-movements",
      {
        method: "POST",
        headers: ownerHeaders,
        body: {
          inventory_item_id: itemId,
          location_id: levels[0].location_id,
          type,
          quantity,
          reason: "Recepción AG-307 CI",
          request_id: attempt,
        },
      },
      201,
    );
  const list = (offset = 0, limit = 20) =>
    expectStatus(
      "/store/agestyles/catalog?" +
        new URLSearchParams({
          sort: "newest",
          region_id: regions[0].id,
          seller_id: store.id,
          q: "Editado AG-306 " + runId,
          offset: String(offset),
          limit: String(limit),
        }),
      { headers: storefrontHeaders },
      200,
    );
  const initial = await list();
  assert.equal(initial.products.find((p) => p.id === draft.id)?.restocked_at ?? null, null);
  assert(
    initial.products.findIndex((p) => p.id === newer.id) <
      initial.products.findIndex((p) => p.id === draft.id),
  );
  await move("baja", 1, "ag307-out-" + runId);
  const attempt = "ag307-in-" + runId;
  const firstIn = await move("alta", 2, attempt);
  const repeatedIn = await move("alta", 2, attempt);
  assert.equal(firstIn.inventory_movement.id, repeatedIn.inventory_movement.id);
  const stocked = await list();
  const restored = stocked.products.find((p) => p.id === draft.id);
  assert(Date.parse(restored?.restocked_at) >= Date.parse(date));
  assert.equal(restored.publication_at, date);
  assert.equal(stocked.products[0].id, draft.id);
  assert.equal((await list(0, 1)).products[0].id, draft.id);
  const restockDate = restored.restocked_at;
  await move("alta", 1, "ag307-normal-" + runId);
  assert.equal((await list()).products.find((p) => p.id === draft.id)?.restocked_at, restockDate);
  console.log(
    "PASS: AG-307 real receipt moves the older listing to the front, idempotent and paginated; ordinary replenishment preserves its date",
  );
} finally {
  for (const actor of actors.reverse()) {
    await expectStatus(
      `${membersPath}/${actor.membership.id}`,
      {
        method: "DELETE",
        headers: ownerHeaders,
      },
      200,
    );
  }
}
