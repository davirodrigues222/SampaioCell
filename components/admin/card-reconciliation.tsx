"use client";

/**
 * Conferência da maquininha (fase 1).
 * Mostra as vendas no cartão de um dia (balcão e OS entregues) ao lado das vendas que a
 * maquininha do Mercado Pago realmente fez. Ao confirmar, a taxa da venda vira a taxa real
 * (valor da venda − o que caiu na conta). Nada aqui trava uma venda: quem não confere fica
 * com a taxa cadastrada.
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, CreditCard, RefreshCw, Undo2 } from "lucide-react";
import { fetchMachinePayments } from "@/app/admin/maquininha/actions";
import { formatPrice } from "@/lib/format";
import { adminActions, orderTotal, useAdminData } from "@/lib/admin/store";
import type { AdminData, CardMatch } from "@/lib/admin/types";
import type { MachinePayment } from "@/lib/point";
import { runOrAlert } from "./use-action";
import { AdminLoading, Badge, Card, EmptyState, PageTitle, btn, iconBtn, inputClass } from "./ui";

const TZ = "America/Fortaleza";
const dayOf = (iso: string) => new Date(iso).toLocaleDateString("sv-SE", { timeZone: TZ });
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const shiftDay = (day: string, n: number) => dayOf(new Date(new Date(`${day}T12:00:00-03:00`).getTime() + n * 86_400_000).toISOString());
const longDay = (day: string) =>
  new Date(`${day}T12:00:00-03:00`).toLocaleDateString("pt-BR", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" });

/** Uma venda no cartão do sistema (venda no balcão, ou uma das formas de pagamento da OS). */
type SaleRow = {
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

function salesOfDay(data: AdminData, day: string): SaleRow[] {
  const accountOf = (methodId?: string) => data.paymentMethods.find((m) => m.id === methodId)?.mpAccount;
  const matchOf = (refKind: "pedido" | "os", refId: string, line: number) =>
    data.cardMatches.find((m) => m.refKind === refKind && m.refId === refId && m.line === line);
  const rows: SaleRow[] = [];

  for (const o of data.orders) {
    if (o.channel !== "balcao" || o.status === "cancelado" || dayOf(o.createdAt) !== day) continue;
    const match = matchOf("pedido", o.id, 0);
    const account = match?.account ?? accountOf(o.paymentMethodId);
    if (!account) continue;
    rows.push({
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
    });
  }

  for (const so of data.serviceOrders) {
    if (!so.deliveredAt || dayOf(so.deliveredAt) !== day) continue;
    if (!data.finance.some((f) => f.ref?.kind === "os" && f.ref.id === so.id)) continue;
    so.payments.forEach((p, line) => {
      const match = matchOf("os", so.id, line);
      const account = match?.account ?? accountOf(p.methodId);
      if (!account) return;
      rows.push({
        key: `os-${so.id}-${line}`,
        refKind: "os",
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
      });
    });
  }
  return rows.sort((a, b) => a.at.localeCompare(b.at));
}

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

/** Sugere, para cada venda a conferir, o pagamento de mesmo valor mais perto no horário. */
function suggest(rows: SaleRow[], free: MachinePayment[]) {
  const taken = new Set<string>();
  const out = new Map<string, string>();
  for (const row of rows) {
    if (row.match) continue;
    const best = free
      .filter((p) => !taken.has(p.id) && sameValue(p, row) && p.account === row.account)
      .sort((a, b) => distance(a, row) - distance(b, row))[0];
    if (best) {
      taken.add(best.id);
      out.set(row.key, best.id);
    }
  }
  return out;
}

export function CardReconciliation() {
  const data = useAdminData();
  const [day, setDay] = useState(() => dayOf(new Date().toISOString()));
  // tick: "Atualizar" pede de novo o mesmo dia
  const [tick, setTick] = useState(0);
  const [result, setResult] = useState<{ day: string; tick: number; payments: MachinePayment[]; errors: string[] } | null>(null);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");

  const accounts = [...new Set((data?.paymentMethods ?? []).map((m) => m.mpAccount).filter(Boolean) as string[])].sort();
  const accountsKey = accounts.join(",");

  useEffect(() => {
    if (!accountsKey) return;
    let alive = true;
    fetchMachinePayments(day, accountsKey.split(","))
      .then((r) => alive && setResult({ day, tick, ...r }))
      .catch(() => alive && setResult({ day, tick, payments: [], errors: ["Não deu para falar com o servidor. Confira a internet e tente de novo."] }));
    return () => {
      alive = false;
    };
  }, [day, tick, accountsKey]);
  const loading = !!accountsKey && (result?.day !== day || result.tick !== tick);

  if (!data) return <AdminLoading />;

  const rows = salesOfDay(data, day);
  const used = new Set(data.cardMatches.map((m) => m.mpPaymentId));
  const payments = result?.day === day ? result.payments : [];
  const free = payments.filter((p) => isActive(p) && !used.has(p.id));
  // vendas já conferidas que depois foram desfeitas na maquininha
  const reversed = new Map(payments.filter((p) => used.has(p.id) && !isActive(p)).map((p) => [p.id, p]));
  const suggestions = suggest(rows, free);
  const claimed = new Set([...suggestions.values(), ...Object.values(picked)]);
  const orphans = free.filter((p) => !claimed.has(p.id));
  const pending = rows.filter((r) => !r.match).length;
  const isReversed = (row: SaleRow) => !!row.match && reversed.has(row.match.mpPaymentId);
  const alerts = rows.filter((r) => isReversed(r) && !r.returned).length;

  const confirm = (row: SaleRow, paymentId: string) => {
    const p = payments.find((x) => x.id === paymentId);
    if (!p) return;
    setBusy(row.key);
    void runOrAlert(() =>
      adminActions.confirmCardMatch({ refKind: row.refKind, refId: row.refId, line: row.line, account: p.account, paymentId: p.id }),
    ).finally(() => setBusy(""));
  };

  const undo = (row: SaleRow) => {
    if (!row.match || !window.confirm(`Desfazer a conferência de ${row.title}? A taxa volta a ser a cadastrada.`)) return;
    setBusy(row.key);
    void runOrAlert(() => adminActions.undoCardMatch(row.match!.mpPaymentId)).finally(() => setBusy(""));
  };

  return (
    <>
      <PageTitle
        title="Conferência da maquininha"
        back={{ href: "/admin/configuracoes", label: "Configurações" }}
        description="Compara as vendas no cartão com o que a maquininha do Mercado Pago realmente recebeu, e troca a taxa cadastrada pela taxa real."
      />

      {!accounts.length ? (
        <Card>
          <EmptyState
            icon={CreditCard}
            title="Nenhuma maquininha ligada ao Mercado Pago"
            text="Em Configurações → Formas de pagamento, abra a maquininha e escolha a conta do Mercado Pago."
          />
        </Card>
      ) : (
        <div className="space-y-5">
          <Card>
            <div className="flex flex-wrap items-center gap-2 p-4 md:px-5">
              <button type="button" onClick={() => setDay((d) => shiftDay(d, -1))} className={iconBtn} aria-label="Dia anterior">
                <ChevronLeft className="size-5" aria-hidden />
              </button>
              <input type="date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label="Dia" className={`${inputClass} w-auto!`} />
              <button type="button" onClick={() => setDay((d) => shiftDay(d, 1))} className={iconBtn} aria-label="Próximo dia">
                <ChevronRight className="size-5" aria-hidden />
              </button>
              <span className="text-sm text-muted first-letter:uppercase max-sm:w-full">{longDay(day)}</span>
              <button type="button" onClick={() => setTick((t) => t + 1)} disabled={loading} className={`${btn.secondary} ml-auto min-h-10! px-3.5! text-sm`}>
                <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} aria-hidden /> {loading ? "Buscando…" : "Atualizar"}
              </button>
            </div>
            {result?.day === day &&
              result.errors.map((e) => (
                <p key={e} role="alert" className="flex gap-2 border-t border-line px-4 py-3 text-sm font-medium text-red-700 md:px-5 dark:text-red-300">
                  <AlertTriangle className="size-4 shrink-0" aria-hidden /> {e}
                </p>
              ))}
          </Card>

          <Card
            title="Vendas no cartão"
            action={
              rows.length > 0 &&
              (alerts ? (
                <Badge tone="danger">{alerts === 1 ? "1 estorno" : `${alerts} estornos`}</Badge>
              ) : (
                <Badge tone={pending ? "warning" : "success"}>{pending ? `${pending} a conferir` : "Tudo conferido"}</Badge>
              ))
            }
          >
            {rows.length === 0 ? (
              <EmptyState icon={CreditCard} title="Nenhuma venda no cartão lançada no sistema neste dia" text="Vendas no balcão e OS entregues pagas na maquininha aparecem aqui." />
            ) : (
              <ul className="divide-y divide-line">
                {rows.map((row) => {
                  const options = free.filter((p) => fits(p, row)).sort((a, b) => Number(sameValue(b, row)) - Number(sameValue(a, row)) || distance(a, row) - distance(b, row));
                  const choice = picked[row.key] ?? suggestions.get(row.key) ?? "";
                  return (
                    <li key={row.key} className="space-y-3 p-4 md:px-5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <Link href={row.href} className="font-semibold hover:underline">{row.title}</Link>
                          <p className="text-sm text-muted">
                            {timeOf(row.at)} · {row.label}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="font-semibold tabular-nums">{formatPrice(row.charged)}</p>
                          {row.match ? (
                            !isReversed(row) ? (
                              <Badge tone="success">Conferido</Badge>
                            ) : row.returned ? (
                              <Badge tone="neutral">Estornada e devolvida</Badge>
                            ) : (
                              <Badge tone="danger">Estornada</Badge>
                            )
                          ) : (
                            <Badge tone="warning">A conferir</Badge>
                          )}
                        </div>
                      </div>

                      {isReversed(row) && !row.returned && (
                        <p role="alert" className="flex gap-2 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm">
                          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-red-700 dark:text-red-300" aria-hidden />
                          <span>
                            <strong>{reversal(reversed.get(row.match!.mpPaymentId)!)}.</strong>{" "}
                            {row.refKind === "pedido" ? (
                              <>
                                Registre a devolução{" "}
                                <Link href={row.href} className="font-semibold underline underline-offset-2">na venda</Link> para o caixa e o
                                estoque ficarem certos.
                              </>
                            ) : (
                              <>
                                Lance o valor devolvido como saída no{" "}
                                <Link href="/admin/financeiro" className="font-semibold underline underline-offset-2">Financeiro</Link> para o caixa
                                ficar certo.
                              </>
                            )}
                          </span>
                        </p>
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
                          <button type="button" onClick={() => undo(row)} disabled={busy === row.key} className={`${btn.ghost} min-h-10! px-3! text-sm`}>
                            <Undo2 className="size-4" aria-hidden /> Desfazer
                          </button>
                        </div>
                      ) : loading && result?.day !== day ? (
                        <p className="text-sm text-muted">Buscando as vendas da maquininha…</p>
                      ) : options.length === 0 ? (
                        <p className="text-sm text-muted">
                          Nenhuma venda da maquininha com esse valor neste dia. A taxa continua a cadastrada ({formatPrice(row.fee)}).
                        </p>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={choice}
                            onChange={(e) => setPicked((prev) => ({ ...prev, [row.key]: e.target.value }))}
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
                          <button type="button" onClick={() => confirm(row, choice)} disabled={!choice || busy === row.key} className={`${btn.primary} min-h-11!`}>
                            {busy === row.key ? "Conferindo…" : "Confirmar"}
                          </button>
                          {choice && (() => {
                            const p = options.find((x) => x.id === choice);
                            if (!p) return null;
                            const real = Math.max(Math.round((row.charged - p.net) * 100) / 100, 0);
                            return (
                              <p className="w-full text-sm text-muted tabular-nums">
                                Taxa cadastrada {formatPrice(row.fee)} → taxa real <strong className="text-text">{formatPrice(real)}</strong>
                                {suggestions.get(row.key) === choice && !picked[row.key] ? " · sugerido pelo valor e horário" : ""}
                              </p>
                            );
                          })()}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          {orphans.length > 0 && (
            <Card title="Na maquininha, mas não no sistema">
              <p className="border-b border-line px-4 py-3 text-sm text-muted md:px-5">
                Vendas que a maquininha fez neste dia e que ainda não foram ligadas a nenhuma venda ou OS. Pode ser uma venda que faltou lançar.
              </p>
              <ul className="divide-y divide-line">
                {orphans.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm md:px-5">
                    <span>
                      <span className="font-medium">{timeOf(p.paidAt)} · {p.label}</span>
                      {accounts.length > 1 && <span className="block text-muted">Conta {p.account}</span>}
                    </span>
                    <span className="text-right tabular-nums">
                      <span className="block font-semibold">{formatPrice(p.amount)}</span>
                      <span className="block text-muted">caiu {formatPrice(p.net)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <p className="text-sm text-muted">
            Quer ver como vai ser a cobrança direto pela maquininha?{" "}
            <Link href="/admin/maquininha/previa" className="font-semibold text-text underline underline-offset-2">Abrir a prévia</Link>
          </p>
        </div>
      )}
    </>
  );
}
