import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { z } from "zod";

const params = z
  .object({
    appId: z.enum(["buyer", "business"]),
    platform: z.enum(["android", "web"]),
    schemaVersion: z.literal("1"),
  })
  .strict();

const policy = z
  .object({
    revision: z.number().int().positive(),
    notice: z.string().trim().min(1).max(200).nullable(),
    ttlSeconds: z.number().int().min(30).max(86400),
    otaEnabled: z.boolean(),
    required: z
      .object({
        apk: z
          .object({
            minBuild: z.number().int().positive().safe(),
            url: z
              .string()
              .regex(
                /^https:\/\/descargas\.eav-labs\.com\/releases\/[a-zA-Z0-9][a-zA-Z0-9._-]*\.apk$/,
              ),
          })
          .strict()
          .optional(),
        ota: z
          .object({
            runtime: z.string().regex(/^[a-f0-9]{40,64}$/),
            createdAt: z.string().datetime({ precision: 3 }),
          })
          .strict()
          .optional(),
      })
      .strict()
      .optional(),
  })
  .strict()
  .refine((p) => !p.required?.ota || p.otaEnabled);

// Only public, application-wide values. Private shop data never enters this cache.
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const request = params.safeParse(req.query);
  if (!request.success) return res.status(400).json({ message: "Configuración incompatible" });
  const root = process.env.AG95_CONFIG_DIR;
  if (!root) return res.status(404).end();
  const { appId, platform } = request.data;
  try {
    const raw = await readFile(join(root, appId + "-" + platform + ".json"), "utf8");
    const config = { schemaVersion: 1, appId, platform, ...policy.parse(JSON.parse(raw)) };
    const tag = '"' + createHash("sha256").update(JSON.stringify(config)).digest("hex") + '"';
    res.setHeader("ETag", tag);
    res.setHeader("Cache-Control", "private, no-cache");
    if (req.headers["if-none-match"] === tag) return res.status(304).end();
    return res.json(config);
  } catch {
    return res.status(503).json({ message: "Configuración temporalmente no disponible" });
  }
}
