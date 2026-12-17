// QA only: validate the gallery through the same Medusa Store listing used by buyers.
const key = process.env.AGESTYLES_GALLERY_QA_KEY;
if (!key?.startsWith("pk_")) {
  throw new Error("Set AGESTYLES_GALLERY_QA_KEY to the disposable lab publishable key");
}
const fixtures = [
  ["meridian-twin-strap-buckle-sandal", 3],
  ["meridian-clog-slide", 2],
  ["cloudpeak-golden-slide", 1],
];
const assetOrigin = "http://127.0.0.1:19482";
for (const [handle, count] of fixtures) {
  const listing = new URL("/store/products", "http://127.0.0.1:19081");
  listing.search = new URLSearchParams({ handle, fields: "id,handle,thumbnail,*images" });
  const res = await fetch(listing, {
    headers: { "x-publishable-api-key": key },
    redirect: "error",
    signal: AbortSignal.timeout(5_000),
  });
  if (!res.ok) throw new Error(`Store API returned HTTP ${res.status} for ${handle}`);
  const { products } = await res.json();
  const product = products?.[0];
  const images = product?.images?.map(({ url }) => new URL(url));
  if (products?.length !== 1 || product.handle !== handle || images?.length !== count) {
    throw new Error(`Unexpected Store API gallery size for ${handle}`);
  }
  if (new Set(images.map(({ pathname }) => pathname)).size !== count) {
    throw new Error(`Duplicate gallery images for ${handle}`);
  }
  if (product.thumbnail !== images.find((image) => image.pathname === `/${handle}-1.png`)?.href) {
    throw new Error(`The cover is not the first photo for ${handle}`);
  }
  for (const image of images) {
    if (
      !["http://127.0.0.1:19482", "http://10.0.2.2:19482"].includes(image.origin) ||
      image.search ||
      image.hash ||
      !Array.from({ length: count }, (_, i) => `/${handle}-${i + 1}.png`).includes(image.pathname)
    ) {
      throw new Error(`Non-fixture media URL in Store API for ${handle}`);
    }
    const media = await fetch(new URL(image.pathname, assetOrigin), {
      redirect: "error",
      signal: AbortSignal.timeout(5_000),
    });
    if (!media.ok || media.headers.get("content-type") !== "image/png") {
      throw new Error(`Fixture PNG is not served for ${handle}`);
    }
    const png = new Uint8Array(await media.arrayBuffer());
    const magic = [137, 80, 78, 71, 13, 10, 26, 10];
    if (png.length < 24 || !magic.every((byte, i) => png[i] === byte)) {
      throw new Error(`Invalid fixture PNG for ${handle}`);
    }
    const header = new DataView(png.buffer);
    if (header.getUint32(16) !== 512 || header.getUint32(20) !== 384) {
      throw new Error(`Unexpected fixture dimensions for ${handle}`);
    }
  }
  console.info(`Store listing verified: ${handle} · ${count} local images`);
}
