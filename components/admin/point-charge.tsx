"use client";

/**
 * Cobrar pela maquininha (fase 2): o sistema manda o valor para a maquininha do
 * Mercado Pago ligada a ele (modo PDV) e acompanha até o cliente pagar.
 * Quem usa: venda no balcão e entrega da OS. Nada aqui grava venda: quando o pagamento
 * é aprovado, `onPaid` recebe o id do pagamento e a tela registra a venda já conferida.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AlertTriangle, CheckCircle2, CreditCard, Loader2, X } from "lucide-react";
import { cancelPointCharge, checkPointCharge, pointTerminals, startPointCharge } from "@/app/admin/maquininha/actions";
import { formatPrice } from "@/lib/format";
import type { PaymentSetting } from "@/lib/admin/types";
import type { Terminal } from "@/lib/point";
import { alertDialog, confirmDialog } from "./dialogs";
import { btn, iconBtn } from "./ui";

/* ---------- Maquininhas (com o modo de cada uma) ---------- */

let terminals: Terminal[] | null = null;
let terminalErrors: string[] = [];
let loadingTerminals: Promise<void> | null = null;
const listeners = new Set<() => void>();

/** Busca de novo as maquininhas no Mercado Pago (ex.: depois de trocar o modo). */
export function reloadTerminals() {
  loadingTerminals ??= pointTerminals()
    .then((r) => {
      terminals = r.terminals;
      terminalErrors = r.errors;
    })
    .catch(() => {
      terminalErrors = ["Não deu para falar com o servidor."];
    })
    .finally(() => {
      loadingTerminals = null;
      listeners.forEach((l) => l());
    });
  return loadingTerminals;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!terminals && !loadingTerminals) void reloadTerminals();
  return () => listeners.delete(listener);
}

