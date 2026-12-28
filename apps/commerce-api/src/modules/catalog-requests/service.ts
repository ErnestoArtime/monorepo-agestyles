import { createHash } from "node:crypto";
import type { Context } from "@medusajs/framework/types";
import {
  InjectTransactionManager,
  MedusaContext,
  MedusaError,
  MedusaService,
} from "@medusajs/framework/utils";
import {
  checkFile,
  KEEP_DAYS,
  mergeLinks,
  OPEN,
  parseDecision,
  parseReply,
  parseRequest,
  SENT_OPEN,
  WAITING_FOR_ADMIN,
  type CatalogCurrency,
  type CatalogStatus,
  type SentStatus,
} from "./catalog-request-rules";
import CatalogRequest from "./models/catalog-request";
import CatalogRequestFile from "./models/catalog-request-file";
import CatalogRequestContent from "./models/catalog-request-content";
import CatalogRequestMessage from "./models/catalog-request-message";

export type CatalogRequestRecord = {
  id: string;
  seller_id: string;
  requested_by: string;
  status: CatalogStatus;
  currency: CatalogCurrency;
  note: string | null;
  links: string[];
  sent_at: Date | null;
  closed_at: Date | null;
  files_deleted_at: Date | null;
  created_at: Date;
  updated_at: Date;
};
export type CatalogFileRecord = {
  id: string;
  request_id: string;
  name: string;
  mime: string;
  size: number;
  sha256: string;
  created_at: Date;
};
export type CatalogMessageRecord = {
  id: string;
  request_id: string;
  author: "store" | "admin";
  body: string | null;
  status: CatalogStatus | null;
  attempt: string | null;
  created_at: Date;
};

const DAY = 24 * 60 * 60 * 1000;
const notFound = (message: string): never => {
  throw new MedusaError(MedusaError.Types.NOT_FOUND, message);
};
const notAllowed = (message: string): never => {
  throw new MedusaError(MedusaError.Types.NOT_ALLOWED, message);
};

/**
 * Requests of «Trae tu catálogo» (AG-223). The routes check who is calling and run every write
 * of a store under one lock, so limits and states are never decided twice at once.
 */
