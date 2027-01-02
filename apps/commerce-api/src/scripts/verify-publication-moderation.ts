import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import type { ExecArgs } from "@medusajs/framework/types";
import { ProductStatus } from "@medusajs/framework/utils";
import { linkProductsToSalesChannelWorkflow } from "@medusajs/medusa/core-flows";
import {
  confirmProductsWorkflow,
  createOffersWorkflow,
  createProductsWorkflow,
} from "@mercurjs/core/workflows";
import { readPublicationEvidence } from "../lib/product-publication";

/** Real Mercur 2.4.1 confirmation and buyer endpoint, only against disposable CI seed. */
export default async function ({ container }: ExecArgs) {
  const db = new URL(process.env.DATABASE_URL ?? "postgres://invalid");
  assert.equal(db.hostname, "127.0.0.1");
  assert.equal(db.port, "15472");
  assert.equal(db.pathname, "/agestyles_mercur_lab");
  assert.equal(process.env.AGESTYLES_CI_DISPOSABLE, "true");
  const query = container.resolve("query");
  const [
    {
      data: [seller],
    },
    {
      data: [member],
    },
    {
      data: [location],
    },
    {
      data: [profile],
    },
    {
      data: [channel],
    },
    {
      data: [region],
    },
    { data: keys },
  ] = await Promise.all([
    query.graph({
      entity: "seller",
      fields: ["id", "status"],
      filters: { handle: "agestyles-lab-a2" },
    }),
    query.graph({ entity: "member", fields: ["id"], filters: { email: "seller@mercur.dev" } }),
    query.graph({
      entity: "stock_location",
      fields: ["id"],
      filters: { name: "AgeStyles Lab A2 Test Warehouse" },
    }),
    query.graph({
      entity: "shipping_profile",
      fields: ["id"],
      filters: { name: "Marketplace Shipping" },
    }),
    query.graph({
      entity: "sales_channel",
      fields: ["id"],
      filters: { name: "Default Sales Channel" },
    }),
    query.graph({ entity: "region", fields: ["id"], filters: { currency_code: "eur" } }),
    query.graph({
      entity: "api_key",
      fields: ["token", "revoked_at"],
      filters: { type: "publishable" },
    }),
  ]);
  const key = keys.find((row) => !row.revoked_at)?.token;
  assert(
    seller?.id &&
      seller.status === "open" &&
      member?.id &&
      location?.id &&
      profile?.id &&
      channel?.id &&
      region?.id &&
      key,
  );
  const label = "AG306Moderacion" + randomBytes(5).toString("hex");
  const create = async (suffix: string, status: ProductStatus) => {
    const {
      result: [product],
    } = await createProductsWorkflow(container).run({
      input: {
        created_by: seller.id,
        products: [
          {
            title: label + " " + suffix,
            handle: (label + "-" + suffix).toLowerCase(),
            status,
            seller_ids: [seller.id],
            variants: [{ title: "Única" }],
          },
        ],
      },
    });
    return product.id;
  };
  const proposed = await create("Pendiente", ProductStatus.PROPOSED);
  const direct = await create("Directo", ProductStatus.PUBLISHED);
  const before = await readPublicationEvidence(container, [proposed]);
  assert.equal(before.has(proposed), false, "A proposal is not a publication");
  await new Promise((resolve) => setTimeout(resolve, 50));
  const started = Date.now();
  await confirmProductsWorkflow(container).run({ input: { product_ids: [proposed] } });
  // Enough candidate IDs to cross the real graph batch boundary. No artificial catalog writes.
  const ids = [...Array.from({ length: 201 }, (_, i) => "prod_ci_missing_" + i), proposed, direct];
  const begin = performance.now();
  const evidence = await readPublicationEvidence(container, ids);
  const date = evidence.get(proposed)?.date;
  assert(
    date && Date.parse(date) >= started - 1000 && Date.parse(date) <= Date.now(),
    "The real confirmed audit provides the publication date",
  );
  assert.equal(evidence.has("prod_ci_missing_0"), false);
  console.log("PASS: real audit over 203 IDs in " + Math.round(performance.now() - begin) + " ms");

  for (const id of [direct, proposed]) {
    const {
      data: [product],
    } = await query.graph({
      entity: "product",
      fields: ["id", "status", "sales_channels.id", "variants.id"],
      filters: { id },
    });
    assert.equal(product.status, "published");
    if (!(product.sales_channels ?? []).some((value) => value?.id === channel.id))
      await linkProductsToSalesChannelWorkflow(container).run({
        input: { id: channel.id, add: [id] },
      });
    const variant = product.variants?.[0];
    assert(variant?.id);
    const sku = "CI306-" + variant.id;
    await createOffersWorkflow(container).run({
      input: {
        offers: [
          {
            seller_id: seller.id,
            created_by: member.id,
            sku,
            variant_id: variant.id,
            shipping_profile_id: profile.id,
            inventory_items: [
              { sku, stock_levels: [{ location_id: location.id, stocked_quantity: 1 }] },
            ],
            prices: [{ amount: 12, currency_code: "eur" }],
          },
        ],
      },
    });
  }
  const url = new URL("http://127.0.0.1:19081/store/agestyles/catalog");
  url.searchParams.set("region_id", region.id);
  url.searchParams.set("q", label);
  url.searchParams.set("sort", "newest");
  url.searchParams.set("seller_id", seller.id);
  // The running API's index may have been built just before the approval.
  for (let attempt = 0; attempt < 37; attempt++) {
    const response = await fetch(url, { headers: { "x-publishable-api-key": key } });
    assert.equal(response.status, 200, "Public catalog with real audit");
    const page = (await response.json()) as {
      products: { id: string; publication_at: string | null }[];
    };
    const relevant = page.products.filter(({ id }) => id === proposed || id === direct);
    if (relevant.length === 2) {
      assert.deepEqual(
        relevant.map(({ id }) => id),
        [proposed, direct],
        "Approval after the newer creation wins",
      );
      assert.equal(relevant[0].publication_at, date);
      console.log("PASS AG-306: real approval ranks first in the public catalog: " + date);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  throw Error("The approved fixtures did not appear in the public catalog");
}
