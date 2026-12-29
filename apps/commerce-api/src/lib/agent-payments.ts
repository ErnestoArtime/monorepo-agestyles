import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";
import {
  AGESTYLES_SALES_COMMISSIONS_MODULE,
  ledgerBalance,
  roundMoney,
  validateWithdrawal,
  type EntryKind,
  type SalesCommissionsService,
} from "@agestyles/sales-commissions";
import { asInvalidData, toNumber } from "./vendor-commissions";

const commissions = (scope: MedusaContainer) =>
  scope.resolve<SalesCommissionsService>(AGESTYLES_SALES_COMMISSIONS_MODULE);

/** What the store owes to each of its agents and what it has already paid them (AG-252). */
export async function agentBalances(scope: MedusaContainer, sellerId: string) {
  const database = scope.resolve(ContainerRegistrationKeys.PG_CONNECTION) as unknown as {
    raw(
      sql: string,
      bindings: Record<string, unknown>,
    ): Promise<{ rows: Record<string, string>[] }>;
  };
  const { rows } = await database.raw(
    `with ledger as (
      select agent_id, sum(case when kind = 'earned' then abs(amount) else -abs(amount) end) as balance,
        sum(case when kind = 'withdrawn' then abs(amount) else 0 end) as paid
      from agestyles_commission_entry
      where seller_id = :seller and deleted_at is null group by agent_id
    ), asked as (
      select agent_id, sum(amount) as requested from agestyles_commission_withdrawal
      where seller_id = :seller and status = 'requested' and deleted_at is null group by agent_id
    )
    select a.id as agent_id, coalesce(l.balance, 0) as balance, coalesce(l.paid, 0) as paid,
      coalesce(r.requested, 0) as requested
    from agestyles_sales_agent a left join ledger l on l.agent_id = a.id
    left join asked r on r.agent_id = a.id
    where a.seller_id = :seller and a.deleted_at is null`,
    { seller: sellerId },
  );
  return rows.map(({ agent_id, balance, paid, requested }) => ({
    agent_id,
    balance: roundMoney(toNumber(balance)),
    paid: roundMoney(toNumber(paid)),
    requested: roundMoney(toNumber(requested)),
    available: roundMoney(toNumber(balance) - toNumber(requested)),
  }));
}

type Payment = {
  id: string;
  agent_id: string;
  amount: number | string;
  currency_code: string;
};

/**
 * Cash the store handed to an agent who had not asked for it (AG-252). It is an ordinary paid
 * withdrawal, so the balance, the history and the notice are the usual ones. `request_id` makes a
 * repeated attempt find the payment instead of paying twice.
 */
export async function payAgent(
  scope: MedusaContainer,
  sellerId: string,
  memberId: string,
  body: { agent_id?: unknown; amount?: unknown; note?: unknown; request_id?: unknown },
) {
  const requestId = body.request_id;
  if (typeof requestId !== "string" || !/^[\w-]{8,64}$/.test(requestId))
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Intento de pago no válido.");
  const service = commissions(scope);
  const [agent] =
    typeof body.agent_id === "string" && body.agent_id
      ? await service.listSalesAgents({ id: body.agent_id, seller_id: sellerId })
      : [];
  if (!agent) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Ese gestor no es de tu tienda.");
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 300) || null : null;

  return scope.resolve(Modules.LOCKING).execute(
    `agestyles-agent:${agent.id}`,
    async () => {
      const debit = ({ id, agent_id, amount, currency_code }: Payment) =>
        service.createCommissionEntries({
          seller_id: sellerId,
          agent_id,
          kind: "withdrawn",
          amount: toNumber(amount),
          currency_code,
          withdrawal_id: id,
        } as never);
      const [recorded] = (await service.listCommissionWithdrawals({
        seller_id: sellerId,
        request_id: requestId,
      })) as unknown as Payment[];
      if (recorded) {
        // The server may have stopped between the payment and its debit.
        const [entry] = await service.listCommissionEntries({ withdrawal_id: recorded.id });
        if (!entry) await debit(recorded);
        return { payment: recorded, agent, created: false };
      }
      const [entries, pending] = await Promise.all([
        service.listCommissionEntries({ agent_id: agent.id }),
        service.listCommissionWithdrawals({ agent_id: agent.id, status: "requested" }),
      ]);
      const balance = ledgerBalance(
        entries.map((entry) => ({ kind: entry.kind as EntryKind, amount: toNumber(entry.amount) })),
      );
      const requested = pending.reduce((sum, item) => sum + toNumber(item.amount), 0);
      const amount = asInvalidData(() =>
        validateWithdrawal(body.amount, roundMoney(balance - requested)),
      );
      const payment = (await service.createCommissionWithdrawals({
        seller_id: sellerId,
        agent_id: agent.id,
        amount,
        currency_code: "usd",
        status: "paid",
        confirmed_by: memberId,
        confirmed_at: new Date(),
        note,
        request_id: requestId,
      } as never)) as unknown as Payment;
      try {
        await debit(payment);
      } catch (error) {
        await service.deleteCommissionWithdrawals(payment.id);
        throw error;
      }
      return { payment, agent, created: true };
    },
    { timeout: 10 },
  );
}
