"use client";

/**
 * Peças da conferência da maquininha, usadas na tela de conferência (o dia inteiro)
 * e direto na venda / OS (o bloco "Conferir com a maquininha").
 * Conferir = ligar a venda do sistema ao pagamento real da maquininha do Mercado Pago;
 * a taxa da venda vira a real (valor da venda − o que caiu na conta).
 */
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, CreditCard, RefreshCw, Undo2, X } from "lucide-react";
import { fetchMachinePayments } from "@/app/admin/maquininha/actions";
import { formatPrice } from "@/lib/format";
import { adminActions, orderTotal } from "@/lib/admin/store";
import type { AdminData, CardMatch, Order, ServiceOrder } from "@/lib/admin/types";
import type { MachinePayment } from "@/lib/point";
import { OrderReturnDialog } from "./order-return";
import { confirmDialog } from "./dialogs";
import { runOrAlert, useAction } from "./use-action";
import { Badge, btn, iconBtn, inputClass } from "./ui";

/* ---------- Datas (horário de Fortaleza) ---------- */

const TZ = "America/Fortaleza";
export const dayOf = (iso: string) => new Date(iso).toLocaleDateString("sv-SE", { timeZone: TZ });
export const timeOf = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });

/* ---------- Vendas do sistema que passam na maquininha ---------- */

/** Uma venda no cartão do sistema (venda no balcão, ou uma das formas de pagamento da OS). */
export type SaleRow = {
  key: string;
  refKind: "pedido" | "os";
  refId: string;
  line: number;
  title: string;
  href: string;
  at: string;
  label: string;
  /** O que o cliente pagou (com a taxa repassada, se houver). */
  charged: number;
  fee: number;
  account: string;
  match?: CardMatch;
  /** A devolução já foi registrada no sistema (venda devolvida). */
  returned?: boolean;
};

const accountOf = (data: AdminData, methodId?: string) => data.paymentMethods.find((m) => m.id === methodId)?.mpAccount;
const matchOf = (data: AdminData, refKind: "pedido" | "os", refId: string, line: number) =>
  data.cardMatches.find((m) => m.refKind === refKind && m.refId === refId && m.line === line);

/** Venda no balcão paga numa maquininha do Mercado Pago (vazio se não for o caso). */
export function orderRows(data: AdminData, o: Order): SaleRow[] {
  if (o.channel !== "balcao" || o.status === "cancelado") return [];
  const match = matchOf(data, "pedido", o.id, 0);
  const returned = o.status === "devolvido" || !!o.returnInfo;
  // devolvida antes de conferir: não tem mais o que conferir
  if (returned && !match) return [];
  const account = match?.account ?? accountOf(data, o.paymentMethodId);
  if (!account) return [];
  return [
    {
      key: `pedido-${o.id}`,
      refKind: "pedido",
      refId: o.id,
      line: 0,
      title: `Venda #${o.number}`,
      href: `/admin/vendas/${o.id}`,
      at: o.createdAt,
      label: o.paymentLabel ?? "Cartão",
      charged: orderTotal(o),
      fee: o.fee,
      account,
      match,
      returned,
    },
  ];
}

/** Formas de pagamento da OS entregue que passaram numa maquininha do Mercado Pago. */
export function serviceRows(data: AdminData, so: ServiceOrder): SaleRow[] {
  if (!so.deliveredAt || !data.finance.some((f) => f.ref?.kind === "os" && f.ref.id === so.id)) return [];
  return so.payments.flatMap((p, line) => {
    const match = matchOf(data, "os", so.id, line);
    const account = match?.account ?? accountOf(data, p.methodId);
    if (!account) return [];
    return [
      {
        key: `os-${so.id}-${line}`,
        refKind: "os" as const,
        refId: so.id,
        line,
        title: `OS #${so.number}${so.payments.length > 1 ? ` (${line + 1}ª forma)` : ""}`,
        href: `/admin/os/${so.id}`,
        at: so.deliveredAt!,
        label: p.label,
        charged: p.charged,
        fee: p.fee,
        account,
        match,
        returned: !!match?.reversalEntry,
      },
    ];
  });
}

