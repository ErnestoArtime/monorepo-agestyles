import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExecArgs } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { updateProductsWorkflow } from "@medusajs/medusa/core-flows";
import sharp from "sharp";

const fixtures = [
  { handle: "meridian-twin-strap-buckle-sandal", views: 3, color: "#3e6f9e" },
  { handle: "meridian-clog-slide", views: 2, color: "#9f5946" },
  { handle: "cloudpeak-golden-slide", views: 1, color: "#8a7231" },
] as const;

type LabProduct = { id: string; thumbnail?: string | null; images?: { url: string }[] | null };
type GalleryTarget = (typeof fixtures)[number] & { product: LabProduct };

const labels = ["Lateral", "Superior", "Detalle"];
const shapes = [
  '<path d="M76 231c78-5 135-27 187-70 41-34 83-9 115 8l61 37c19 12 12 45-18 48l-296 12c-29 1-49-10-49-35Z"/><path d="M248 178l38 48m30-69 39 49" fill="none" stroke="#fff" stroke-width="13"/>',
  '<path d="M183 107c16-27 119-27 137 1 22 35 15 154-8 198-13 31-89 31-103 0-22-45-46-169-26-199Z"/><path d="M179 149h149m-138 52h133" fill="none" stroke="#fff" stroke-width="13"/>',
  '<rect x="115" y="125" width="282" height="163" rx="42"/><rect x="198" y="146" width="118" height="96" rx="16" fill="none" stroke="#fff" stroke-width="14"/><path d="M257 160v63" stroke="#fff" stroke-width="8"/>',
];

function render(color: string, index: number) {
  return sharp(
    Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 384" width="512" height="384">
      <rect width="512" height="384" fill="#f2f0ea"/>
      <rect width="512" height="11" fill="${color}"/>
      <g fill="${color}">${shapes[index]}</g>
      <text x="256" y="52" text-anchor="middle" font-family="sans-serif" font-size="18" fill="#302e2b">AgeStyles · PRUEBA</text>
      <text x="256" y="354" text-anchor="middle" font-family="sans-serif" font-size="27" fill="#302e2b">${index + 1} · ${labels[index]}</text>
    </svg>`),
  )
    .png()
    .toBuffer();
}

// Only the disposable DB used by the existing Mercur laboratory is accepted.
// Media URLs point to a local fixture server and never to commercial media storage.
export default async function seedLabProductGallery({ container }: ExecArgs) {
  const database = new URL(process.env.DATABASE_URL ?? "postgres://invalid/");
  if (
    process.env.AGESTYLES_GALLERY_FIXTURE !== "isolated" ||
    !["postgres:", "postgresql:"].includes(database.protocol) ||
    database.hostname !== "127.0.0.1" ||
    database.port !== "15472" ||
    database.pathname !== "/agestyles_mercur_lab" ||
    database.search ||
    database.hash
  ) {
    throw new Error("Refusing to seed a gallery outside the opted-in Mercur lab");
  }

  const origin = new URL(process.env.AGESTYLES_GALLERY_MEDIA_ORIGIN ?? "http://127.0.0.1:19482");
  if (
    !["127.0.0.1", "10.0.2.2"].includes(origin.hostname) ||
    origin.protocol !== "http:" ||
    origin.port !== "19482" ||
    origin.username ||
    origin.password ||
    origin.pathname !== "/" ||
    origin.search ||
    origin.hash
  ) {
    throw new Error("Gallery fixture media must use the dedicated local QA origin");
  }

  const query = container.resolve(ContainerRegistrationKeys.QUERY);
  const targets: GalleryTarget[] = [];
  for (const fixture of fixtures) {
    const { data } = await query.graph({
      entity: "product",
      fields: ["id", "handle", "images.url", "thumbnail"],
      filters: { handle: fixture.handle },
    });
    if (data.length !== 1 || !data[0]?.id) {
      throw new Error(`Expected the seeded lab product ${fixture.handle} exactly once`);
    }
    targets.push({
      ...fixture,
      product: data[0] as LabProduct,
    });
  }

  const directory = join(tmpdir(), "agestyles-gallery-fixture-v1");
  await mkdir(directory, { recursive: true });
  for (const { product, ...fixture } of targets) {
    const images: { url: string }[] = [];
    for (let index = 0; index < fixture.views; index += 1) {
      const filename = `${fixture.handle}-${index + 1}.png`;
      await writeFile(join(directory, filename), await render(fixture.color, index));
      images.push({ url: new URL(filename, origin).href });
    }
    const thumbnail = images[0]?.url;
    if (!thumbnail) throw new Error(`Fixture ${fixture.handle} has no cover`);
    if (
      product.thumbnail !== thumbnail ||
      product.images?.length !== images.length ||
      images.some(({ url }) => !product.images?.some((image) => image.url === url))
    ) {
      await updateProductsWorkflow(container).run({
        input: {
          selector: { id: product.id },
          update: { thumbnail, images },
        },
      });
    }
    console.info(`Gallery lab fixture: ${fixture.handle} (${images.length} views)`);
  }

  console.info(`Serve only this directory at localhost:19482: ${directory}`);
}
