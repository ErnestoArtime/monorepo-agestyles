import assert from "node:assert/strict";
import { test } from "node:test";
import { cardImageUrls } from "../src/lib/card-image-urls.ts";
import { mediaVariant } from "@agestyles/api-client/media";

const own = (index: number) => `https://media.test/agestyles-product-media/123456-${index}.jpg`;

test("card images keep the cover and deduplicate resolved URLs without changing external media", () => {
  assert.deepEqual(
    cardImageUrls(own(1), [
      { url: own(1) },
      { url: " https://external.test/photo.jpg " },
      { url: null },
      { url: "  " },
      { url: own(2) },
    ]),
    [mediaVariant(own(1), 400), "https://external.test/photo.jpg", mediaVariant(own(2), 400)],
  );
  assert.deepEqual(cardImageUrls(undefined, null), []);
});

test("card image work stops at twelve distinct URLs, preserving original order", () => {
  const photos = Array.from({ length: 30 }, (_, index) => ({ url: own(index) }));
  const cover = own(100);
  const expected = [cover, ...photos.map((item) => item.url)]
    .map((url) => mediaVariant(url, 400))
    .slice(0, 12);
  assert.deepEqual(cardImageUrls(cover, photos), expected);
  // Duplicates from the original cover must not consume a slot.
  assert.deepEqual(cardImageUrls(cover, [{ url: cover }, ...photos]), expected);
});