/** Todas as vendas na maquininha de um dia. */
export function salesOfDay(data: AdminData, day: string): SaleRow[] {
  return [
    ...data.orders.filter((o) => dayOf(o.createdAt) === day).flatMap((o) => orderRows(data, o)),
    ...data.serviceOrders.filter((so) => so.deliveredAt && dayOf(so.deliveredAt) === day).flatMap((so) => serviceRows(data, so)),
  ].sort((a, b) => a.at.localeCompare(b.at));
}

/* ---------- Pagamentos da maquininha ---------- */

/** Ainda vale como venda (aprovada e sem estorno). Mesma regra de lib/point.ts. */
const isActive = (p: MachinePayment) => p.status === "aprovada" && p.refunded === 0;

/** O que aconteceu com uma venda conferida que foi desfeita na maquininha. */
function reversal(p: MachinePayment) {
  if (p.status === "estornada") return `Estornada na maquininha (${formatPrice(p.refunded || p.amount)} devolvido ao cliente)`;
  if (p.status === "cancelada") return "Cancelada na maquininha";
  if (p.status === "contestada") return "Contestada pelo cliente no banco (chargeback)";
  return `Estornada em parte na maquininha (${formatPrice(p.refunded)} devolvido ao cliente)`;
}

/** O estorno de uma venda conferida, pronto para registrar no sistema. */
export function reversalOf(row: SaleRow, p: MachinePayment) {
  const m = row.match!;
  return {
    account: m.account,
    paymentId: m.mpPaymentId,
    /** O que sai do caixa: o que voltou para o cartão, sem os juros que o cliente pagou (nunca entraram). */
    refunded: Math.min(p.refunded || p.amount, row.charged),
    /** Taxa que o Mercado Pago devolveu e ainda está nas despesas. */
    feeBack: Math.max(Math.round((Math.min(p.feeRefunded, m.fee) - m.feeRefunded) * 100) / 100, 0),
  };
}

/** A maquininha pode ter cobrado a mais (juros pagos pelo cliente), nunca a menos. */
const fits = (p: MachinePayment, row: SaleRow) => p.account === row.account && p.amount >= row.charged - 0.05;
const sameValue = (p: MachinePayment, row: SaleRow) => Math.abs(p.amount - row.charged) <= 0.05;
const distance = (p: MachinePayment, row: SaleRow) => Math.abs(new Date(p.paidAt).getTime() - new Date(row.at).getTime());

/** Busca as vendas da maquininha de um dia. `refresh()` busca de novo. */
export function useMachinePayments(day: string, accounts: string[]) {
  const key = [...new Set(accounts)].sort().join(",");
  const [tick, setTick] = useState(0);
  const [result, setResult] = useState<{ day: string; key: string; tick: number; payments: MachinePayment[]; errors: string[] } | null>(null);

  useEffect(() => {
    if (!key) return;
    let alive = true;
    fetchMachinePayments(day, key.split(","))
      .then((r) => alive && setResult({ day, key, tick, ...r }))
      .catch(() => alive && setResult({ day, key, tick, payments: [], errors: ["Não deu para falar com o servidor. Confira a internet e tente de novo."] }));
    return () => {
      alive = false;
    };
  }, [day, key, tick]);

  // voltou para a aba (ex.: depois de estornar na maquininha) → busca de novo
  useEffect(() => {
    if (!key) return;
    const onFocus = () => document.visibilityState === "visible" && setTick((t) => t + 1);
    document.addEventListener("visibilitychange", onFocus);
    return () => document.removeEventListener("visibilitychange", onFocus);
  }, [key]);

  const current = result?.day === day && result.key === key ? result : null;
  return {
    /** Ainda não chegou nada para este dia. */
    loading: !!key && !current,
    /** Buscando de novo (já tem um resultado na tela). */
    refreshing: !!current && current.tick !== tick,
    payments: current?.payments ?? [],
    errors: current?.errors ?? [],
    refresh: () => setTick((t) => t + 1),
  };
}

