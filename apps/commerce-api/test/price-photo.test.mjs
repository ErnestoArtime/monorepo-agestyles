import assert from "node:assert/strict";
import test from "node:test";

// Like the API's Docker image: no system fonts at all. It has to be set before sharp loads.
process.env.FONTCONFIG_FILE = "/nonexistent/fonts.conf";
process.env.FONTCONFIG_PATH = "/nonexistent";
const { default: sharp } = await import("sharp");
const { escapeMarkup, pricePhoto } = await import("../src/lib/price-photo.ts");

const photo = await sharp({
  create: { width: 600, height: 800, channels: 3, background: "#b01630" },
})
  .png()
  .toBuffer();
const base = {
  photo,
  name: "Zapatillas <b>Ñandú</b> & «compañía» para caminar por La Habana todos los días del año",
  prices: ["28 USD", "14.000 CUP"],
  store: "Moda Malecón",
  position: "bottom",
};
const pixel = async (image, left, top) =>
  (await sharp(image).extract({ left, top, width: 1, height: 1 }).raw().toBuffer()).toString("hex");
const near = (hex, wanted) =>
  [0, 2, 4].every(
    (at) =>
      Math.abs(parseInt(hex.slice(at, at + 2), 16) - parseInt(wanted.slice(at, at + 2), 16)) < 9,
  );
/** Light pixels of the band: the letters. */
const ink = async (image, top, height) => {
  const data = await sharp(image)
    .extract({ left: 0, top, width: 1080, height })
    .greyscale()
    .raw()
    .toBuffer();
  return data.filter((value) => value > 200).length;
};

test("the photo is whole, with the band where the store wants it", async () => {
  const bottom = await pricePhoto(base);
  const { width, height, format } = await sharp(bottom).metadata();
  assert.deepEqual([width, height, format], [1080, 1350, "jpeg"]);
  assert.ok(near(await pixel(bottom, 540, 300), "b01630"));
  assert.ok(near(await pixel(bottom, 10, 1340), "17283d"));
  const top = await pricePhoto({ ...base, position: "top" });
  assert.ok(near(await pixel(top, 10, 10), "17283d"));
  assert.ok(near(await pixel(top, 540, 1200), "b01630"));
});

test("without system fonts the letters are still letters", async () => {
  // Empty boxes are the same for any text of the same length; letters are not.
  const draw = (price) => pricePhoto({ ...base, name: "", store: "", prices: [price] });
  const [thin, thick] = await Promise.all([draw("1111"), draw("8888")]);
  const [a, b] = await Promise.all([ink(thin, 1200, 150), ink(thick, 1200, 150)]);
  assert.ok(a > 500 && b > a * 1.3, `${a} ${b}`);
});

test("names are text, never markup", async () => {
  assert.equal(
    escapeMarkup(`<span>& "x" 🔥\n y</span>`),
    "&#60;span&#62;&#38; &#34;x&#34; y&#60;/span&#62;",
  );
  await pricePhoto({ ...base, name: "</span><b>&", store: "🔥" });
  await pricePhoto({ ...base, name: "A".repeat(300), prices: ["Desde 1.000.000.000.000.000 CUP"] });
});
