"use client";

import { useState } from "react";
import Link from "next/link";
import { CalendarClock, ChevronRight, CircleCheck, Cpu, FileText, Hourglass, PackageSearch, Pencil, Plus, ReceiptText, RotateCcw, Target, TrendingUp, Undo2, Wallet, Wrench, type LucideIcon } from "lucide-react";
import { formatPrice } from "@/lib/format";
import { dayKey, formatMonth, moneyInput, parseMoney } from "@/lib/admin/format";
import { fetchServiceDashboard, useRemote, type ServiceDashboardData } from "@/lib/admin/queries";
import { useAdminUser } from "@/lib/admin/session";
import { adminActions } from "@/lib/admin/store";
import { ServiceOrderRow } from "./service-order-list";
import { useAction } from "./use-action";
import { AdminLoading, Card, EmptyState, Field, LoadFailed, StatTile, btn, inputClass } from "./ui";

/** Início da assistência: o que está na bancada e quanto o mês rendeu. */
export function ServiceDashboard() {
  const user = useAdminUser();
  const { value: d, error } = useRemote("painel-assistencia", fetchServiceDashboard);
  if (!user) return <AdminLoading />;

  const today = dayKey(new Date());
  const dateLabel = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Fortaleza", weekday: "long", day: "numeric", month: "long" }).format(new Date());

  return (
    <>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3 md:mb-7">
        <div>
          <p className="text-sm text-muted first-letter:uppercase">{dateLabel}</p>
          <h1 className="font-display text-2xl font-extrabold tracking-tight md:text-3xl">Olá, {user.name}!</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/admin/os/nova" className={btn.primary}>
            <Plus className="size-4" aria-hidden /> Nova OS
          </Link>
          <Link href="/admin/os/financeiro?novo=1" className={`${btn.secondary} max-sm:hidden`}>
            <Wallet className="size-4" aria-hidden /> Lançar no caixa
          </Link>
        </div>
      </div>

      {error && <LoadFailed message={error} className="mb-4" />}
      {!d ? (
        !error && <AdminLoading />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatTile label="OS em aberto" value={String(d.open)} icon={Wrench} href="/admin/os?status=abertas" />
            <StatTile label="Atrasadas" value={String(d.late)} hint="previsão vencida, ainda em andamento" icon={CalendarClock} href="/admin/os?status=atrasadas" alert={d.late > 0} />
            <StatTile label="Aguardando aprovação" value={String(d.awaitingApproval)} icon={Hourglass} href="/admin/os?status=aguardando-aprovacao" />
            <StatTile label="Aguardando peça" value={String(d.awaitingPart)} icon={PackageSearch} href="/admin/os?status=aguardando-peca" />
            <StatTile label="Prontas para retirar" value={String(d.ready)} icon={CircleCheck} href="/admin/os?status=pronto" />
            <StatTile label="Recebido hoje" value={formatPrice(d.receivedToday)} hint="entradas no caixa" icon={Wallet} href={`/admin/os/financeiro?dia=${today}&tipo=entrada`} />
            <StatTile
              label="Faturamento do mês"
              value={formatPrice(d.revenue)}
              hint={`${d.delivered} ${d.delivered === 1 ? "OS entregue" : "OS entregues"}`}
              icon={TrendingUp}
              href={`/admin/os?status=todas&data=entrega&periodo=${d.month}`}
            />
            <StatTile
              label="Lucro do mês"
              value={formatPrice(d.profit)}
              hint={d.warrantyCost > 0 ? `das OS, menos ${formatPrice(d.warrantyCost)} de garantias` : "das OS, antes das despesas"}
              icon={Target}
              href={`/admin/os?status=todas&data=entrega&periodo=${d.month}`}
            />
          </div>

          <Notice count={d.authorizedQuotes} one="orçamento autorizado: abra a OS" many="orçamentos autorizados: abra as OS" icon={FileText} href="/admin/assistencia/orcamentos?filtro=autorizado" />
          <Notice count={d.lateBills} one="conta vencida" many="contas vencidas" icon={ReceiptText} href="/admin/assistencia/contas?filtro=vencidas" />
          <Notice count={d.dueBills} one="conta vence nos próximos 3 dias" many="contas vencem nos próximos 3 dias" icon={ReceiptText} href="/admin/assistencia/contas" />
          <Notice count={d.openReturns} one="retorno em garantia em andamento" many="retornos em garantia em andamento" icon={RotateCcw} href="/admin/assistencia/garantias?filtro=retorno" />
          <Notice count={d.lowParts} one="peça para repor" many="peças para repor" icon={Cpu} href="/admin/assistencia/pecas?filtro=repor" />
          <Notice count={d.pendingRefunds} one="reembolso de fornecedor a receber" many="reembolsos de fornecedor a receber" icon={Undo2} href="/admin/assistencia/pecas/devolucoes" />

          <GoalCard d={d} />

          <Card
            title="Pedem atenção"
            className="mt-4"
            action={
              <Link
                href="/admin/os?status=abertas"
                className="pressable -mr-2 inline-flex min-h-11 shrink-0 items-center gap-0.5 rounded-full px-2 text-sm font-semibold whitespace-nowrap text-accent-2 hover:underline"
              >
                Ver tudo <ChevronRight className="size-4" aria-hidden />
              </Link>
            }
          >
            {d.attention.length ? (
              <ul className="divide-y divide-line">
                {d.attention.map((s) => (
                  <ServiceOrderRow key={s.id} so={s} />
                ))}
              </ul>
            ) : (
              <EmptyState icon={Wrench} title="Nada pendente" text="Nenhuma OS esperando ação agora." />
            )}
          </Card>
        </>
      )}
    </>
  );
}

