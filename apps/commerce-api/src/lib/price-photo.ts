import { join } from "node:path";
import sharp from "sharp";

/**
 * «Foto con precio» (AG-227): the product's real photo with its price in a band, 1080×1350, a
 * shape WhatsApp and Instagram show whole. Built on the server so it is the same everywhere.
 *
 * The API image has no fonts installed, so an SVG `<text>` would come out as empty boxes. Pango
 * reads this file instead (Liberation Sans, SIL OFL 1.1, with its licence next to it).
 */
const FONT = join(process.cwd(), "assets/fonts/LiberationSans-Bold.ttf");
const WIDTH = 1080;
const HEIGHT = 1350;
const PADDING = 48;
const GAP = 26;
const BAND = "#17283D";
const MAX_PIXELS = 60_000_000;

/** Pango reads the text as markup; emojis and control characters have no glyph in the font. */
export const escapeMarkup = (value: string) =>
  value
    .replace(/\p{Extended_Pictographic}|\p{Cc}|\p{Cs}|\u200d|\ufe0f/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

type Layer = { input: Buffer; width: number; height: number };

async function draw(value: string, size: number, color: string, width?: number): Promise<Layer> {
  const { data, info } = await sharp({
    text: {
      text: `<span foreground="${color}">${escapeMarkup(value)}</span>`,
      font: `Liberation Sans Bold ${size}`,
      fontfile: FONT,
      dpi: 72,
      rgba: true,
      ...(width ? { width, wrap: "word-char" as const } : {}),
    },
  })
    .png()
    .toBuffer({ resolveWithObject: true });
  return { input: data, width: info.width, height: info.height };
}

/** One line, smaller when it does not fit. */
async function oneLine(value: string, size: number, color: string) {
  const layer = await draw(value, size, color);
  const room = WIDTH - PADDING * 2;
  return layer.width <= room
    ? layer
    : draw(value, Math.floor((size * room) / layer.width), color, room);
}

/** Up to two lines; a longer name ends in «…». */
async function twoLines(value: string, size: number, color: string) {
  const room = WIDTH - PADDING * 2;
  let text = value.slice(0, 120);
  for (;;) {
    const layer = await draw(text === value ? text : `${text}…`, size, color, room);
    if (layer.height <= size * 2.6 || text.length <= 10) return layer;
    text = text.slice(0, -8).trimEnd();
  }
}

export async function pricePhoto(input: {
  photo: Buffer;
  /** Empty when the store prefers the photo without it. */
  name?: string;
  prices: string[];
  store: string;
  position: "top" | "bottom";
}): Promise<Buffer> {
  const [price, second] = input.prices;
  const layers: Layer[] = [];
  if (input.name && escapeMarkup(input.name))
    layers.push(await twoLines(input.name, 46, "#FFFFFF"));
  if (price) layers.push(await oneLine(price, 96, "#FFFFFF"));
  if (second) layers.push(await oneLine(second, 60, "#FFFFFF"));
  if (escapeMarkup(input.store)) layers.push(await oneLine(input.store, 34, "#D2B88F"));
  const band =
    PADDING * 2 + layers.reduce((sum, { height }) => sum + height, 0) + GAP * (layers.length - 1);
  const area = HEIGHT - band;
  const top = input.position === "top";

  const photo = await sharp(input.photo, { limitInputPixels: MAX_PIXELS })
    .rotate()
    .resize(WIDTH, WIDTH * 2, { fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#FFFFFF" })
    .png({ compressionLevel: 1 })
    .toBuffer();
  // The whole product is seen: what the photo does not cover is filled with itself, blurred.
  const filled = await sharp(photo).resize(54, 40, { fit: "cover" }).blur(3).png().toBuffer();
  const [backdrop, whole] = await Promise.all([
    sharp(filled).resize(WIDTH, area, { fit: "fill" }).png({ compressionLevel: 1 }).toBuffer(),
    sharp(photo)
      .resize(WIDTH, area, { fit: "inside" })
      .png({ compressionLevel: 1 })
      .toBuffer({ resolveWithObject: true }),
  ]);
  const offset = top ? band : 0;
  let line = (top ? 0 : area) + PADDING;
  return sharp({ create: { width: WIDTH, height: HEIGHT, channels: 3, background: BAND } })
    .composite([
      { input: backdrop, left: 0, top: offset },
      {
        input: whole.data,
        left: Math.floor((WIDTH - whole.info.width) / 2),
        top: offset + Math.floor((area - whole.info.height) / 2),
      },
      ...layers.map(({ input: layer, height }) => {
        const placed = { input: layer, left: PADDING, top: line };
        line += height + GAP;
        return placed;
      }),
    ])
    .jpeg({ quality: 86, mozjpeg: true })
    .toBuffer();
}
