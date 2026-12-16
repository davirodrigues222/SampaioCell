"use client";

/**
 * Conferência da maquininha (fase 1), o dia inteiro.
 * Mostra as vendas no cartão de um dia (balcão e OS entregues) ao lado das vendas que a
 * maquininha do Mercado Pago realmente fez. A mesma conferência aparece direto na venda
 * e na OS (CardCheck); aqui é para conferir o que ficou para trás. Nada aqui trava uma
 * venda: quem não confere fica com a taxa cadastrada.
 */
import Link from "next/link";
import { useState } from "react";
import { AlertTriangle, ChevronLeft, ChevronRight, CreditCard, RefreshCw } from "lucide-react";
import { formatPrice } from "@/lib/format";
import { useLastArea } from "@/lib/admin/area";
import { useAdminData } from "@/lib/admin/store";
import { MatchBadge, MatchControl, dayOf, matchState, salesOfDay, timeOf, useMachinePayments } from "./card-check";
import { AdminLoading, Badge, Card, EmptyState, PageTitle, btn, iconBtn, inputClass } from "./ui";

const shiftDay = (day: string, n: number) => dayOf(new Date(new Date(`${day}T12:00:00-03:00`).getTime() + n * 86_400_000).toISOString());
const longDay = (day: string) =>
  new Date(`${day}T12:00:00-03:00`).toLocaleDateString("pt-BR", { timeZone: "America/Fortaleza", weekday: "long", day: "numeric", month: "long" });

export function CardReconciliation() {
  const data = useAdminData();
  const settings = useLastArea() === "assistencia" ? "/admin/assistencia/configuracoes" : "/admin/configuracoes";
  const [day, setDay] = useState(() => dayOf(new Date().toISOString()));
  const accounts = [...new Set((data?.paymentMethods ?? []).map((m) => m.mpAccount).filter(Boolean) as string[])];
  const machine = useMachinePayments(day, accounts);

  if (!data) return <AdminLoading />;

  const rows = salesOfDay(data, day);
  const state = matchState(rows, machine.payments, data.cardMatches);
  const suggested = new Set(state.suggestions.values());
  const orphans = state.free.filter((p) => !suggested.has(p.id));
  const busy = machine.loading || machine.refreshing;

  return (
    <>
      <PageTitle
        title="Conferência da maquininha"
        back={{ href: settings, label: "Configurações" }}
        description="Compara as vendas no cartão com o que a maquininha do Mercado Pago realmente recebeu, e troca a taxa cadastrada pela taxa real. A conferência também aparece direto em cada venda e OS."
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
              <button type="button" onClick={machine.refresh} disabled={busy} className={`${btn.secondary} ml-auto min-h-10! px-3.5! text-sm`}>
                <RefreshCw className={`size-4 ${busy ? "animate-spin" : ""}`} aria-hidden /> {busy ? "Buscando…" : "Atualizar"}
              </button>
            </div>
            {machine.errors.map((e) => (
              <p key={e} role="alert" className="flex gap-2 border-t border-line px-4 py-3 text-sm font-medium text-red-700 md:px-5 dark:text-red-300">
                <AlertTriangle className="size-4 shrink-0" aria-hidden /> {e}
              </p>
            ))}
          </Card>

          <Card
            title="Vendas no cartão"
            action={
              rows.length > 0 &&
              (state.alerts ? (
                <Badge tone="danger">{state.alerts === 1 ? "1 estorno" : `${state.alerts} estornos`}</Badge>
              ) : (
                <Badge tone={state.pending ? "warning" : "success"}>{state.pending ? `${state.pending} a conferir` : "Tudo conferido"}</Badge>
              ))
            }
          >
            {rows.length === 0 ? (
              <EmptyState icon={CreditCard} title="Nenhuma venda no cartão lançada no sistema neste dia" text="Vendas no balcão e OS entregues pagas na maquininha aparecem aqui." />
            ) : (
              <ul className="divide-y divide-line">
                {rows.map((row) => (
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
                        <MatchBadge row={row} reversed={state.isReversed(row)} />
                      </div>
                    </div>
                    <MatchControl row={row} state={state} loading={machine.loading} />
                  </li>
                ))}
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