/** Aviso com link; some quando não há nada. */
function Notice({ count, one, many, icon: Icon, href }: { count: number; one: string; many: string; icon: LucideIcon; href: string }) {
  if (!count) return null;
  return (
    <Link href={href} className="pressable mt-4 flex min-h-14 items-center gap-3 rounded-2xl border border-line bg-card px-4 py-3 font-semibold shadow-soft hover:border-text/25 md:px-5">
      <Icon className="size-5 text-accent" aria-hidden />
      <span className="flex-1">{count} {count === 1 ? one : many}</span>
      <ChevronRight className="size-4 text-muted" aria-hidden />
    </Link>
  );
}

/** Meta de lucro do mês: barra de progresso e edição no próprio cartão. */
function GoalCard({ d }: { d: ServiceDashboardData }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const action = useAction();
  const goal = d.goal ?? 0;
  const percent = goal > 0 ? Math.max(Math.floor((d.profit / goal) * 100), 0) : 0;
  const left = Math.round((goal - d.profit) * 100) / 100;

  const open = () => {
    setText(moneyInput(d.goal ?? undefined));
    action.setError("");
    setEditing(true);
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = parseMoney(text);
    if (value !== undefined && !(value > 0 && value < 100_000_000)) {
      return action.setError("Informe um valor maior que zero, ou deixe vazio para ficar sem meta.");
    }
    if (await action.run(() => adminActions.saveServiceGoal(d.month, value ?? null))) setEditing(false);
  };

  return (
    <Card
      title={`Meta de lucro: ${formatMonth(d.month)}`}
      className="mt-4"
      action={
        !editing && (
          <button type="button" onClick={open} className={`${btn.secondary} min-h-10! shrink-0 px-3.5! text-sm`}>
            <Pencil className="size-4" aria-hidden /> {goal ? "Mudar" : "Definir meta"}
          </button>
        )
      }
    >
      <div className="p-4 md:p-5">
        {editing ? (
          <form onSubmit={submit} noValidate className="space-y-3">
            <Field label="Meta de lucro (R$)" hint="Vale também para os próximos meses, até você mudar. Vazio = sem meta." className="sm:max-w-sm">
              <input
                value={text}
                onChange={(e) => setText(e.target.value)}
                autoFocus
                inputMode="decimal"
                placeholder="0,00"
                autoComplete="off"
                className={`${inputClass} tabular-nums`}
              />
            </Field>
            {action.error && <p role="alert" className="text-sm font-medium text-red-700 dark:text-red-300">{action.error}</p>}
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={action.pending} className={btn.primary}>{action.pending ? "Salvando…" : "Salvar"}</button>
              <button type="button" onClick={() => setEditing(false)} className={btn.ghost}>Cancelar</button>
            </div>
          </form>
        ) : goal > 0 ? (
          <>
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <p className="font-semibold tabular-nums">
                {formatPrice(d.profit)} <span className="font-normal text-muted">de {formatPrice(goal)}</span>
              </p>
              <p className="text-sm font-semibold tabular-nums">{percent}%</p>
            </div>
            <div
              role="progressbar"
              aria-label="Lucro do mês em relação à meta"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.min(percent, 100)}
              className="mt-2 h-3 overflow-hidden rounded-full bg-text/10"
            >
              <div className={`h-full rounded-full ${percent >= 100 ? "bg-emerald-500" : "bg-brand-orange"}`} style={{ width: `${Math.min(percent, 100)}%` }} />
            </div>
            <p className="mt-2 text-sm text-muted">{left > 0 ? `Faltam ${formatPrice(left)} para a meta.` : "Meta batida!"}</p>
          </>
        ) : (
          <p className="text-sm text-muted">Defina quanto quer lucrar no mês para acompanhar aqui.</p>
        )}
      </div>
    </Card>
  );
}
