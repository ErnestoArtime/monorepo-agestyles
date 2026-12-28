import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { MedusaContainer } from "@medusajs/framework/types";
import { MedusaError, Modules } from "@medusajs/framework/utils";
import { AGESTYLES_CATALOG_REQUESTS_MODULE } from "../modules/catalog-requests";
import { attachment, MAX_FILE_BYTES } from "../modules/catalog-requests/catalog-request-rules";
import type CatalogRequestsService from "../modules/catalog-requests/service";
import type { CatalogRequestRecord } from "../modules/catalog-requests/service";
import { AGESTYLES_EVENTS, emitAgestylesEventSafely } from "./notifications";
import {
  requireManager,
  resolveCommissionActor,
  type CommissionRequest,
} from "./vendor-commissions";

/** «Trae tu catálogo» (AG-223): what the store's and the administration's routes share. */
type Scope = Pick<MedusaContainer, "resolve">;

export const catalogRequests = (scope: Scope) =>
  scope.resolve<CatalogRequestsService>(AGESTYLES_CATALOG_REQUESTS_MODULE);

/** Every write of one store's requests, one after another. */
export const lockCatalog = <T>(scope: Scope, sellerId: string, job: () => Promise<T>): Promise<T> =>
  scope
    .resolve(Modules.LOCKING)
    .execute(`agestyles-catalog-request:${sellerId}`, job, { timeout: 20 });

/** Only the owner and the store's administration, also to read. */
export async function catalogManager(req: CommissionRequest) {
  const actor = await resolveCommissionActor(req);
  requireManager(actor);
  return actor;
}

/** Runs a change on one of the store's own requests, read again inside the lock. */
export async function changeOwnRequest<T>(
  req: CommissionRequest,
  change: (
    service: CatalogRequestsService,
    request: CatalogRequestRecord,
    memberId: string,
  ) => Promise<T>,
): Promise<T> {
  const { sellerId, memberId } = await catalogManager(req);
  const service = catalogRequests(req.scope);
  return lockCatalog(req.scope, sellerId, async () =>
    change(service, await service.find(req.params.id, sellerId), memberId),
  );
}

/** The requests with their files (without content) and messages, without internal ids. */
export async function describeRequests(scope: Scope, requests: CatalogRequestRecord[]) {
  const service = catalogRequests(scope);
  const ids = requests.map(({ id }) => id);
  const [files, messages] = await Promise.all([service.filesOf(ids), service.messagesOf(ids)]);
  return requests.map(
    ({ id, status, currency, note, links, sent_at, closed_at, files_deleted_at }) => ({
      id,
      status,
      currency,
      note,
      links,
      sent_at,
      closed_at,
      files_deleted_at,
      files: files
        .filter((file) => file.request_id === id)
        .map(({ id: fileId, name, mime, size }) => ({ id: fileId, name, mime, size })),
      messages: messages
        .filter((message) => message.request_id === id)
        .map((message) => ({
          id: message.id,
          author: message.author,
          body: message.body,
          status: message.status,
          created_at: message.created_at,
        })),
    }),
  );
}

/** The file as it comes, one per request; reading stops at the limit. */
export async function readUpload(req: MedusaRequest): Promise<Buffer> {
  const tooBig = () =>
    new MedusaError(MedusaError.Types.INVALID_DATA, "Cada archivo puede ocupar hasta 10 MB.");
  if (!req.is("application/octet-stream"))
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Envía el archivo de nuevo.");
  if (Number(req.headers["content-length"]) > MAX_FILE_BYTES) throw tooBig();
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_FILE_BYTES) throw tooBig();
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks, size);
}

export function sendFile(res: MedusaResponse, file: { name: string; mime: string; bytes: Buffer }) {
  res.setHeader("content-type", file.mime);
  res.setHeader("content-disposition", attachment(file.name));
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("cache-control", "private, no-store");
  res.end(file.bytes);
}

export type CatalogEvent = {
  request_id: string;
  kind: "sent" | "reply" | "update";
  message_id?: string;
};

/** Through the outbox, so a notice is not lost if Redis is down. */
export const announceCatalog = (scope: Scope, event: CatalogEvent) =>
  emitAgestylesEventSafely(scope, AGESTYLES_EVENTS.CATALOG_REQUEST, event);