/** O que a tela precisa para conferir um grupo de vendas com os pagamentos da maquininha. */
export function matchState(rows: SaleRow[], payments: MachinePayment[], matches: CardMatch[]) {
  const used = new Set(matches.map((m) => m.mpPaymentId));
  const free = payments.filter((p) => isActive(p) && !used.has(p.id));
  // vendas já conferidas que depois foram desfeitas na maquininha
  const reversed = new Map(payments.filter((p) => used.has(p.id) && !isActive(p)).map((p) => [p.id, p]));

  // sugere, para cada venda a conferir, o pagamento de mesmo valor mais perto no horário
  const taken = new Set<string>();
  const suggestions = new Map<string, string>();
  for (const row of rows) {
    if (row.match) continue;
    const best = free.filter((p) => !taken.has(p.id) && p.account === row.account && sameValue(p, row)).sort((a, b) => distance(a, row) - distance(b, row))[0];
    if (best) {
      taken.add(best.id);
      suggestions.set(row.key, best.id);
    }
  }

  const isReversed = (row: SaleRow) => !!row.match && reversed.has(row.match.mpPaymentId);
  return {
    free,
    reversed,
    suggestions,
    isReversed,
    /** Conferidas que foram estornadas e ainda não têm a devolução registrada. */
    alerts: rows.filter((r) => isReversed(r) && !r.returned).length,
    pending: rows.filter((r) => !r.match).length,
  };
}

/* ---------- Telas ---------- */

/** Selo da venda: a conferir, conferida, estornada... */
export function MatchBadge({ row, reversed }: { row: SaleRow; reversed: boolean }) {
  if (!row.match) return <Badge tone="warning">A conferir</Badge>;
  if (!reversed) return <Badge tone="success">Conferido</Badge>;
  return row.returned ? <Badge tone="neutral">Estornada e devolvida</Badge> : <Badge tone="danger">Estornada</Badge>;
}

/**
 * Conferência de uma venda: mostra a conferência feita (com "Desfazer"), ou a escolha
 * do pagamento da maquininha já com a sugestão, e o aviso de estorno.
 */
