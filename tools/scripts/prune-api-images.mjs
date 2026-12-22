// Keeps the Commerce API image in production and the two before it; each one takes GBs of the VPS.
// Daily cron on the VPS (docs/runbooks/AG-157-imagenes-api.md). Simulates unless --apply is given.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { pathToFileURL } from "node:url";

const REPOSITORY = "ghcr.io/ernestoartime/agestyles-commerce-api";
const CONTAINER = "agestyles-commerce-production-commerce-api-1";
const PREVIOUS = 2;

/**
 * Images to delete. Never the current one, those used by any container (even stopped), a newer
 * one (about to be deployed, or left after going back) nor the previous ones kept for a rollback.
 */
export function selectOld(images, currentId, usedIds, previous = PREVIOUS) {
  const current = images.find(({ id }) => id === currentId);
  if (!current) return [];
  return images
    .filter(({ created }) => Date.parse(created) < Date.parse(current.created))
    .sort((a, b) => Date.parse(b.created) - Date.parse(a.created))
    .slice(previous)
    .filter(({ id }) => !usedIds.has(id));
}

/** Only this API's own tags: an image shared with any other name is left alone. */
export function ownTags(tags) {
  const own = (tag) =>
    tag.startsWith(REPOSITORY + ":") || /^agestyles\/commerce-api:rollback-[\w.-]+$/.test(tag);
  return tags.length && tags.every(own) ? tags : [];
}

const docker = (...args) =>
  execFileSync("docker", args, { encoding: "utf8", maxBuffer: 20_000_000 }).trim();
const lines = (text) => text.split("\n").filter(Boolean);

function main(apply) {
  const [container] = JSON.parse(docker("inspect", CONTAINER));
  const upFor = Date.now() - Date.parse(container.State.StartedAt);
  if (container.State.Health?.Status !== "healthy" || upFor < 3_600_000)
    return console.log("Sin cambios: la API no lleva una hora sana.");
  const digest = readFileSync(
    homedir() + "/.config/agestyles-commerce-production/compose.env",
    "utf8",
  ).match(/^AGESTYLES_PRODUCTION_IMAGE=(\S+)$/m)?.[1];
  if (!digest || docker("image", "inspect", digest, "--format", "{{.Id}}") !== container.Image)
    return console.log("Sin cambios: la API en marcha no es la configurada.");

  const ids = [...new Set(lines(docker("images", "--no-trunc", "-q", REPOSITORY)))];
  const images = JSON.parse(docker("image", "inspect", ...ids)).map((image) => ({
    id: image.Id,
    created: image.Created,
    tags: image.RepoTags ?? [],
  }));
  const containers = lines(docker("ps", "-aq"));
  const used = new Set(lines(docker("inspect", "--format", "{{.Image}}", ...containers)));
  const old = selectOld(images, container.Image, used);
  console.log(`${images.length} imágenes, ${old.length} sobrantes${apply ? "" : " (simulación)"}`);
  for (const { id, tags } of old) {
    const names = ownTags(tags);
    console.log(id.slice(7, 19), names.join(" ") || "se conserva: tiene otras etiquetas");
    // Without --force: Docker refuses if something started using it meanwhile.
    if (apply) for (const name of names) docker("rmi", name);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main(process.argv.includes("--apply"));
