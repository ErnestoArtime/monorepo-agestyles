import assert from "node:assert/strict";
import test from "node:test";
import {
  photoColumns,
  photoSlot,
  photoDragTarget,
  displacedPhotoIndex,
  photoGridHeight,
  photoDropFrame,
  photoDragIdentity,
  photoDragOriginalIndex,
  photoOrderAfterDrop,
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

test("grid height includes the add tile and its wrapped row without changing slot size", () => {
  assert.equal(photoGridHeight(0, 4), 0);
  assert.equal(photoGridHeight(4, 4), 56);
  assert.equal(photoGridHeight(5, 4), 120);
  assert.equal(photoGridHeight(7, 2), 248);
});

function verifyLanding({ from, to, columns, dx, dy }) {
  const order = [a.url, b.url, c.url, d.url];
  const next = photoOrderAfterDrop(order, from, to);
  assert.deepEqual(
    next,
    movePhotoTo([a, b, c, d], order[from], to).map(({ url }) => url),
  );
  const oldIdentity = photoDragIdentity("product:columns", order);
  const newIdentity = photoDragIdentity("product:columns", next);
  const origin = photoSlot(from, columns);
  const destination = photoSlot(to, columns);
  const initial = photoDropFrame(from, from, to, dx, dy, columns, 0);
  assert.deepEqual(initial, {
    x: origin.x + dx,
    y: origin.y + dy,
    offsetX: origin.x + dx - destination.x,
    offsetY: origin.y + dy - destination.y,
  });
  // Repeat for a full series of frames, swapping React's order in the middle.
  // Every neighbour has zero relative offset and the released photo converges
  // monotonically from the exact pointer position, independent of that swap.
  let preceding = Infinity;
  for (let frame = 0; frame <= 60; frame++) {
    const progress = frame / 60;
    const renderedOrder = frame < 17 ? order : next;
    const identity = frame < 17 ? oldIdentity : newIdentity;
    for (const url of renderedOrder) {
      const index = photoDragOriginalIndex(url, identity, oldIdentity, newIdentity, order);
      const position = photoDropFrame(index, from, to, dx, dy, columns, progress);
      const target = photoSlot(next.indexOf(url), columns);
      if (index === from) {
        const remaining = Math.hypot(position.offsetX, position.offsetY);
        assert.ok(remaining <= preceding + 1e-9);
        preceding = remaining;
      } else {
        assert.deepEqual(position, { ...target, offsetX: 0, offsetY: 0 });
      }
      // Re-rendering the exact same frame with either identity cannot double the offset.
      const oldIndex = photoDragOriginalIndex(url, oldIdentity, oldIdentity, newIdentity, order);
      assert.deepEqual(position, photoDropFrame(oldIndex, from, to, dx, dy, columns, progress));
    }
  }
  const reduced = photoDropFrame(from, from, to, dx, dy, columns, 1);
  assert.deepEqual(reduced, { ...destination, offsetX: 0, offsetY: 0 });
  assert.equal(
    photoDragOriginalIndex(
      order[from],
      "changed-grid-or-membership",
      oldIdentity,
      newIdentity,
      order,
    ),
    -1,
  );
}

test("adjacent landing holds its finger offset while neighbours snap into committed slots", () => {
  verifyLanding({ from: 0, to: 1, columns: 4, dx: 47, dy: 8 });
});

test("multi-slot landing works backward and forward without a rebound after React reorders", () => {
  verifyLanding({ from: 0, to: 3, columns: 4, dx: 173, dy: 7 });
  verifyLanding({ from: 3, to: 0, columns: 4, dx: -180, dy: -5 });
});

test("cross-row landing compensates both x and y in either direction", () => {
  verifyLanding({ from: 0, to: 3, columns: 2, dx: 51, dy: 48 });
  verifyLanding({ from: 3, to: 0, columns: 2, dx: -54, dy: -59 });
});

test("cancelled or unchanged drop returns to its original slot and never changes order", () => {
  verifyLanding({ from: 2, to: 2, columns: 2, dx: -14, dy: 11 });
});