class CatalogRequestsService extends MedusaService({
  CatalogRequest,
  CatalogRequestFile,
  CatalogRequestContent,
  CatalogRequestMessage,
}) {
  /** With `sellerId`, another store's request reads as missing. */
  async find(id: string, sellerId?: string): Promise<CatalogRequestRecord> {
    const [request] = (await this.listCatalogRequests({
      id,
      ...(sellerId ? { seller_id: sellerId } : {}),
    })) as unknown as CatalogRequestRecord[];
    return request ?? notFound("No se encontró la solicitud.");
  }

  async filesOf(requestIds: string[]): Promise<CatalogFileRecord[]> {
    if (!requestIds.length) return [];
    return (await this.listCatalogRequestFiles(
      { request_id: requestIds },
      { order: { created_at: "ASC" }, take: 5000 },
    )) as unknown as CatalogFileRecord[];
  }

  async messagesOf(requestIds: string[]): Promise<CatalogMessageRecord[]> {
    if (!requestIds.length) return [];
    return (await this.listCatalogRequestMessages(
      { request_id: requestIds },
      { order: { created_at: "ASC" }, take: 2000 },
    )) as unknown as CatalogMessageRecord[];
  }

  async countWaiting(): Promise<number> {
    const [, count] = await this.listAndCountCatalogRequests(
      { status: WAITING_FOR_ADMIN },
      { take: 1 },
    );
    return count;
  }

  /** The store's unsent request, created or rewritten. A sent one is never touched here. */
  async saveDraft(sellerId: string, memberId: string, raw: unknown): Promise<CatalogRequestRecord> {
    const input = parseRequest(raw);
    const [open] = (await this.listCatalogRequests({
      seller_id: sellerId,
      status: OPEN,
    })) as unknown as CatalogRequestRecord[];
    if (open && open.status !== "draft")
      notAllowed("Ya tienes una solicitud abierta. Responde en ella o cancélala.");
    const data = { ...input, links: input.links as unknown as Record<string, unknown> };
    return (open
      ? await this.updateCatalogRequests({ id: open.id, ...data })
      : await this.createCatalogRequests({
          ...data,
          seller_id: sellerId,
          requested_by: memberId,
        })) as unknown as CatalogRequestRecord;
  }

  /** The same file sent again after a dropped connection is the one already stored. */
  @InjectTransactionManager()
  async addFile(
    request: CatalogRequestRecord,
    name: unknown,
    bytes: Buffer,
    @MedusaContext() context: Context = {},
  ): Promise<CatalogFileRecord> {
    if (!OPEN.includes(request.status)) notAllowed("Esta solicitud ya está cerrada.");
    const current = (await this.listCatalogRequestFiles(
      { request_id: request.id },
      {},
      context,
    )) as unknown as CatalogFileRecord[];
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const same = current.find((file) => file.sha256 === sha256);
    if (same) return same;
    const file = (await this.createCatalogRequestFiles(
      { ...checkFile(bytes, name, current), sha256, request_id: request.id },
      context,
    )) as unknown as CatalogFileRecord;
    await this.createCatalogRequestContents(
      { file_id: file.id, content: bytes.toString("base64") },
      context,
    );
    return file;
  }

  async readFile(requestId: string, fileId: string) {
    const [file] = (await this.listCatalogRequestFiles({
      id: fileId,
      request_id: requestId,
    })) as unknown as CatalogFileRecord[];
    if (!file) return notFound("Ese archivo ya no está disponible.");
    const [data] = await this.listCatalogRequestContents({ file_id: file.id });
    if (!data) return notFound("Ese archivo ya no está disponible.");
    return { ...file, bytes: Buffer.from(data.content, "base64") };
  }

  @InjectTransactionManager()
  async removeFiles(
    files: { id: string }[],
    @MedusaContext() context: Context = {},
  ): Promise<void> {
    if (!files.length) return;
    const ids = files.map(({ id }) => id);
    await this.deleteCatalogRequestContents({ file_id: ids }, context);
    await this.deleteCatalogRequestFiles(ids, context);
  }

  async removeDraftFile(request: CatalogRequestRecord, fileId: string): Promise<void> {
    if (request.status !== "draft") notAllowed("Los archivos ya enviados no se pueden quitar.");
    const file = (await this.filesOf([request.id])).find(({ id }) => id === fileId);
    if (file) await this.removeFiles([file]);
  }

  /** False when it was already sent: a second tap changes nothing. */
  async send(request: CatalogRequestRecord): Promise<boolean> {
    if (SENT_OPEN.includes(request.status)) return false;
    if (request.status !== "draft") notAllowed("Esta solicitud ya está cerrada.");
    if (!request.links.length && !(await this.filesOf([request.id])).length)
      notAllowed("Añade al menos un archivo o un enlace.");
    await this.updateCatalogRequests({
      id: request.id,
      status: "received",
      sent_at: new Date(),
    });
    return true;
  }

  /** The store answers; what was missing goes back to the administration. */
  @InjectTransactionManager()
  async reply(
    request: CatalogRequestRecord,
    memberId: string,
    raw: unknown,
    @MedusaContext() context: Context = {},
  ): Promise<CatalogMessageRecord | null> {
    const input = parseReply(raw);
    const messages = await this.messagesOf([request.id]);
    if (input.attempt && messages.some(({ attempt }) => attempt === input.attempt)) return null;
    if (!SENT_OPEN.includes(request.status)) notAllowed("Esta solicitud ya no admite respuestas.");
    const last = messages.filter(({ author }) => author === "store").pop()?.created_at;
    const since = new Date(last ?? request.sent_at ?? 0);
    const added = (await this.filesOf([request.id])).some((file) => file.created_at > since);
    const links = mergeLinks(request.links, input.links);
    if (!input.message && !added && links.length === request.links.length)
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Escribe un mensaje o añade un archivo o un enlace.",
      );
    const back = request.status === "needs_info";
    await this.updateCatalogRequests(
      {
        id: request.id,
        links: links as unknown as Record<string, unknown>,
        ...(back ? { status: "preparing" as const } : {}),
      },
      context,
    );
    return (await this.createCatalogRequestMessages(
      {
        request_id: request.id,
        author: "store",
        author_id: memberId,
        body: input.message ?? "He añadido archivos o enlaces.",
        status: back ? "preparing" : null,
        attempt: input.attempt,
      },
      context,
    )) as unknown as CatalogMessageRecord;
  }

  /** The administration changes the state, writes to the store, or both. */
  @InjectTransactionManager()
  async decide(
    request: CatalogRequestRecord,
    adminId: string,
    raw: unknown,
    @MedusaContext() context: Context = {},
  ): Promise<CatalogMessageRecord | null> {
    if (request.status === "draft") notFound("No se encontró la solicitud.");
    const { status, changed, message, attempt } = parseDecision(raw, request.status);
    if (attempt && (await this.messagesOf([request.id])).some((entry) => entry.attempt === attempt))
      return null;
    if (!SENT_OPEN.includes(request.status)) notAllowed("Esta solicitud ya está cerrada.");
    if (changed)
      await this.updateCatalogRequests(
        {
          id: request.id,
          status: status as SentStatus,
          ...(SENT_OPEN.includes(status) ? {} : { closed_at: new Date() }),
        },
        context,
      );
    return (await this.createCatalogRequestMessages(
      {
        request_id: request.id,
        author: "admin",
        author_id: adminId,
        body: message,
        status: changed ? status : null,
        attempt,
      },
      context,
    )) as unknown as CatalogMessageRecord;
  }

  /** An unsent request disappears; a sent one stays as cancelled. */
  async cancel(request: CatalogRequestRecord): Promise<void> {
    if (request.status === "canceled") return;
    if (request.status === "draft") return this.erase([request.id]);
    if (!SENT_OPEN.includes(request.status)) notAllowed("Esta solicitud ya está cerrada.");
    await this.updateCatalogRequests({
      id: request.id,
      status: "canceled",
      closed_at: new Date(),
    });
  }

  /** Removes requests with everything they carry. */
  async erase(requestIds: string[]): Promise<void> {
    if (!requestIds.length) return;
    await this.removeFiles(await this.filesOf(requestIds));
    await this.deleteCatalogRequestMessages({ request_id: requestIds });
    await this.deleteCatalogRequests(requestIds);
  }

  async eraseStore(sellerId: string): Promise<void> {
    const requests = await this.listCatalogRequests({ seller_id: sellerId }, { select: ["id"] });
    await this.erase(requests.map(({ id }) => id));
  }

  /** Daily: files of requests closed 60 days ago, and drafts nobody sent in that time. */
  async purge(now = new Date()): Promise<number> {
    const before = new Date(now.getTime() - KEEP_DAYS * DAY);
    const closed = await this.listCatalogRequests(
      { closed_at: { $lt: before }, files_deleted_at: null },
      { select: ["id"], take: 200 },
    );
    for (const { id } of closed) {
      await this.removeFiles(await this.filesOf([id]));
      await this.updateCatalogRequests({ id, files_deleted_at: now });
    }
    const drafts = await this.listCatalogRequests(
      { status: "draft", updated_at: { $lt: before } },
      { select: ["id"], take: 200 },
    );
    await this.erase(drafts.map(({ id }) => id));
    return closed.length + drafts.length;
  }
}

export default CatalogRequestsService;
