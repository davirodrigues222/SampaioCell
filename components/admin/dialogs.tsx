"use client";

/**
 * Janelas do painel no lugar do confirm()/alert() do navegador
 * ("localhost:3000 diz…"): mesmo visual do sistema, botões com o nome da ação.
 *
 *   if (!(await confirmDialog({ title: "Apagar o produto?", confirmLabel: "Apagar", danger: true }))) return;
 *   await alertDialog("Não deu certo: …");
 *
 * Funcionam de qualquer lugar (inclusive fora de componentes); quem mostra é o
 * <DialogHost />, que fica no layout do painel.
 */
import { useEffect, useRef, useSyncExternalStore } from "react";
import { AlertTriangle, CircleAlert, Info } from "lucide-react";
import { btn } from "./ui";

type Request = {
  id: number;
  kind: "confirm" | "alert";
  title: string;
  message?: React.ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  danger: boolean;
  resolve: (ok: boolean) => void;
};

let queue: Request[] = [];
let seq = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const current = () => queue[0] ?? null;

function open(req: Omit<Request, "id" | "resolve">) {
  return new Promise<boolean>((resolve) => {
    queue = [...queue, { ...req, id: ++seq, resolve }];
    emit();
  });
}

function answer(ok: boolean) {
  const [first, ...rest] = queue;
  if (!first) return;
  queue = rest;
  emit();
  first.resolve(ok);
}

/** Pergunta antes de uma ação. Devolve true se a pessoa confirmou. */
export function confirmDialog(opts: {
  title: string;
  message?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Ação que apaga ou desfaz algo: botão vermelho. */
  danger?: boolean;
}) {
  return open({
    kind: "confirm",
    title: opts.title,
    message: opts.message,
    confirmLabel: opts.confirmLabel ?? "Confirmar",
    cancelLabel: opts.cancelLabel ?? "Cancelar",
    danger: opts.danger ?? false,
  });
}

/** Avisa algo (um erro, por exemplo) e espera o "Entendi". */
export async function alertDialog(message: React.ReactNode, title = "Não deu certo") {
  await open({ kind: "alert", title, message, confirmLabel: "Entendi", cancelLabel: "", danger: false });
}

export function DialogHost() {
  const req = useSyncExternalStore(subscribe, current, () => null);
  if (!req) return null;
  return <DialogView key={req.id} req={req} />;
}

function DialogView({ req }: { req: Request }) {
  const okRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const isConfirm = req.kind === "confirm";

  useEffect(() => {
    // ação perigosa: o foco começa no "Cancelar", para um Enter sem querer não apagar nada
    (req.danger ? cancelRef : okRef).current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        answer(false);
      }
    };
    // captura: o Esc fecha só esta janela, não a que estiver por baixo
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [req]);

  const Icon = req.danger ? AlertTriangle : isConfirm ? Info : CircleAlert;
  const iconTone = req.danger || !isConfirm ? "bg-red-500/10 text-red-700 dark:text-red-300" : "bg-brand-blue/10 text-brand-blue";

  return (
    <div
      className="fixed inset-0 z-[90] flex items-end justify-center sm:items-center sm:p-6"
      role={isConfirm ? "alertdialog" : "dialog"}
      aria-modal="true"
      aria-labelledby="janela-titulo"
      aria-describedby={req.message ? "janela-texto" : undefined}
    >
      <div className="absolute inset-0 animate-fade-in bg-black/60" onClick={() => answer(false)} aria-hidden />
      <div className="relative w-full max-w-sm animate-fade-in space-y-4 rounded-t-2xl bg-card p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-2xl">
        <div className="flex gap-3">
          <span className={`flex size-10 shrink-0 items-center justify-center rounded-full ${iconTone}`}>
            <Icon className="size-5" aria-hidden />
          </span>
          <div className="min-w-0 space-y-1 pt-1.5">
            <h2 id="janela-titulo" className="font-bold">{req.title}</h2>
            {req.message && (
              <div id="janela-texto" className="text-sm whitespace-pre-line text-muted">
                {req.message}
              </div>
            )}
          </div>
        </div>
        <div className="flex gap-2">
          {isConfirm && (
            <button ref={cancelRef} type="button" onClick={() => answer(false)} className={`${btn.secondary} flex-1`}>
              {req.cancelLabel}
            </button>
          )}
          <button
            ref={okRef}
            type="button"
            onClick={() => answer(true)}
            className={`${req.danger ? "pressable inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-red-600 px-5 text-sm font-semibold text-white hover:bg-red-700 active:bg-red-700" : btn.primary} flex-1`}
          >
            {req.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
