import sharp from "sharp";

// Keep the largest connected silhouette, ignoring isolated background fragments.
function isolate(mask: Buffer, width: number, height: number) {
  const labels = new Int32Array(mask.length);
  const queue = new Int32Array(mask.length);
  let largest = 0,
    area = 0;
  for (let start = 0; start < mask.length; start++) {
    if (mask[start] < 96 || labels[start]) continue;
    const label = start + 1;
    let count = 0;
    const visit = (i: number) => {
      if (mask[i] >= 96 && !labels[i]) {
        labels[i] = label;
        queue[count++] = i;
      }
    };
    visit(start);
    for (let j = 0; j < count; j++) {
      const i = queue[j];
      if (i % width) visit(i - 1);
      if (i % width !== width - 1) visit(i + 1);
      if (i >= width) visit(i - width);
      if (i + width < mask.length) visit(i + width);
    }
    if (count > area) {
      area = count;
      largest = label;
    }
  }
  let left = width,
    top = height,
    right = 0,
    bottom = 0;
  for (let i = 0; i < mask.length; i++) {
    if (labels[i] !== largest) {
      mask[i] = 0;
      continue;
    }
    const x = i % width,
      y = Math.floor(i / width);
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  // ISNet can select just a small print on the chest of a shirt.
  if (
    area < mask.length * 0.1 ||
    area > mask.length * 0.98 ||
    right - left < width * 0.4 ||
    bottom - top < height * 0.4
  ) {
    throw new Error("studio_incomplete_subject");
  }
  return { left, top, width: right - left + 1, height: bottom - top + 1 };
}

export async function studioPhoto(original: Buffer, cutout: Buffer) {
  const {
    data: mask,
    info: { width, height },
  } = await sharp(cutout, { limitInputPixels: 2048 * 2048 })
    .extractChannel("alpha")
    .raw()
    .toBuffer({ resolveWithObject: true });
  const box = isolate(mask, width, height);
  const raw = { width, height, channels: 1 as const };
  const channel = await sharp(mask, { raw }).blur(0.75).greyscale().raw().toBuffer();
  const rgb = await sharp(original)
    .resize(width, height, { fit: "fill" })
    .removeAlpha()
    .toColourspace("srgb")
    .png()
    .toBuffer();
  const masked = await sharp(rgb).joinChannel(channel, { raw }).png().toBuffer();
  const { data: subject, info } = await sharp(masked)
    .extract(box)
    .resize(1000, 1000, { fit: "inside" })
    .png()
    .toBuffer({ resolveWithObject: true });
  const size = 1200;
  const left = Math.floor((size - info.width) / 2),
    top = Math.floor((size - info.height) / 2) - 6;
  const alpha = await sharp(subject)
    .extend({
      left,
      top,
      right: size - left - info.width,
      bottom: size - top - info.height,
      background: "#00000000",
    })
    .extractChannel(3)
    .png()
    .toBuffer();
  const canvas = (background: string) =>
    sharp({ create: { width: size, height: size, channels: 3, background } });
  async function shadow(radius: number, dy: number, strength: number) {
    const opacity = await sharp(alpha)
      .blur(radius)
      .linear(strength, 0)
      .greyscale()
      .raw()
      .toBuffer();
    const input = await canvas("#233144")
      .joinChannel(opacity, { raw: { width: size, height: size, channels: 1 } })
      .png()
      .toBuffer();
    return { input, left: 0, top: dy };
  }
  return canvas("#edf0f2")
    .composite([
      await shadow(24, 16, 0.18),
      await shadow(5, 4, 0.13),
      { input: subject, left, top },
    ])
    .png()
    .toBuffer();
}
