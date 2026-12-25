import assert from "node:assert/strict";
import test from "node:test";
import { LEGACY_PHOTO_HOST } from "../src/lib/photo-sizes.ts";
import { canResize, photoUrl } from "../src/lib/photo.ts";

const own = "https://api.test/agestyles-product-media/1795054719685-batidora.jpg";
const legacy = `https://${LEGACY_PHOTO_HOST}/storage/v1/object/public/a.jpg`;

test("own media uses the copies made on upload", () => {
  assert.equal(photoUrl(own, 400), own.replace(".jpg", "__w400.webp"));
  assert.equal(photoUrl(own, 640), own.replace(".jpg", "__w800.webp"));
  assert.equal(photoUrl(own, 1600), own.replace(".jpg", "__w1600.webp"));
});

test("photos of the previous catalog go through the optimizer", () => {
  assert.equal(photoUrl(legacy, 400), `/_next/image?url=${encodeURIComponent(legacy)}&w=400&q=75`);
});

test("any other photo is left as it is", () => {
  assert.equal(canResize("https://otro.test/a.jpg"), false);
  assert.equal(photoUrl("https://otro.test/a.jpg", 400), "https://otro.test/a.jpg");
});
