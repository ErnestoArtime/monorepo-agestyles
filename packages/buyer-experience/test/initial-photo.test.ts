import assert from "node:assert/strict";
import test from "node:test";
import { initialPhotoIndex } from "../src/lib/initial-photo.ts";

const first = "https://media.example/agestyles-product-media/123-a.png";
const second = "https://media.example/agestyles-product-media/123-b.jpg";
const third = "https://outside.example/photo.jpg";

test("opens the actual card photo, even when the available detail images are larger", () => {
  assert.equal(
    initialPhotoIndex(
      [first, second, third],
      "https://media.example/agestyles-product-media/123-b__w400.webp",
    ),
    1,
  );
  assert.equal(initialPhotoIndex([first, second, third], third), 2);
});

test("missing or foreign photo uses the first photo, not an arbitrary product's image", () => {
  assert.equal(initialPhotoIndex([first, second], third), 0);
  assert.equal(initialPhotoIndex([first, second]), 0);
  assert.equal(initialPhotoIndex([], second), 0);
});