export function MatchControl({
  row,
  state,
  loading,
  emptyAction,
  onRegister,
}: {
  row: SaleRow;
  state: ReturnType<typeof matchState>;
  loading: boolean;
  /** Abre a janela de registrar o estorno (sem ela: na venda, leva até a venda; na OS, registra direto). */
  onRegister?: (row: SaleRow) => void;
  /** Ao lado de "nenhuma venda encontrada" (ex.: "Buscar de novo"). */
  emptyAction?: React.ReactNode;
}) {
  const [picked, setPicked] = useState("");
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const suggested = state.suggestions.get(row.key) ?? "";
  const options = state.free
    .filter((p) => fits(p, row))
    .sort((a, b) => Number(sameValue(b, row)) - Number(sameValue(a, row)) || distance(a, row) - distance(b, row));
  const choice = picked && options.some((p) => p.id === picked) ? picked : suggested;
  const chosen = options.find((p) => p.id === choice);
  const reversedPayment = row.match && state.reversed.get(row.match.mpPaymentId);

  const confirm = () => {
    if (!chosen) return;
    setBusy(true);
    void runOrAlert(() =>
      adminActions.confirmCardMatch({ refKind: row.refKind, refId: row.refId, line: row.line, account: chosen.account, paymentId: chosen.id }),
    ).finally(() => setBusy(false));
  };

  const pendingReversal = reversedPayment && !row.returned ? reversalOf(row, reversedPayment) : undefined;
  // devolução registrada à parte (ex.: pelo botão da venda): a taxa devolvida ainda pode sair aqui
  const feeBack = reversedPayment && row.returned ? reversalOf(row, reversedPayment).feeBack : 0;
  const register = () => {
    if (onRegister) return onRegister(row);
    if (!row.match) return;
    setBusy(true);
    void runOrAlert(() => adminActions.registerCardReversal(row.match!.account, row.match!.mpPaymentId)).finally(() => setBusy(false));
  };
  const refundFee = () => {
    if (!row.match) return;
    setBusy(true);
    void runOrAlert(() => adminActions.refundCardFee(row.match!.account, row.match!.mpPaymentId)).finally(() => setBusy(false));
  };

  const undo = async () => {
    if (!row.match) return;
    const sure = await confirmDialog({
      title: "Desfazer a conferência?",
      message: `${row.title}: a taxa volta a ser a cadastrada (${formatPrice(row.fee)}).`,
      confirmLabel: "Desfazer",
      danger: true,
    });
    if (!sure) return;
    setBusy(true);
    void runOrAlert(() => adminActions.undoCardMatch(row.match!.mpPaymentId)).finally(() => setBusy(false));
  };

  return (
    <div className="space-y-3">
      {reversedPayment && pendingReversal && (
        <div role="alert" className="space-y-2 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm">
          <p className="flex gap-2">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-red-700 dark:text-red-300" aria-hidden />
            <span>
              <strong>{reversal(reversedPayment)}.</strong>{" "}
              {row.refKind === "pedido" ? (
                <>Registre a devolução para o caixa, o estoque e a taxa ficarem certos.</>
              ) : (
                <>
                  Registre o estorno: sai <strong className="tabular-nums">{formatPrice(pendingReversal.refunded)}</strong> do caixa
                  {pendingReversal.feeBack > 0 && (
                    <>
                      {" "}e a taxa de <strong className="tabular-nums">{formatPrice(pendingReversal.feeBack)}</strong> devolvida pelo Mercado Pago sai das despesas
                    </>
                  )}
                  .
                </>
              )}
            </span>
          </p>
          {row.refKind === "pedido" && !onRegister ? (
            <Link href={row.href} className={`${btn.primary} min-h-10! px-3.5! text-sm`}>
              Abrir a venda e registrar
            </Link>
          ) : (
            <button type="button" onClick={register} disabled={busy} className={`${btn.primary} min-h-10! px-3.5! text-sm`}>
              {busy ? "Registrando…" : row.refKind === "pedido" ? "Registrar a devolução" : "Registrar o estorno"}
            </button>
          )}
        </div>
      )}

      {feeBack > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line px-3 py-2 text-sm">
          <span>
            O Mercado Pago devolveu <strong className="tabular-nums">{formatPrice(feeBack)}</strong> de taxa no estorno.
          </span>
          <button type="button" onClick={refundFee} disabled={busy} className={`${btn.secondary} min-h-10! px-3.5! text-sm`}>
            Tirar a taxa do caixa
          </button>
        </div>
      )}

      {row.match ? (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <CheckCircle2 className="size-4 shrink-0 text-emerald-700 dark:text-emerald-300" aria-hidden />
          <span className="tabular-nums text-muted">
            {timeOf(row.match.paidAt)}
            {row.match.label ? ` · ${row.match.label}` : ""} · taxa real <strong className="text-text">{formatPrice(row.match.fee)}</strong>
            {row.match.mpAmount > row.charged + 0.05 && ` · cliente pagou ${formatPrice(row.match.mpAmount)} com juros`}
            {row.match.feeRefunded > 0 && ` · ${formatPrice(row.match.feeRefunded)} de taxa devolvida no estorno`}
          </span>
          {row.match.feeRefunded === 0 && (
            <button type="button" onClick={undo} disabled={busy} className="ml-auto inline-flex min-h-9 items-center gap-1 rounded-full px-2 text-muted hover:bg-text/5 hover:text-text">
              <Undo2 className="size-3.5" aria-hidden /> Desfazer
            </button>
          )}
        </p>
      ) : loading ? (
        <p className="text-sm text-muted">Buscando na maquininha…</p>
      ) : options.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted">
          <span>Não achei esta venda na maquininha. A taxa fica a cadastrada.</span>
          {emptyAction}
        </div>
      ) : chosen && !choosing ? (
        <div className="space-y-2 rounded-xl bg-text/5 px-3 py-2.5 text-sm">
          <p className="tabular-nums">
            <span className="text-muted">Achei na maquininha:</span> {timeOf(chosen.paidAt)} · {chosen.label} · {formatPrice(chosen.amount)}
            <span className="block text-muted">
              Taxa real <strong className="text-text">{formatPrice(Math.max(Math.round((row.charged - chosen.net) * 100) / 100, 0))}</strong> (cadastrada{" "}
              {formatPrice(row.fee)})
            </span>
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={confirm} disabled={busy} className={`${btn.primary} min-h-10! px-4! text-sm`}>
              {busy ? "Conferindo…" : "É essa, confirmar"}
            </button>
            {options.length > 1 && (
              <button type="button" onClick={() => setChoosing(true)} className={`${btn.ghost} min-h-10! px-3! text-sm`}>
                Escolher outra
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={choice}
            onChange={(e) => setPicked(e.target.value)}
            aria-label={`Pagamento da maquininha para ${row.title}`}
            className={`${inputClass} h-11! min-w-0 flex-1`}
          >
            <option value="">Escolha a venda da maquininha…</option>
            {options.map((p) => (
              <option key={p.id} value={p.id}>
                {timeOf(p.paidAt)} · {p.label} · {formatPrice(p.amount)} → caiu {formatPrice(p.net)}
              </option>
            ))}
          </select>
          <button type="button" onClick={confirm} disabled={!chosen || busy} className={`${btn.primary} min-h-11!`}>
            {busy ? "Conferindo…" : "Confirmar"}
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Bloco "Conferir com a maquininha" dentro da venda ou da OS: busca sozinho as vendas
 * da maquininha do dia e sugere a certa. Não aparece se a venda não passou numa
 * maquininha ligada ao Mercado Pago.
 */
export function CardCheck({ rows, data, className = "space-y-3 border-t border-line pt-3" }: { rows: SaleRow[]; data: AdminData; className?: string }) {
  const day = rows[0] ? dayOf(rows[0].at) : "";
  const machine = useMachinePayments(day, rows.map((r) => r.account));
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [seen, setSeen] = useState(readSeen);
  if (!rows.length) return null;

  // a sugestão considera as outras vendas do dia, para não sugerir o mesmo pagamento duas vezes
  const dayRows = salesOfDay(data, day);
  const state = matchState(dayRows, machine.payments, data.cardMatches);

  // estorno ainda não registrado: a janela abre sozinha uma vez; depois, pelo botão do aviso
  const pending = rows.filter((r) => state.isReversed(r) && !r.returned);
  const dialogRow = (openKey ? pending.find((r) => r.key === openKey) : undefined) ?? pending.find((r) => !seen.includes(r.match!.mpPaymentId));
  const payment = dialogRow && state.reversed.get(dialogRow.match!.mpPaymentId);
  const info = dialogRow && payment ? reversalOf(dialogRow, payment) : undefined;
  const order = dialogRow?.refKind === "pedido" ? data.orders.find((o) => o.id === dialogRow.refId) : undefined;
  const closeDialog = () => {
    if (info) setSeen(markSeen(info.paymentId));
    setOpenKey(null);
  };

  return (
    <div className={className}>
      {rows.map((row, i) => (
        <div key={row.key} className="space-y-1.5">
          <div className="flex items-center gap-2">
            <p className="min-w-0 flex-1 truncate font-semibold">
              Conferência
              {rows.length > 1 && <span className="font-normal text-muted"> · {row.label}</span>}
            </p>
            <span className="flex items-center gap-1">
              <MatchBadge row={row} reversed={state.isReversed(row)} />
              {i === 0 && (
                <button
                  type="button"
                  onClick={machine.refresh}
                  disabled={machine.loading || machine.refreshing}
                  className={`${iconBtn} size-9! text-muted`}
                  aria-label="Buscar de novo na maquininha"
                  title="Buscar de novo na maquininha"
                >
                  <RefreshCw className={`size-4 ${machine.refreshing ? "animate-spin" : ""}`} aria-hidden />
                </button>
              )}
            </span>
          </div>
          <MatchControl row={row} state={state} loading={machine.loading} onRegister={(r) => setOpenKey(r.key)} />
        </div>
      ))}
      {machine.errors.map((e) => (
        <p key={e} role="alert" className="text-sm font-medium text-red-700 dark:text-red-300">{e}</p>
      ))}
      {dialogRow && info && (order ? (
        <OrderReturnDialog key={info.paymentId} order={order} machineRefund={info} onClose={closeDialog} />
      ) : dialogRow.refKind === "os" ? (
        <ServiceReversalDialog key={info.paymentId} row={dialogRow} info={info} onClose={closeDialog} />
      ) : null)}
    </div>
  );
}

/* ---------- Estorno: a janela que abre sozinha uma vez por estorno ---------- */

const SEEN_KEY = "sc-estornos-avisados";

function readSeen(): string[] {
  try {
    return typeof window === "undefined" ? [] : JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]");
  } catch {
    return [];
  }
}

function markSeen(paymentId: string) {
  const list = [...readSeen().filter((id) => id !== paymentId), paymentId].slice(-50);
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify(list));
  } catch {
    /* sem localStorage: avisa de novo na próxima vez */
  }
  return list;
}

/** Estorno na maquininha de uma OS: um botão lança a saída e tira a taxa devolvida. */
function ServiceReversalDialog({ row, info, onClose }: { row: SaleRow; info: ReturnType<typeof reversalOf>; onClose: () => void }) {
  const action = useAction();
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const submit = async () => {
    const ok = await action.run(() => adminActions.registerCardReversal(info.account, info.paymentId));
    if (ok) onClose();
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-labelledby="estorno-titulo">
      <div className="absolute inset-0 animate-fade-in bg-black/60" onClick={onClose} aria-hidden />
      <div className="relative w-full max-w-md space-y-4 rounded-t-2xl bg-card p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3">
          <h2 id="estorno-titulo" className="flex items-center gap-2 text-lg font-bold">
            <CreditCard className="size-5 text-red-700 dark:text-red-300" aria-hidden /> Estorno na maquininha
          </h2>
          <button ref={closeRef} type="button" onClick={onClose} className={`${iconBtn} -mt-2 -mr-2`} aria-label="Fechar sem registrar">
            <X className="size-5" aria-hidden />
          </button>
        </div>
        <p>
          A maquininha devolveu <strong className="tabular-nums">{formatPrice(info.refunded)}</strong> para o cartão do cliente ({row.title}). Quer
          registrar o estorno agora?
        </p>
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
          <li>
            Sai <strong className="text-text tabular-nums">{formatPrice(info.refunded)}</strong> do caixa como “Devolução”.
          </li>
          {info.feeBack > 0 && (
            <li>
              A taxa de <strong className="text-text tabular-nums">{formatPrice(info.feeBack)}</strong> que o Mercado Pago devolveu sai das despesas.
            </li>
          )}
        </ul>
        {action.error && <p role="alert" className="text-sm font-medium text-red-700 dark:text-red-300">{action.error}</p>}
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className={`${btn.secondary} flex-1 sm:flex-none`}>Agora não</button>
          <button type="button" onClick={submit} disabled={action.pending} className={`${btn.primary} flex-1`}>
            {action.pending ? "Registrando…" : "Registrar o estorno"}
          </button>
        </div>
      </div>
    </div>
  );
}
