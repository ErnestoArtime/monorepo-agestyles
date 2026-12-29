import type { IconName } from "@agestyles/icons";
import React, { createContext, useCallback, useContext, useMemo, useState } from "react";
import { ConfirmDialog, type DialogTone } from "./overlays";

type Message = {
  title: string;
  message?: string;
  tone?: DialogTone;
  icon?: IconName;
  /** Main button; by default «Aceptar» in a question and «Entendido» in a message. */
  confirmLabel?: string;
};
type Question = Message & {
  cancelLabel?: string;
  /** Accepting loses something: the button that stands out is the one that does not. */
  highlightCancel?: boolean;
};
type DialogValue = {
  /** A question: resolves with whether the person accepted. */
  confirm: (question: Question) => Promise<boolean>;
  /** Something to read before going on; resolves when it is closed. */
  notify: (message: Message) => Promise<void>;
};

const DialogContext = createContext<DialogValue | null>(null);

/**
 * `const dialog = useDialog(); if (await dialog.confirm({ tone: "danger", title: "¿Borrar?" })) …`.
 * The app's own window instead of the system's grey one. For a short result that needs no
 * answer, use `useToast`.
 */
export function useDialog() {
  const value = useContext(DialogContext);
  if (!value) throw new Error("useDialog needs a DialogProvider.");
  return value;
}

type Entry = Question & { id: number; answer: (accepted: boolean) => void };

let nextId = 0;

/** Mount once near the root of the app. Several messages are shown one after another. */
export function DialogProvider({ children }: { children: React.ReactNode }) {
  const [queue, setQueue] = useState<Entry[]>([]);
  const ask = useCallback(
    (message: Question) =>
      new Promise<boolean>((answer) => {
        nextId += 1;
        const id = nextId;
        setQueue((current) => [...current, { ...message, id, answer }]);
      }),
    [],
  );
  const value = useMemo<DialogValue>(
    () => ({
      confirm: (question) => ask({ cancelLabel: "Cancelar", ...question }),
      notify: async (message) => {
        await ask(message);
      },
    }),
    [ask],
  );
  const entry = queue[0];
  const close = (accepted: boolean) => {
    if (!entry) return;
    setQueue((current) => current.filter((item) => item.id !== entry.id));
    entry.answer(accepted);
  };
  const accept = entry && {
    label: entry.confirmLabel ?? (entry.cancelLabel ? "Aceptar" : "Entendido"),
    onPress: () => close(true),
  };
  const decline = entry?.cancelLabel
    ? { label: entry.cancelLabel, onPress: () => close(false) }
    : undefined;
  const swapped = Boolean(entry?.highlightCancel && decline);
  return (
    <DialogContext.Provider value={value}>
      {children}
      {/* Mounted only while it is needed, so on the web it lands above any open sheet. */}
      {entry && accept ? (
        <ConfirmDialog
          key={entry.id}
          visible
          tone={entry.tone ?? (entry.cancelLabel ? "warning" : "info")}
          icon={entry.icon}
          title={entry.title}
          message={entry.message}
          primary={swapped && decline ? decline : accept}
          secondary={swapped ? accept : decline}
          onClose={() => close(false)}
        />
      ) : null}
    </DialogContext.Provider>
  );
}
