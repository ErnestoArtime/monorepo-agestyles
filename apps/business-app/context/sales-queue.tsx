import { keepTrying } from "@agestyles/api-client/keep-trying";
import { useDialog } from "@agestyles/ui-native";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { COMMISSIONS, commissionError } from "../lib/commissions";
import { withTimeout } from "../lib/network";
import { listSales, readCopy, removeSale, saveCopy, saveSale } from "../lib/offline-store";
import { fetchTill, toCopy } from "../lib/till-copy";
import {
  countSales,
  inOrder,
  saleBody,
  sendPending,
  withoutSold,
  type QueuedSale,
  type SaleOwner,
} from "../lib/sales-queue";
import { useBusiness } from "./business-context";

type Result =
  | { state: "sent"; commission: number }
  /** Kept on this phone until there is connection. */
  | { state: "saved" }
  | { state: "refused"; reason: string };

type SalesQueueValue = {
  /** Who sells and where; null until a store is open. */
  owner: SaleOwner | null;
  /** The sales kept on this phone have been read. */
  ready: boolean;
  pending: QueuedSale[];
  review: QueuedSale[];
  /** Grows with every sale the server records, to reload the stock. */
  sent: number;
  sending: boolean;
  submit: (sale: QueuedSale, note?: string) => Promise<Result>;
  sendNow: () => Promise<boolean>;
  discard: (sale: QueuedSale) => Promise<void>;
  /** There is a sale half written in a page that is no longer in front (AG-252). */
  draft: RefObject<boolean>;
  /** Warns about unsent sales before signing out or changing store; false to stay. */
  confirmLeaving: (to: "session" | "store") => Promise<boolean>;
};

/** A copy of the till newer than this is not asked for again on opening the app. */
const FRESH_COPY = 60 * 60 * 1000;

const SalesQueueContext = createContext<SalesQueueValue | null>(null);

const explain = (cause: unknown) =>
  (cause as { status?: number }).status === 404
    ? "Uno de los productos o el almacén ya no está en la tienda."
    : commissionError(cause, "El servidor no pudo registrarla.");

/**
 * The sales made without connection (AG-226): kept on the phone before anything is sent, and sent
 * by themselves, in order, while the same person is in the same store.
 */
