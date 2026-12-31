import assert from "node:assert/strict";
import test from "node:test";
import {
  photoColumns,
  photoSlot,
  photoDragTarget,
  displacedPhotoIndex,
} from "../lib/photo-drag.ts";
import { movePhotoTo, productMediaUpdate } from "../lib/product-media.ts";

const a = { id: "front", url: "front.jpg" };
const b = { id: "side", url: "side.jpg" };
const c = { id: "back", url: "back.jpg" };
const d = { id: "detail", url: "detail.jpg" };

test("gallery columns follow the actual width, with wrapping on narrow screens", () => {
  assert.equal(photoColumns(280), 4);
  assert.equal(photoColumns(120), 2);
  assert.deepEqual(photoSlot(2, 2), { x: 0, y: 64 });
  assert.equal(photoColumns(0), 1);
});

test("drop finds nearest photo across rows; add button can never be a target", () => {
  assert.equal(photoDragTarget(0, 5, 5, 4, 2), 0);
  assert.equal(photoDragTarget(0, 66, 64, 4, 2), 3);
  assert.equal(photoDragTarget(3, -64, -64, 4, 2), 0);
  assert.equal(photoDragTarget(0, 65, 128, 3, 2), 2);
});

test("other photos fill the gap rather than swapping only the end points", () => {
  assert.deepEqual(
    [1, 2, 3].map((index) => displacedPhotoIndex(index, 0, 3)),
    [0, 1, 2],
  );
  assert.deepEqual(
    [0, 1, 2].map((index) => displacedPhotoIndex(index, 3, 0)),
    [1, 2, 3],
  );
  assert.equal(displacedPhotoIndex(1, -1, -1), 1);
});

test("long moves preserve image identities, update cover and retain order through the existing save path", () => {
  const moved = movePhotoTo([a, b, c, d], d.url, 0);
  assert.deepEqual(moved, [d, a, b, c]);
  assert.deepEqual(productMediaUpdate([a, b, c, d], a.url, moved), {
    thumbnail: d.url,
    images: moved,
  });
  assert.deepEqual(movePhotoTo(moved, d.url, 3), [a, b, c, d]);
  assert.deepEqual(movePhotoTo(moved, d.url, 4), moved);
  assert.deepEqual(movePhotoTo(moved, "missing.jpg", 2), moved);
});