/** Maquininhas do Mercado Pago; `null` enquanto carrega. */
export function useTerminals() {
  const list = useSyncExternalStore(subscribe, () => terminals, () => null);
  const errors = useSyncExternalStore(subscribe, () => terminalErrors, () => terminalErrors);
  // o modo muda fora daqui (ao reiniciar a maquininha): confere ao abrir a tela e ao voltar para ela
  useEffect(() => {
    const refresh = () => void reloadTerminals();
    refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);
  return { terminals: list, errors };
}

/** A forma de pagamento cobra pela maquininha? (maquininha do Mercado Pago ligada ao sistema) */
export function chargesOnTerminal(method: PaymentSetting | undefined, list: Terminal[] | null) {
  if (!method?.mpAccount || !list) return undefined;
  return list.find((t) => t.account === method.mpAccount && t.mode === "PDV");
}

/**
 * Antes de registrar sem cobrar: confere agora, no Mercado Pago, se a maquininha não está
 * ligada ao sistema. Devolve false se não é para registrar (`message` diz o que fazer).
 */
export async function canRegisterWithoutCharge(methods: (PaymentSetting | undefined)[]): Promise<{ ok: boolean; message?: string }> {
  const accounts = methods.flatMap((m) => m?.mpAccount ?? []);
  if (!accounts.length) return { ok: true };
  await reloadTerminals();
  if (methods.some((m) => chargesOnTerminal(m, terminals))) {
    return { ok: false, message: "A maquininha está ligada ao sistema e a tela foi atualizada. Clique de novo para mandar a cobrança para ela." };
  }
  // conta sem nenhuma maquininha na resposta e com erro: não dá para saber o modo
  if (terminalErrors.length && accounts.some((a) => !terminals?.some((t) => t.account === a))) {
    const ok = await confirmDialog({
      title: "Registrar sem cobrar na maquininha?",
      message: "Não deu para ver se a maquininha está ligada ao sistema. Registre só se o cliente já pagou.",
      confirmLabel: "Registrar sem cobrar",
    });
    return { ok };
  }
  return { ok: true };
}

/* ---------- Janela da cobrança ---------- */

/** UUID v4 (crypto.randomUUID só existe em https/localhost; o painel pode abrir pelo IP na rede da loja). */
function newKey() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Envio de cada tentativa (pela chave): abrir a janela duas vezes não manda duas cobranças. */
const starts = new Map<string, ReturnType<typeof startPointCharge>>();
function startOnce(input: Parameters<typeof startPointCharge>[0]) {
  let p = starts.get(input.requestKey);
  if (!p) {
    p = startPointCharge(input);
    starts.set(input.requestKey, p);
  }
  return p;
}

type Phase =
  | { step: "starting" }
  | { step: "waiting"; account: string; orderId: string; model?: string; atTerminal: boolean; canceling?: boolean }
  | { step: "saving"; label?: string }
  | { step: "done" }
  /** paid: o pagamento foi aprovado, só o registro falhou (não pode cobrar de novo). */
  | { step: "failed"; message: string; paid?: boolean };

/** Motivo da recusa, em português. */
function refusal(detail: string) {
  const map: Record<string, string> = {
    rejected_by_issuer: "O banco do cliente recusou o cartão.",
    insufficient_amount: "Saldo ou limite insuficiente no cartão.",
    high_risk: "Pagamento recusado pela análise de segurança. Tente outro cartão.",
    in_review: "Pagamento recusado pela análise de segurança. Tente outro cartão.",
    bad_filled_card_data: "Dados do cartão incorretos. Tente de novo.",
    canceled_on_terminal: "A cobrança foi cancelada na maquininha.",
    canceled_by_api: "A cobrança foi cancelada.",
    processing_error: "A maquininha teve um erro ao processar. Tente de novo.",
    expired: "O tempo para pagar acabou.",
  };
  return map[detail] ?? `O pagamento não foi aprovado${detail ? ` (${detail})` : ""}.`;
}

export function PointChargeDialog({
  methodId,
  optionId,
  optionLabel,
  amount,
  description,
  onPaid,
  onClose,
}: {
  methodId: string;
  optionId: string;
  /** Ex.: "Crédito 5x": aparece para lembrar o cliente de escolher igual na maquininha. */
  optionLabel: string;
  amount: number;
  description: string;
  /** Pagamento aprovado: registra a venda. Erro aqui aparece na janela (o pagamento já foi feito). */
  onPaid: (payment: { account: string; paymentId: string; label?: string }) => Promise<void>;
  onClose: () => void;
}) {
  const [phase, setPhase] = useState<Phase>({ step: "starting" });
  /** Chave da tentativa atual (nova a cada "Tentar de novo"). */
  const [requestKey, setRequestKey] = useState(newKey);
  const paidRef = useRef(false);
  const onPaidRef = useRef(onPaid);
  useEffect(() => {
    onPaidRef.current = onPaid;
  }, [onPaid]);
  /** A janela ainda está aberta? (o registro do pagamento termina depois que o acompanhamento para) */
  const openRef = useRef(true);
  useEffect(() => {
    openRef.current = true;
    return () => {
      openRef.current = false;
    };
  }, []);

  // manda a cobrança para a maquininha (de novo a cada "Tentar de novo")
  useEffect(() => {
    let alive = true;
    startOnce({ methodId, optionId, amount, description, requestKey })
      .then((r) => {
        if (!alive) return;
        if (r.error || !r.orderId || !r.account) setPhase({ step: "failed", message: r.error ?? "Não deu para mandar a cobrança." });
        else setPhase({ step: "waiting", account: r.account, orderId: r.orderId, model: r.model, atTerminal: false });
      })
      .catch(() => alive && setPhase({ step: "failed", message: "Não deu para falar com o servidor. Confira a internet." }));
    return () => {
      alive = false;
    };
  }, [methodId, optionId, amount, description, requestKey]);

  // acompanha a cobrança até o cliente pagar (ou recusar, expirar, cancelar)
  const waitingOrder = phase.step === "waiting" ? `${phase.account}|${phase.orderId}` : "";
  useEffect(() => {
    if (!waitingOrder) return;
    const [account, orderId] = waitingOrder.split("|");
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      const r = await checkPointCharge(account, orderId).catch(() => ({ error: "sem conexão" }));
      if (!alive) return;
      if ("error" in r) {
        timer = setTimeout(tick, 4000); // sem internet por um instante: continua tentando
        return;
      }
      if (r.status === "processed" && r.paymentId) {
        if (paidRef.current) return;
        paidRef.current = true;
        // "saving" encerra este acompanhamento (alive vira false): daqui em diante vale openRef
        setPhase({ step: "saving", label: r.label });
        try {
          await onPaidRef.current({ account, paymentId: r.paymentId, label: r.label });
          if (openRef.current) setPhase({ step: "done" });
        } catch (e) {
          if (openRef.current)
            setPhase({
              step: "failed",
              message: `O pagamento foi APROVADO, mas a venda não foi registrada: ${e instanceof Error ? e.message : "erro"}. Não cobre de novo: lance a venda sem cobrar e confira na tela de conferência.`,
              paid: true,
            });
        }
        return;
      }
      if (["failed", "expired", "canceled", "refunded"].includes(r.status)) {
        setPhase({ step: "failed", message: refusal(r.status === "expired" ? "expired" : r.detail) });
        return;
      }
      setPhase((p) => (p.step === "waiting" ? { ...p, atTerminal: p.atTerminal || r.status === "at_terminal" } : p));
      timer = setTimeout(tick, 2500);
    };
    timer = setTimeout(tick, 1500);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [waitingOrder]);

  const cancel = async () => {
    if (phase.step !== "waiting") return onClose();
    setPhase({ ...phase, canceling: true });
    const r = await cancelPointCharge(phase.account, phase.orderId).catch(() => ({ error: "Não deu para falar com o servidor." }));
    if (r.error) {
      setPhase((p) => (p.step === "waiting" ? { ...p, canceling: false } : p));
      void alertDialog(`${r.error}\n\nSe a cobrança continuar na maquininha, cancele por lá.`, "Não deu para cancelar");
    }
    // o resultado (cancelada ou, se o cliente já pagou, aprovada) chega pelo acompanhamento
  };

  const retry = () => {
    paidRef.current = false;
    setPhase({ step: "starting" });
    setRequestKey(newKey());
  };

  // pago e ainda não registrado: recarregar ou fechar a página perde o aviso de que o cliente já pagou
  const paidNotSaved = phase.step === "saving" || (phase.step === "failed" && !!phase.paid);
  useEffect(() => {
    if (!paidNotSaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [paidNotSaved]);

  const closable = (phase.step === "failed" && !phase.paid) || phase.step === "starting";

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-labelledby="cobranca-titulo">
      <div className="absolute inset-0 animate-fade-in bg-black/60" aria-hidden />
      <div className="relative w-full max-w-md space-y-5 rounded-t-2xl bg-card p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="cobranca-titulo" className="text-lg font-bold">Cobrar na maquininha</h2>
            <p className="text-sm text-muted">{optionLabel}</p>
          </div>
          {closable && (
            <button type="button" onClick={onClose} className={`${iconBtn} -mt-2 -mr-2`} aria-label="Fechar">
              <X className="size-5" aria-hidden />
            </button>
          )}
        </div>

        <p className="text-center text-4xl font-black tabular-nums">{formatPrice(amount)}</p>

        <div role="status" aria-live="polite" className="min-h-24">
          {phase.step === "starting" && (
            <p className="flex items-center justify-center gap-2 text-muted">
              <Loader2 className="size-5 animate-spin" aria-hidden /> Mandando para a maquininha…
            </p>
          )}
          {phase.step === "waiting" && (
            <div className="space-y-2 text-center">
              <p className="flex items-center justify-center gap-2 font-semibold">
                <Loader2 className="size-5 animate-spin" aria-hidden />
                {phase.canceling ? "Cancelando…" : phase.atTerminal ? "Aguardando o cliente pagar…" : "Esperando a maquininha…"}
              </p>
              {!phase.atTerminal && !phase.canceling && (
                <p className="text-sm text-muted">
                  Se a cobrança não aparecer na {phase.model ?? "maquininha"}, toque em <strong>Atualizar</strong> nela.
                </p>
              )}
              {phase.model !== "Point Pro 3" && /\d+x/.test(optionLabel) && (
                <p className="rounded-xl bg-amber-500/10 px-3 py-2 text-sm">
                  Peça para o cliente escolher <strong>{optionLabel.replace(/^Crédito /, "")}</strong> na maquininha.
                </p>
              )}
            </div>
          )}
          {phase.step === "saving" && (
            <p className="flex items-center justify-center gap-2 font-semibold text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="size-5" aria-hidden /> Pago{phase.label ? ` (${phase.label})` : ""}! Registrando…
            </p>
          )}
          {phase.step === "done" && (
            <p className="flex items-center justify-center gap-2 font-semibold text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="size-5" aria-hidden /> Pago e registrado.
            </p>
          )}
          {phase.step === "failed" && (
            <p role="alert" className="flex gap-2 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-red-700 dark:text-red-300" aria-hidden /> {phase.message}
            </p>
          )}
        </div>

        <div className="flex gap-2">
          {phase.step === "waiting" && (
            <button type="button" onClick={cancel} disabled={phase.canceling} className={`${btn.secondary} flex-1`}>
              Cancelar cobrança
            </button>
          )}
          {phase.step === "failed" && !phase.paid && (
            <>
              <button type="button" onClick={onClose} className={`${btn.secondary} flex-1`}>Voltar</button>
              <button type="button" onClick={retry} className={`${btn.primary} flex-1`}>
                <CreditCard className="size-4" aria-hidden /> Tentar de novo
              </button>
            </>
          )}
          {phase.step === "failed" && phase.paid && (
            <button type="button" onClick={onClose} className={`${btn.primary} flex-1`}>Entendi</button>
          )}
        </div>
      </div>
    </div>
  );
}
