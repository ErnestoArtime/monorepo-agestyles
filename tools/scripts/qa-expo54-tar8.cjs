// AG-117: preload only for the disposable Expo 54 prebuild. No edits to node_modules.
// Expo pipes to tar.extract() as a writable; tar 8 consumes an input async iterable.
const { registerHooks } = require("node:module");
const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { pathToFileURL } = require("node:url");

const expo = require.resolve("expo/package.json", { paths: [process.cwd()] });
const cli = require.resolve("@expo/cli/package.json", { paths: [expo] });
const target = new URL("build/src/utils/npm.js", pathToFileURL(cli)).href;
const sha = "2d2e70e60b45b7a6f5e5ca8b950a7daa40ca2004632bedf77f1f78323d84ebc7";
const original = "await pipeline(stream, transformStream, (0, _tar().extract)({";
const replacement = `await ((0, _tar().extract)({
        input: (async function* () {
            for await (const chunk of stream) {
                hash.update(chunk);
                yield chunk;
            }
        })(),`;

registerHooks({
  load(url, context, next) {
    if (url !== target) return next(url, context);
    const source = readFileSync(new URL(url), "utf8");
    if (createHash("sha256").update(source).digest("hex") !== sha || !source.includes(original)) {
      throw Error("Expo CLI changed; review or remove the QA tar 8 adapter");
    }
    return {
      format: "commonjs",
      source: source.replace(original, replacement),
      shortCircuit: true,
    };
  },
});
