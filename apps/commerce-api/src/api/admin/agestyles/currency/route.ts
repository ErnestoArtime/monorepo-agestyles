import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { readExchangeRate } from "../../../../lib/exchange-rate";
import { readCurrencyAdmin, writeCurrencyAdmin } from "../../../../lib/store-currency";

/** «Las tiendas pueden fijar su tasa» (AG-78). `/admin` routes require an administration session. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json({
    settings: await readCurrencyAdmin(req.scope),
    platform: await readExchangeRate(req.scope),
  });
}

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json({
    settings: await writeCurrencyAdmin(req.scope, req.body),
    platform: await readExchangeRate(req.scope),
  });
}
