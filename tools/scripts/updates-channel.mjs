import { readFileSync } from "node:fs";
import { promote, rollback } from "../../apps/update-server/releases.mjs";

const [action, app, runtime, id] = process.argv.slice(2);
const root = process.env.UPDATES_ROOT;
if (action === "promote") {
  promote(root, app, runtime, id);
  console.log("Piloto:", app, runtime, id);
} else if (action === "rollback" && id) {
  const key = readFileSync(process.env.AG95_PRIVATE_KEY);
  console.log("Reversión:", rollback(root, app, runtime, process.env.AG95_CHANNEL, id, key));
} else throw Error("Uso: updates-channel.mjs promote|rollback buyer|business runtime id");
