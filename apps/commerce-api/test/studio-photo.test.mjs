import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { studioPhoto } from "../src/lib/studio-photo.ts";

const photo = await sharp({
  create: { width: 200, height: 200, channels: 3, background: "#b01630" },
})
  .png()
  .toBuffer();
function mask(size) {
  return sharp(
    Buffer.from(
      `<svg width="100" height="100"><rect width="5" height="5"/><rect x="10" y="10" width="${size}" height="${size}"/></svg>`,
    ),
  )
    .png()
    .toBuffer();
}
test("studio centers the main silhouette, preserves original colors and drops stray pixels", async () => {
  const output = await studioPhoto(photo, await mask(80));
  const { data, info } = await sharp(output)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  assert.equal(info.width, 1200);
  assert.equal(info.height, 1200);
  const pixel = (x, y) => data.subarray((1200 * y + x) * 3, (1200 * y + x) * 3 + 3).toString("hex");
  assert.equal(pixel(0, 0), "edf0f2");
  for (const x of [145, 600, 1055]) assert.equal(pixel(x, 600), "b01630");
  assert.notEqual(pixel(600, 1100), "edf0f2");
});
test("studio rejects tiny prints and missing segmentation", async () => {
  await assert.rejects(studioPhoto(photo, await mask(20)), /studio_incomplete_subject/);
  await assert.rejects(
    studioPhoto(photo, await sharp(photo).ensureAlpha().png().toBuffer()),
    /studio_incomplete_subject/,
  );
});
