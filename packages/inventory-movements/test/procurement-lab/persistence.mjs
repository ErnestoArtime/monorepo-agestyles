import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createRequire } from "node:module";
const local = createRequire(import.meta.url);
const { MikroORM } = local("@medusajs/framework/mikro-orm/postgresql");
const { Migration20261214010000: Migration } = local(
  "../../dist/migrations/Migration20261214010000.js",
);
const Service = local("../../dist/service.js").default;

// No TCP listener, published port, application credentials or persistent data volume.
test("purchase migration, tenant boundaries, retries, confirmation and cancellation", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "ag129-"));
  const socket = join(root, "pg");
  mkdirSync(socket, { mode: 0o700 });
  const docker = (...args) => execFileSync("docker", args, { encoding: "utf8" }).trim();
  const pg = docker(
    "run",
    "--rm",
    "-d",
    "--network",
    "none",
    "--tmpfs",
    "/var/lib/postgresql/data:size=100m",
    "--memory",
    "220m",
    "-v",
    socket + ":/var/run/postgresql",
    "-e",
    "POSTGRES_HOST_AUTH_METHOD=trust",
    "postgres:17-alpine",
    "-c",
    "shared_buffers=16MB",
    "-c",
    "listen_addresses=",
  );
  t.after(() => {
    docker("stop", pg);
    rmdirSync(socket);
    rmdirSync(root);
  });
  for (let i = 0; i < 100; i++) {
    if (
      existsSync(join(socket, ".s.PGSQL.5432")) &&
      docker("exec", pg, "cat", "/proc/1/comm") === "postgres"
    )
      break;
    await delay(300);
  }
  assert.ok(existsSync(join(socket, ".s.PGSQL.5432")));
  const orm = await MikroORM.init({
    host: socket,
    user: "postgres",
    dbName: "postgres",
    entities: [],
    discovery: { warnWhenNoEntities: false },
  });
  try {
    const em = orm.em.fork();
    async function migrate(direction) {
      const migration = new Migration();
      await migration[direction]();
      for (const sql of migration.getQueries()) await em.execute(sql);
    }
    await migrate("up");
    const service = Object.assign(Object.create(Service.prototype), {
      baseRepository_: { transaction: (fn) => orm.em.fork().transactional(fn) },
    });
    const scope = {
      seller_id: "A",
      managePurchases: true,
      viewCosts: true,
      editInventory: false,
      ownsLevel: (item, site) => item === "I" && site === "L",
    };
    const run = (command, overrides = {}, actor = "alice") =>
      service.procurement({ ...scope, ...overrides }, actor, command);
    const supplier = { action: "supplier", name: "Ejemplo", reference: "S" };
    const { id: supplier_id } = await run(supplier);
    await assert.rejects(run(supplier), /duplicate/);
    const other = { seller_id: "B" };
    await run(supplier, other);
    const id = "po_synthetic_001";
    const draft = {
      action: "draft",
      supplier_id,
      id,
      currency: "CUP",
      lines: [{ inventory_item_id: "I", location_id: "L", ordered: 3, unitMinor: "125" }],
    };
    await assert.rejects(run(draft, other), /not found/);
    await assert.rejects(run(draft, { ownsLevel: () => false }), /not found/);
    await assert.rejects(run(undefined, { viewCosts: false }), /forbidden/);
    await Promise.all([run(draft), run(draft)]);
    await assert.rejects(run({ ...draft, currency: "USD" }), /conflict/);
    const confirm = { action: "confirm", id };
    await assert.rejects(run(confirm, other), /not found/);
    await assert.rejects(run(confirm, { ownsLevel: () => false }), /not found/);
    await Promise.all([run(confirm), run(confirm, {}, "bea")]);
    const { orders } = await run();
    assert.equal(orders.length, 1);
    assert.equal(orders[0].status, "confirmed");
    assert.equal(orders[0].total_minor, "375");
    assert.equal((await run(undefined, other)).orders.length, 0);
    await run({ action: "cancel", id });
    await assert.rejects(run(confirm), /conflict/);
    assert.equal((await run()).orders[0].status, "cancelled");
    await migrate("down");
    await migrate("up");
    assert.equal((await run()).suppliers.length, 0);
  } finally {
    await orm.close(true);
  }
});
