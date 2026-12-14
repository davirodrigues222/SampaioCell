"use client";

/**
 * Peças da conferência da maquininha, usadas na tela de conferência (o dia inteiro)
 * e direto na venda / OS (o bloco "Conferir com a maquininha").
 * Conferir = ligar a venda do sistema ao pagamento real da maquininha do Mercado Pago;
 * a taxa da venda vira a real (valor da venda − o que caiu na conta).
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, RefreshCw, Undo2 } from "lucide-react";
import { fetchMachinePayments } from "@/app/admin/maquininha/actions";
import { formatPrice } from "@/lib/format";
import { adminActions, orderTotal } from "@/lib/admin/store";
import type { AdminData, CardMatch, Order, ServiceOrder } from "@/lib/admin/types";
import type { MachinePayment } from "@/lib/point";
import { runOrAlert } from "./use-action";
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
      returned: o.status === "devolvido" || !!o.returnInfo,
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
}: {
  row: SaleRow;
  state: ReturnType<typeof matchState>;
  loading: boolean;
  /** Ao lado de "nenhuma venda encontrada" (ex.: "Buscar de novo"). */
  emptyAction?: React.ReactNode;
}) {
  const [picked, setPicked] = useState("");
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

  const feeBack = reversedPayment && row.match ? Math.round((Math.min(reversedPayment.feeRefunded, row.match.fee) - row.match.feeRefunded) * 100) / 100 : 0;
  const refundFee = () => {
    if (!row.match) return;
    setBusy(true);
    void runOrAlert(() => adminActions.refundCardFee(row.match!.account, row.match!.mpPaymentId)).finally(() => setBusy(false));
  };

  const undo = () => {
    if (!row.match || !window.confirm(`Desfazer a conferência de ${row.title}? A taxa volta a ser a cadastrada.`)) return;
    setBusy(true);
    void runOrAlert(() => adminActions.undoCardMatch(row.match!.mpPaymentId)).finally(() => setBusy(false));
  };

  return (
    <div className="space-y-3">
      {reversedPayment && !row.returned && (
        <p role="alert" className="flex gap-2 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-red-700 dark:text-red-300" aria-hidden />
          <span>
            <strong>{reversal(reversedPayment)}.</strong>{" "}
            {row.refKind === "pedido" ? (
              <>Registre a devolução na venda (botão “Registrar devolução”) para o caixa e o estoque ficarem certos.</>
            ) : (
              <>
                Lance o valor devolvido como saída no{" "}
                <Link href="/admin/financeiro" className="font-semibold underline underline-offset-2">Financeiro</Link> para o caixa ficar certo.
              </>
            )}
          </span>
        </p>
      )}

      {feeBack > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line px-3 py-2 text-sm">
          <span>
            No estorno, o Mercado Pago devolveu <strong className="tabular-nums">{formatPrice(feeBack)}</strong> de taxa.
          </span>
          <button type="button" onClick={refundFee} disabled={busy} className={`${btn.secondary} min-h-10! px-3.5! text-sm`}>
            Tirar a taxa do caixa
          </button>
        </div>
      )}
      {row.match && row.match.feeRefunded > 0 && (
        <p className="text-sm text-muted tabular-nums">Taxa devolvida pelo Mercado Pago no estorno: {formatPrice(row.match.feeRefunded)} (já tirada do caixa).</p>
      )}

      {row.match ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-500/10 px-3 py-2 text-sm">
          <span className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-700 dark:text-emerald-300" aria-hidden />
            <span className="tabular-nums">
              Maquininha às {timeOf(row.match.paidAt)}
              {row.match.label ? ` · ${row.match.label}` : ""} · taxa real <strong>{formatPrice(row.match.fee)}</strong> · caiu{" "}
              <strong>{formatPrice(row.match.net)}</strong>
              {row.match.mpAmount > row.charged + 0.05 && ` (cliente pagou ${formatPrice(row.match.mpAmount)} com juros)`}
            </span>
          </span>
          {row.match.feeRefunded === 0 && (
            <button type="button" onClick={undo} disabled={busy} className={`${btn.ghost} min-h-10! px-3! text-sm`}>
              <Undo2 className="size-4" aria-hidden /> Desfazer
            </button>
          )}
        </div>
      ) : loading ? (
        <p className="text-sm text-muted">Buscando as vendas da maquininha…</p>
      ) : options.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted">
          <span>Nenhuma venda da maquininha com esse valor neste dia. A taxa continua a cadastrada ({formatPrice(row.fee)}).</span>
          {emptyAction}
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
          {chosen && (
            <p className="w-full text-sm text-muted tabular-nums">
              Taxa cadastrada {formatPrice(row.fee)} → taxa real{" "}
              <strong className="text-text">{formatPrice(Math.max(Math.round((row.charged - chosen.net) * 100) / 100, 0))}</strong>
              {chosen.id === suggested && !picked ? " · sugerido pelo valor e horário" : ""}
            </p>
          )}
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
  if (!rows.length) return null;

  // a sugestão considera as outras vendas do dia, para não sugerir o mesmo pagamento duas vezes
  const dayRows = salesOfDay(data, day);
  const state = matchState(dayRows, machine.payments, data.cardMatches);
  const retry = (
    <button type="button" onClick={machine.refresh} disabled={machine.refreshing} className={`${btn.secondary} min-h-10! px-3.5! text-sm`}>
      <RefreshCw className={`size-4 ${machine.refreshing ? "animate-spin" : ""}`} aria-hidden /> {machine.refreshing ? "Buscando…" : "Buscar de novo"}
    </button>
  );

  return (
    <div className={className}>
      {rows.map((row, i) => (
        <div key={row.key} className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="font-semibold">
              Conferência da maquininha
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
          <MatchControl row={row} state={state} loading={machine.loading} emptyAction={retry} />
        </div>
      ))}
      {machine.errors.map((e) => (
        <p key={e} role="alert" className="text-sm font-medium text-red-700 dark:text-red-300">{e}</p>
      ))}
    </div>
  );
}
