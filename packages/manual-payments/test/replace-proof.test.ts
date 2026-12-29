import assert from "node:assert/strict";
import { test } from "node:test";
import { REPLACED_REASON, ManualPaymentsService } from "@agestyles/manual-payments";

const input = {
  order_id: "order_1",
  customer_id: "cus_1",
  amount: 10,
  currency_code: "usd",
  method: "cash",
  reference: "A Ana, ayer",
};

function service(status: string) {
  const rows = [{ id: "mpay_1", customer_id: "cus_1", order_id: "order_1", status } as any];
  const manager = {
    flush: async () => undefined,
    execute: async (sql: string, [id, order, customer]: string[]) =>
      sql.includes('"order"')
        ? [{ status: "pending" }]
        : rows.filter(
            (row) => row.id === id && row.order_id === order && row.customer_id === customer,
          ),
  };
  const self = Object.create(ManualPaymentsService.prototype);
  Object.assign(self, {
    listManualPayments: async () =>
      rows.filter((row) => ["pending", "verified"].includes(row.status)),
    updateManualPayments: async (data: any) =>
      Object.assign(
        rows.find((row) => row.id === data.id),
        data,
      ),
    createManualPayments: async (data: any) => {
      const row = { id: `mpay_${rows.length + 1}`, ...data };
      rows.push(row);
      return row;
    },
    retrieveManualPayment: async (id: string) => rows.find((row) => row.id === id),
  });
  const submit = (replaces?: string, data = input) =>
    self.submitPayment(data, undefined, replaces, { transactionManager: manager });
  return { rows, submit };
}

test("un comprobante en revisión se sustituye y el anterior queda en el historial", async () => {
  const { rows, submit } = service("pending");
  await assert.rejects(submit(), /already has/);
  const saved = await submit("mpay_1");
  assert.equal(saved.status, "pending");
  assert.deepEqual(
    rows.map((row) => [row.id, row.status, row.rejection_reason]),
    [
      ["mpay_1", "rejected", REPLACED_REASON],
      ["mpay_2", "pending", undefined],
    ],
  );
  // A second tap does not replace the new one.
  await assert.rejects(submit("mpay_1"), /ya no está en revisión/);
});

test("no se sustituye uno ya verificado ni el de otra persona", async () => {
  await assert.rejects(service("verified").submit("mpay_1"), /ya no está en revisión/);
  await assert.rejects(
    service("pending").submit("mpay_1", { ...input, customer_id: "cus_2" }),
    /No se encontró/,
  );
});
