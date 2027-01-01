import type { AuthenticatedMedusaRequest, MedusaNextFunction } from "@medusajs/framework/http";
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { MedusaContainer } from "@medusajs/framework/types";
import {
  ContainerRegistrationKeys,
  generateEntityId,
  MedusaError,
} from "@medusajs/framework/utils";
import { describeWrite, LOG_AREAS, logLabel, type LogArea } from "./admin-log-rules";
import { civilDate } from "./admin-period-rules";
import { readPlanList } from "./plans";

type Scope = Pick<MedusaContainer, "resolve">;
type Row = Record<string, any>;
type Sql = { raw(sql: string, bindings?: Record<string, unknown>): Promise<{ rows: Row[] }> };
const database = (scope: Scope) =>
  scope.resolve(ContainerRegistrationKeys.PG_CONNECTION) as unknown as Sql;

/**
 * Writes down every change of the administration that went well (AG-254), once the answer is sent:
 * if it cannot be recorded, the change stays done and the failure goes to the server's log.
 */
export function recordAdminWrites(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction,
) {
  const { actor_id: actor, actor_type: type } =
    (req as Partial<AuthenticatedMedusaRequest>).auth_context ?? {};
  if (actor && type === "user" && req.method !== "GET" && req.method !== "OPTIONS") {
    res.once("finish", () => {
      if (res.statusCode >= 400) return;
      try {
        const entry = describeWrite(req.method, req.originalUrl ?? req.url, req.body);
        if (!entry) return;
        const failed = (error: unknown) => console.error("[admin-log]", (error as Error)?.message);
        void database(req.scope)
          .raw(
            `insert into agestyles_admin_log (id, actor_id, area, action, target_id, detail)
            values (:id, :actor, :area, :action, :target, cast(:detail as jsonb))`,
            {
              id: generateEntityId(undefined, "alog"),
              actor,
              area: entry.area,
              action: entry.action,
              target: entry.target_id,
              detail: entry.detail ? JSON.stringify(entry.detail) : null,
            },
          )
          .catch(failed);
      } catch (error) {
        console.error("[admin-log]", (error as Error)?.message);
      }
    });
  }
  next();
}

const PAGE = 30;

/** What a target is called today. What was deleted since then keeps only its action. */
const NAMES = `
  select id, name, id as opens from seller where id = any(:ids)
  union all select id, 'Pedido #' || display_id, id from "order" where id = any(:ids)
  union all select id, title, id from product where id = any(:ids)
  union all select id, name, null from product_category where id = any(:ids)
  union all select id, name, null from product_attribute where id = any(:ids)
  union all select p.id, 'Pedido #' || o.display_id, o.id from agestyles_manual_payment p
    join "order" o on o.id = p.order_id where p.id = any(:ids)
  union all select c.id, p.title, p.id from product_change c
    join product p on p.id = c.product_id where c.id = any(:ids)
  union all select m.id, s.name, s.id from seller_member m
    join seller s on s.id = m.seller_id where m.id = any(:ids)
  union all select r.id, coalesce(p.title, s.name), coalesce(p.id, s.id) from review r
    left join product_product_review_review pl on pl.review_id = r.id
    left join product p on p.id = pl.product_id
    left join seller_seller_review_review sl on sl.review_id = r.id
    left join seller s on s.id = sl.seller_id where r.id = any(:ids)
  union all select c.id, s.name, s.id from agestyles_catalog_request c
    join seller s on s.id = c.seller_id where c.id = any(:ids)
  union all select c.id, c.name || ' (' || s.name || ')', null from agestyles_category_request c
    join seller s on s.id = c.seller_id where c.id = any(:ids)
  union all select id, name, null from agestyles_catalog_family where id = any(:ids)`;

export async function listAdminLog(scope: Scope, raw: Record<string, unknown>) {
  const area = String(raw.area ?? "");
  if (area && !(area in LOG_AREAS))
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Ese apartado no existe.");
  const offset = Math.max(0, Math.min(1_000_000, Math.trunc(Number(raw.offset)) || 0));
  const values = {
    area,
    actor: typeof raw.actor === "string" ? raw.actor.slice(0, 80) : "",
    target: typeof raw.target === "string" ? raw.target.slice(0, 80) : "",
    from: civilDate(raw.from),
    to: civilDate(raw.to),
  };
  const where = `l.deleted_at is null and (:area = '' or l.area = :area)
    and (:actor = '' or l.actor_id = :actor) and (:target = '' or l.target_id = :target)
    and (cast(:from as date) is null
      or (l.created_at at time zone 'America/Havana')::date >= cast(:from as date))
    and (cast(:to as date) is null
      or (l.created_at at time zone 'America/Havana')::date <= cast(:to as date))`;
  const db = database(scope);
  const [{ rows }, { rows: counted }, { rows: people }] = await Promise.all([
    db.raw(
      `select l.id, l.actor_id, l.area, l.action, l.target_id, l.detail, l.created_at
      from agestyles_admin_log l where ${where}
      order by l.created_at desc, l.id desc limit ${PAGE} offset :offset`,
      { ...values, offset },
    ),
    db.raw(`select count(*)::int as count from agestyles_admin_log l where ${where}`, values),
    db.raw(
      `select u.id, coalesce(nullif(trim(concat_ws(' ', u.first_name, u.last_name)), ''), u.email)
        as name from "user" u where u.id in (select actor_id from agestyles_admin_log)
      order by 2`,
    ),
  ]);
  const ids = [...new Set(rows.flatMap(({ target_id: id }) => (id ? [id as string] : [])))];
  const { rows: named } = ids.length ? await db.raw(NAMES, { ids }) : { rows: [] as Row[] };
  // The change is told even if the plans cannot be read.
  const plans = new Map<string, string>(
    rows.some(({ detail }) => detail?.plan)
      ? (await readPlanList(scope).catch(() => [])).map(
          ({ id, name }) => [id, name] as [string, string],
        )
      : [],
  );
  const names = new Map(named.map((row) => [row.id as string, row]));
  const actors = new Map(people.map(({ id, name }) => [id as string, name as string]));
  return {
    entries: rows.map((row) => ({
      id: row.id,
      at: row.created_at,
      by: actors.get(row.actor_id) ?? "Una cuenta que ya no existe",
      area: LOG_AREAS[row.area as LogArea] ?? LOG_AREAS.other,
      label: logLabel(row.action, row.detail, plans),
      target: names.get(row.target_id)?.name ?? null,
      opens: names.get(row.target_id)?.opens ?? null,
    })),
    people,
    areas: Object.entries(LOG_AREAS).map(([value, label]) => ({ value, label })),
    count: counted[0]?.count ?? 0,
    limit: PAGE,
    offset,
  };
}
