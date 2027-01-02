import assert from "node:assert/strict";
import test from "node:test";
import {
  FIRST_PUBLISHED_AT,
  LEGACY_PUBLISHED_AT,
  firstPublicationPatch,
  hasPublicationMetadata,
  publicationDate,
  publicationEvidence,
  readPublicationEvidence,
  validPublicationDate,
} from "../src/lib/product-publication.ts";

const older = "2026-08-01T12:00:00.000Z";
const later = "2026-12-31T12:00:00.000Z";
const draft = { created_at: older };
const row = (product_id, status, previous_status, confirmed_at, extra = {}) => ({
  product_id,
  applied: true,
  details: { status, previous_status },
  product_change: { status: "confirmed", confirmed_at },
  ...extra,
});

test("old draft gets the current UTC publication date and never a new date on a later publication", () => {
  const metadata = firstPublicationPatch(draft, undefined, new Date(later));
  assert.deepEqual(metadata, { [FIRST_PUBLISHED_AT]: later });
  const published = { ...draft, metadata, updated_at: "2027-01-01T16:00:00Z" };
  assert.equal(publicationDate(published), later);
  assert.deepEqual(firstPublicationPatch(published, undefined, new Date("2027-01-01Z")), {});
  assert.deepEqual(
    firstPublicationPatch({ ...draft, metadata: { agestyles_hidden_by_plan: {} } }, undefined),
    {},
  );
});

test("confirmed moderation supplies its historical date; old withdrawals never become recent", () => {
  const evidence = publicationEvidence([
    row("moderated", "published", "proposed", later),
    row("moderated", "draft", "published", "2027-01-01T13:00:00Z"),
    row("moderated", "published", "draft", "2027-01-01T15:00:00Z"),
    row("unknown", "draft", "published", older),
    row("unknown", "published", "draft", later),
    row("future", "published", "proposed", later, { applied: false }),
    row("pending", "published", "proposed", later, {
      product_change: { status: "pending", confirmed_at: later },
    }),
  ]);
  assert.equal(publicationDate(draft, evidence.get("moderated")), later);
  assert.deepEqual(firstPublicationPatch(draft, evidence.get("moderated")), {});
  assert.equal(publicationDate(draft, evidence.get("unknown")), null);
  assert.deepEqual(firstPublicationPatch(draft, evidence.get("unknown")), {});
  assert.equal(evidence.has("future"), false);
  assert.equal(evidence.has("pending"), false);
});

test("preserve known legacy publication, reject invalid dates and reserve both keys from sellers", () => {
  const legacy = { ...draft, metadata: { [LEGACY_PUBLISHED_AT]: older } };
  assert.equal(publicationDate(legacy), older);
  assert.deepEqual(firstPublicationPatch(legacy, undefined), {});
  assert.equal(publicationDate({ ...draft, metadata: { [FIRST_PUBLISHED_AT]: "bad" } }), null);
  assert.equal(validPublicationDate("2026-02-30T12:00:00Z"), null);
  assert.equal(validPublicationDate("2026-08-01T08:00:00-04:00"), older);
  assert.equal(hasPublicationMetadata({ [FIRST_PUBLISHED_AT]: null }), true);
  assert.equal(hasPublicationMetadata({ [LEGACY_PUBLISHED_AT]: "" }), true);
  assert.equal(hasPublicationMetadata({ title: "Artículo" }), false);
});

test("loads audit only for bounded requested products, excluding pending or unrelated records", async () => {
  const ids = Array.from({ length: 201 }, (_, index) => "p" + index);
  const calls = [];
  const scope = {
    resolve: (key) => {
      assert.equal(key, "query");
      return {
        graph: async ({ entity, filters }) => {
          assert.equal(entity, "product_change_action");
          assert.equal(filters.action, "STATUS_CHANGE");
          assert.equal(filters.applied, true);
          calls.push(filters.product_id);
          return {
            data: [
              ...filters.product_id.map((id) => row(id, "published", "proposed", later)),
              row("not_requested", "published", "proposed", later),
            ],
          };
        },
      };
    },
  };
  const result = await readPublicationEvidence(scope, ids);
  assert.equal(result.size, 201);
  assert.deepEqual(
    calls.map((batch) => batch.length),
    [200, 1],
  );
  assert.equal(result.get("p200").date, later);
  assert.equal(result.has("not_requested"), false);
});