export function SalesQueueProvider({ children }: { children: ReactNode }) {
  const { seller, member, request, offline } = useBusiness();
  const dialog = useDialog();
  const sellerId = seller?.id;
  const memberId = member?.member?.id;
  const owner = useMemo(
    () => (sellerId && memberId ? { seller_id: sellerId, member_id: memberId } : null),
    [memberId, sellerId],
  );
  const [loaded, setLoaded] = useState<{ owner: SaleOwner; sales: QueuedSale[] } | null>(null);
  const [sent, setSent] = useState(0);
  const [sending, setSending] = useState(false);
  const open = useRef<SaleOwner | null>(null);
  const running = useRef<{ owner: SaleOwner; done: Promise<boolean> } | null>(null);
  const commissions = useRef(new Map<string, number>());
  // A note may name a buyer, so it is never written to the phone: it goes if the app stays open.
  const notes = useRef(new Map<string, string>());

  const refresh = useCallback(async () => {
    if (!owner) return;
    const sales = inOrder(await listSales(owner.member_id, owner.seller_id));
    if (open.current === owner) setLoaded({ owner, sales });
  }, [owner]);

  useEffect(() => {
    open.current = owner;
    void refresh().catch(() => undefined);
    return () => {
      open.current = null;
    };
  }, [owner, refresh]);

  // Ready to sell without connection before the form is opened for the first time (AG-252). A bit
  // later than the page on screen, which is what the person is waiting for.
  useEffect(() => {
    if (!owner || offline) return;
    const timer = setTimeout(async () => {
      const copy = await readCopy(owner);
      if (copy && Date.now() - Date.parse(copy.saved_at) < FRESH_COPY) return;
      // Whoever cannot sell gets a refusal, and nothing is kept.
      const till = await fetchTill(request).catch(() => null);
      if (till && open.current === owner) await saveCopy(owner, toCopy(till));
    }, 5_000);
    return () => clearTimeout(timer);
  }, [offline, owner, request]);

  const sendNow = useCallback((): Promise<boolean> => {
    if (!owner) return Promise.resolve(false);
    if (running.current?.owner === owner) return running.current.done;
    setSending(true);
    const done = sendPending({
      list: () => listSales(owner.member_id, owner.seller_id),
      save: saveSale,
      remove: removeSale,
      stillOpen: () => open.current === owner,
      explain,
      send: async (sale) => {
        const { commission } = await withTimeout(
          request<{ commission: number }>(
            COMMISSIONS.sales,
            "POST",
            saleBody(sale, new Date(), notes.current.get(sale.request_id)),
          ),
          25_000,
        );
        commissions.current.set(sale.request_id, commission);
        notes.current.delete(sale.request_id);
        // Until the stock is read again, the copy has to know that these units are gone.
        const copy = await readCopy(owner);
        if (copy) await saveCopy(owner, { ...copy, offers: withoutSold(copy.offers, [sale]) });
        setSent((count) => count + 1);
      },
    })
      .catch(() => false)
      .finally(async () => {
        // Another store may be sending its own by now.
        if (running.current?.owner === owner) {
          running.current = null;
          setSending(false);
        }
        await refresh().catch(() => undefined);
      });
    running.current = { owner, done };
    return done;
  }, [owner, refresh, request]);

  const sales = loaded && loaded.owner === owner ? loaded.sales : null;
  const pending = useMemo(() => sales?.filter(({ status }) => status === "pending") ?? [], [sales]);
  const review = useMemo(() => sales?.filter(({ status }) => status === "review") ?? [], [sales]);

  // Without connection the app already checks when it is back, and that is what starts this.
  const waiting = pending.length > 0 && !offline;
  useEffect(() => {
    if (!waiting) return;
    void sendNow();
    return keepTrying(sendNow);
  }, [sendNow, waiting]);

  const submit = useCallback(
    async (sale: QueuedSale, note?: string): Promise<Result> => {
      const find = async () =>
        (await listSales(sale.member_id, sale.seller_id)).find(
          ({ request_id }) => request_id === sale.request_id,
        );
      const corrected = (await find())?.status === "review";
      if (note) notes.current.set(sale.request_id, note);
      else notes.current.delete(sale.request_id);
      await saveSale(sale);
      let left: QueuedSale | undefined = sale;
      if (!offline) {
        // The second round is for a sale that arrived when the previous sending was ending.
        for (let round = 0; round < 2 && left?.status === "pending"; round += 1) {
          const finished = await sendNow();
          left = await find();
          if (!finished) break;
        }
      }
      if (left?.status === "review" && !corrected) {
        // Refused in front of the seller: the form still has it.
        await removeSale(left);
      }
      await refresh();
      if (!left)
        return { state: "sent", commission: commissions.current.get(sale.request_id) ?? 0 };
      return left.status === "review"
        ? { state: "refused", reason: left.reason ?? "El servidor no la aceptó." }
        : { state: "saved" };
    },
    [offline, refresh, sendNow],
  );

  const discard = useCallback(
    async (sale: QueuedSale) => {
      await removeSale(sale);
      await refresh();
    },
    [refresh],
  );

  const draft = useRef(false);
  const confirmLeaving = useCallback(
    async (to: "session" | "store") => {
      if (!owner) return true;
      if (
        draft.current &&
        !(await dialog.confirm({
          tone: "warning",
          title: "Tienes un pedido manual a medias",
          message: "Los artículos que has añadido se perderán.",
          confirmLabel: to === "store" ? "Cambiar de tienda" : "Cerrar sesión",
          cancelLabel: "Seguir aquí",
        }))
      )
        return false;
      const kept = await listSales(
        owner.member_id,
        to === "store" ? owner.seller_id : undefined,
      ).catch(() => []);
      if (!kept.length) return true;
      const one = kept.length === 1;
      return dialog.confirm({
        tone: "warning",
        title: `Tienes ${countSales(kept.length)} sin enviar`,
        message: `${one ? "Se queda guardada" : "Se quedan guardadas"} en este dispositivo y ${one ? "se enviará" : "se enviarán"} cuando ${to === "store" ? "vuelvas a abrir esta tienda" : "vuelvas a entrar con tu cuenta"}.`,
        confirmLabel: to === "store" ? "Cambiar de tienda" : "Cerrar sesión",
        cancelLabel: "Seguir aquí",
      });
    },
    [dialog, owner],
  );

  const value = useMemo(
    () => ({
      owner,
      ready: !!sales,
      pending,
      review,
      sent,
      sending,
      submit,
      sendNow,
      discard,
      draft,
      confirmLeaving,
    }),
    [owner, sales, pending, review, sent, sending, submit, sendNow, discard, confirmLeaving],
  );
  return <SalesQueueContext.Provider value={value}>{children}</SalesQueueContext.Provider>;
}

export function useSalesQueue() {
  const value = useContext(SalesQueueContext);
  if (!value) throw new Error("useSalesQueue needs a SalesQueueProvider.");
  return value;
}
