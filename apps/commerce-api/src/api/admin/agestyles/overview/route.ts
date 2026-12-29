import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { addDays, parsePeriod } from "../../../../lib/admin-period-rules";
import { catalogRequests } from "../../../../lib/catalog-requests";
import {
  buildPlatformOverview,
  type CollectedRow,
  type OrderedRow,
  type OverviewSeller,
} from "../../../../lib/platform-overview";

type Sql = { raw(sql: string, bindings?: Record<string, unknown>): Promise<{ rows: any[] }> };

const DAY_OF = (column: string) =>
  `to_char(${column} at time zone 'America/Havana', 'YYYY-MM-DD')`;
const SINCE = (column: string) =>
  `(${column} at time zone 'America/Havana')::date between cast(:since as date) and cast(:to as date)`;
const LIVE = `o.deleted_at is null and o.is_draft_order = false and o.status not in ('draft', 'canceled')`;
const TOTAL = `cast(coalesce(sum(cast(s.totals->>'current_order_total' as numeric)), 0) as float)`;
const SUMMARY = `left join order_summary s
  on s.order_id = o.id and s.version = o.version and s.deleted_at is null`;

/**
 * Resumen global del marketplace para la administración (solo lectura): pedidos, cobros, tiendas y
 * compradores nuevos de los últimos 7, 30 o 90 días (`days`) o entre dos fechas (`from`, `to`),
 * frente al período anterior. Las rutas `/admin` exigen una sesión de administración.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const period = parsePeriod(req.query, new Date());
  const dates = { since: addDays(period.from, -period.days), to: period.to };
  const db = req.scope.resolve(ContainerRegistrationKeys.PG_CONNECTION) as unknown as Sql;
  const [ordered, collected, buyers, sellers, products, proofs, catalogs] = await Promise.all([
    db.raw(
      `select ${DAY_OF("o.created_at")} as day, link.seller_id, o.currency_code,
        count(*)::int as orders, ${TOTAL} as total
      from "order" o
      join order_order_seller_seller link on link.order_id = o.id and link.deleted_at is null
      ${SUMMARY}
      where ${LIVE} and ${SINCE("o.created_at")} group by 1, 2, 3`,
      dates,
    ),
    // A sale at the counter is paid when it is made; the rest, when somebody confirms the money.
    db.raw(
      `select ${DAY_OF("paid.at")} as day, o.currency_code, ${TOTAL} as total
      from (
        select p.order_id, max(p.reviewed_at) as at from agestyles_manual_payment p
          where p.status = 'verified' and p.deleted_at is null group by p.order_id
        union all
        select c.id, c.created_at from "order" c where c.metadata->>'pos_payment_method' <> ''
          and not exists (select 1 from agestyles_manual_payment p
            where p.order_id = c.id and p.status = 'verified' and p.deleted_at is null)
      ) paid join "order" o on o.id = paid.order_id ${SUMMARY}
      where ${LIVE} and ${SINCE("paid.at")} group by 1, 2`,
      dates,
    ),
    db.raw(
      `select ${DAY_OF("c.created_at")} as day, count(*)::int as count from customer c
      where c.deleted_at is null and c.has_account and ${SINCE("c.created_at")} group by 1`,
      dates,
    ),
    db.raw(
      `select id, name, status, ${DAY_OF("created_at")} as day from seller where deleted_at is null`,
    ),
    db.raw(
      `select status, count(*)::int as count from product where deleted_at is null group by status`,
    ),
    db.raw(
      `select count(*)::int as count from agestyles_manual_payment
      where status = 'pending' and deleted_at is null`,
    ),
    catalogRequests(req.scope)
      .countWaiting()
      .catch(() => 0),
  ]);
  res.json({
    pending_catalogs: catalogs,
    ...buildPlatformOverview({
      period,
      ordered: ordered.rows as OrderedRow[],
      collected: collected.rows as CollectedRow[],
      buyers: buyers.rows,
      sellers: sellers.rows as OverviewSeller[],
      productsByStatus: Object.fromEntries(
        products.rows.map(({ status, count }) => [status, count]),
      ),
      pendingPayments: proofs.rows[0]?.count ?? 0,
    }),
  });
}
