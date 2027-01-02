/** AG358 intentionally unavailable outside the guarded disposable lab. */
import type { MedusaResponse } from "@medusajs/framework/http";
import {
  authorizeLabProduct,
  LabProductError,
  productLabEnabled,
  readLabProductSession,
  LAB_PRODUCT_MAX_ROWS,
  LAB_PRODUCT_MAX_SOURCE_BYTES,
  type LabProductRequest,
} from "./seller-product-lab-reader";
import { parseProductPage, ProductPageError } from "./seller-product-page";
import {
  hydrateProductExport,
  hydrateProductPage,
  ProductReadSessionError,
} from "./seller-product-read-session";
type Row = Record<string, unknown>;
const isRow = (v: unknown): v is Row => !!v && typeof v === "object" && !Array.isArray(v);
const versionOf = (v: unknown) => {
  if (typeof v !== "string" || !/^[0-9a-f]{64}$/.test(v))
    throw new LabProductError(400, "invalid-version");
  return v;
};
const regionOf = (v: unknown) => {
  if (typeof v !== "string" || !/^[\w-]{1,160}$/.test(v))
    throw new LabProductError(400, "invalid-public-context");
  return v;
};
export function parseLabProductRequest(method: "page" | "export", input: unknown) {
  if (!isRow(input)) throw new LabProductError(400, "invalid-query");
  if (method === "page") {
    const { region_id, version, ...query } = input;
    const parsed = parseProductPage(query);
    const ver = version === undefined ? undefined : versionOf(version);
    if (parsed.offset > 0 && !ver) throw new LabProductError(409, "refresh-required");
    return {
      regionId: regionOf(region_id),
      version: ver,
      query,
      selected: undefined,
      wholeCatalogue: false,
    };
  }
  const { region_id, version, query = {}, selection, ...unknown } = input;
  if (Object.keys(unknown).length || !isRow(query) || !isRow(selection))
    throw new LabProductError(400, "invalid-query");
  if (query.limit !== undefined || query.offset !== undefined)
    throw new LabProductError(400, "invalid-query");
  parseProductPage(query);
  if (Object.keys(selection).some((k) => k !== "mode" && k !== "ids"))
    throw new LabProductError(400, "invalid-selection");
  const { mode, ids } = selection;
  if (mode === "selected") {
    if (
      !Array.isArray(ids) ||
      !ids.length ||
      ids.length > LAB_PRODUCT_MAX_ROWS ||
      ids.some((x) => typeof x !== "string" || !/^[\w-]{1,160}$/.test(x)) ||
      new Set(ids).size !== ids.length
    )
      throw new LabProductError(400, "invalid-selection");
  } else if (
    (mode !== "filtered" && mode !== "catalogue") ||
    ids !== undefined ||
    (mode === "catalogue" && Object.keys(query).length)
  )
    throw new LabProductError(400, "invalid-selection");
  return {
    regionId: regionOf(region_id),
    version: versionOf(version),
    query,
    selected: mode === "selected" ? (ids as string[]) : undefined,
    wholeCatalogue: mode === "catalogue",
  };
}

export function labProductFailure(error: unknown) {
  if (error instanceof LabProductError) return { status: error.status, code: error.code };
  if (error instanceof ProductPageError) {
    const status =
      error.code === "forbidden"
        ? 403
        : error.code === "unauthorized"
          ? 401
          : error.code === "invalid-query"
            ? 400
            : 503;
    return { status, code: error.code };
  }
  if (error instanceof ProductReadSessionError)
    return {
      status: error.code === "stale" ? 409 : error.code === "forbidden" ? 403 : 503,
      code: error.code,
    };
  return { status: 503, code: "source-unavailable" };
}
let busy = false;
/** Single lab process slot protects the disposable DB; all request facts discarded on exit. */
export async function labProductHttp(
  req: LabProductRequest,
  res: MedusaResponse,
  method: "page" | "export",
) {
  res.setHeader("Cache-Control", "no-store");
  if (!productLabEnabled(process.env)) return res.status(404).json({ code: "not-found" });
  try {
    authorizeLabProduct(req);
    const input = parseLabProductRequest(method, method === "page" ? req.query : req.body);
    const key = req.headers["x-publishable-api-key"];
    if (typeof key !== "string") throw new LabProductError(400, "invalid-public-context");
    if (busy) throw new LabProductError(429, "lab-busy");
    busy = true;
    try {
      const reader = await readLabProductSession(req, input.regionId, key);
      const { identity, session } = reader;
      let response: Row;
      if (method === "page") {
        const result = await session.page(identity, input.query, input.version);
        const rows = await hydrateProductPage(result.page.rows, (ids) =>
          reader.readProducts(ids, ["id", "thumbnail"]),
        );
        response = {
          version: result.version,
          observedAt: result.observedAt,
          page: { ...result.page, rows },
        };
      } else {
        if (!input.version) throw new LabProductError(400, "invalid-version");
        const selection = input.wholeCatalogue
          ? await session.selectCatalogueExport(identity, input.version)
          : await session.selectExport(identity, input.query, input.version, input.selected);
        const exportData = await hydrateProductExport(selection, (ids) =>
          reader.readProducts(ids, [
            "id",
            "title",
            "description",
            "variants.id",
            "variants.title",
            "variants.options.value",
            "variants.options.option.title",
          ]),
        );
        response = {
          version: selection.version,
          observedAt: selection.observedAt,
          count: selection.rows.length,
          ...exportData,
        };
      }
      await reader.verifyMembership();
      const diagnostic = reader.diagnostic();
      const payload = { ...response, diagnostic };
      const resultBytes = Buffer.byteLength(JSON.stringify(payload));
      if (resultBytes > LAB_PRODUCT_MAX_SOURCE_BYTES)
        throw new LabProductError(503, "response-budget-exceeded");
      reader.budget();
      return res.json(payload);
    } finally {
      busy = false;
    }
  } catch (error) {
    const failure = labProductFailure(error);
    // Do not echo tokens, private data, SQL or internal exception details.
    return res.status(failure.status).json({ code: failure.code });
  }
}
