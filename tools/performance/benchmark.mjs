import http from "node:http";
import { performance } from "node:perf_hooks";
import { readFile, readdir, stat } from "node:fs/promises";
import { resolve, join } from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export function summarize(values) {
  if (!values.length || values.some((v) => !Number.isFinite(v) || v < 0)) {
    throw new Error("Se requieren muestras numéricas no negativas");
  }
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2
      ? sorted[middle]
      : (sorted[middle - 1] + sorted[middle]) / 2;
  return {
    n: sorted.length,
    median,
    p95: sorted[Math.ceil(0.95 * sorted.length) - 1],
    min: sorted[0],
    max: sorted.at(-1),
  };
}

export function localUrl(raw) {
  const url = new URL(raw);
  if (
    url.protocol !== "http:" ||
    url.hostname !== "127.0.0.1" ||
    !url.port ||
    url.username ||
    url.password ||
    url.hash
  ) {
    throw new Error(
      "Solo HTTP 127.0.0.1 con puerto explícito, sin credenciales",
    );
  }
  return url;
}

export function measure(raw, agent, { timeoutMs = 10000 } = {}) {
  const url = localUrl(raw);
  return new Promise((resolveSample, rejectSample) => {
    const start = performance.now();
    let totalBytes = 0;
    let ttfbMs;
    const request = http.get(
      url,
      {
        agent,
        headers: { "accept-encoding": "gzip", accept: "*/*" },
      },
      (response) => {
        ttfbMs = performance.now() - start;
        if (response.statusCode !== 200) {
          response.resume();
          request.destroy(new Error("Respuesta HTTP " + response.statusCode));
          return;
        }
        response.on("data", (chunk) => {
          totalBytes += chunk.length;
          if (totalBytes > 32 * 1024 * 1024) {
            request.destroy(new Error("Respuesta supera 32 MiB"));
          }
        });
        response.on("error", rejectSample);
        response.on("end", () =>
          resolveSample({
            ms: performance.now() - start,
            ttfbMs,
            bytes: totalBytes,
            encoding: response.headers["content-encoding"] ?? "identity",
          }),
        );
      },
    );
    const deadline = setTimeout(
      () => request.destroy(new Error("Tiempo de espera agotado")),
      timeoutMs,
    );
    request.on("error", rejectSample);
    request.on("close", () => clearTimeout(deadline));
  });
}

export async function runRoute({ name, url }, n, warmup = 2) {
  localUrl(url);
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
  try {
    const first = await measure(url, agent);
    for (let i = 0; i < warmup; i++) await measure(url, agent);
    const samples = [];
    for (let i = 0; i < n; i++) samples.push(await measure(url, agent));
    const summary = {};
    for (const key of ["ms", "ttfbMs", "bytes"]) {
      summary[key] = summarize(samples.map((sample) => sample[key]));
    }
    return { name, first, warmup, samples, summary };
  } finally {
    agent.destroy();
  }
}

export async function directoryBytes(directory) {
  let files = 0;
  let bytes = 0;
  async function visit(path) {
    for (const entry of await readdir(path, { withFileTypes: true })) {
      const child = join(path, entry.name);
      if (entry.isDirectory()) await visit(child);
      else if (entry.isFile()) {
        files++;
        bytes += (await stat(child)).size;
      } else throw new Error("Entrada no regular en artefacto");
    }
  }
  await visit(resolve(directory));
  return { files, bytes };
}

export async function benchmark(config) {
  if (
    typeof config.fixture !== "string" ||
    !config.fixture.trim() ||
    typeof config.profile !== "string" ||
    !config.profile.trim()
  ) {
    throw new Error("Identifique fixture y perfil reproducibles");
  }
  const n = config.samples ?? 20;
  if (!Number.isInteger(n) || n < 5 || n > 100) {
    throw new Error("samples debe estar entre 5 y 100");
  }
  const routes = config.routes ?? [];
  if (!Array.isArray(routes) || routes.length > 12)
    throw new Error("Máximo 12 rutas");
  const artifacts = config.artifacts ?? [];
  if (!Array.isArray(artifacts) || artifacts.length > 6)
    throw new Error("Máximo 6 artefactos");
  if (!routes.length && !artifacts.length) throw new Error("Nada que medir");
  for (const route of routes) localUrl(route.url);
  const sha = execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim();
  const dirty = Boolean(
    execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim(),
  );
  const result = {
    schema: 1,
    sha,
    dirty,
    timestamp: new Date().toISOString(),
    fixture: config.fixture,
    profile: config.profile,
    samplesPerRoute: n,
    machine: {
      node: process.version,
      platform: os.platform(),
      release: os.release(),
      arch: os.arch(),
      cpu: os.cpus()[0]?.model,
      logicalCpus: os.cpus().length,
      availableParallelism: os.availableParallelism(),
      memoryBytes: os.totalmem(),
    },
    routes: [],
    artifacts: [],
  };
  for (const route of routes) result.routes.push(await runRoute(route, n));
  for (const artifact of artifacts) {
    result.artifacts.push({
      name: artifact.name,
      ...(await directoryBytes(artifact.directory)),
    });
  }
  return result;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  if (!process.argv[2])
    throw new Error("Uso: node tools/performance/benchmark.mjs config.json");
  const config = JSON.parse(await readFile(process.argv[2], "utf8"));
  console.log(JSON.stringify(await benchmark(config), null, 2));
}
