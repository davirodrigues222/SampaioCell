"use client";

import Link from "next/link";
import { AlertTriangle, Boxes, ChevronRight, NotebookPen, PackagePlus, ShoppingBag, TrendingUp, Wallet } from "lucide-react";
import { formatPrice } from "@/lib/format";
import { dayKey, formatRelative, monthKey } from "@/lib/admin/format";
import { orderStatus } from "@/lib/admin/labels";
import { fetchFinanceMonth, useRemote } from "@/lib/admin/queries";
import { isAwaitingPayment, orderTotal, useAdminData } from "@/lib/admin/store";
import { useAdminUser } from "@/lib/admin/session";
import { AdminLoading, Badge, Card, EmptyState, LoadFailed, StatTile, btn } from "./ui";

/** Início da loja. O da assistência fica em service-dashboard.tsx. */
export function Dashboard() {
  const data = useAdminData();
  const user = useAdminUser();
  const month = monthKey(new Date());
  const { value: finance, error } = useRemote(`caixa-loja-${month}`, () => fetchFinanceMonth("loja", month));
  if (!data || !user) return <AdminLoading />;

  const today = dayKey(new Date());
  const todayIncome = (finance ?? []).filter((f) => f.type === "entrada" && dayKey(f.date) === today).reduce((s, f) => s + f.amount, 0);
  const balance = (finance ?? []).reduce((s, f) => s + (f.type === "entrada" ? f.amount : -f.amount), 0);
  const money = (v: number) => (finance ? formatPrice(v) : "…");
  const newOrders = data.orders.filter((o) => o.status === "novo" && !isAwaitingPayment(o));
  const lowStock = data.products.filter((p) => p.active && p.stock <= p.minStock).sort((a, b) => a.stock - b.stock);

  const dateLabel = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Fortaleza", weekday: "long", day: "numeric", month: "long" }).format(new Date());

  return (
    <>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3 md:mb-7">
        <div>
          <p className="text-sm text-muted first-letter:uppercase">{dateLabel}</p>
          <h1 className="font-display text-2xl font-extrabold tracking-tight md:text-3xl">Olá, {user.name}!</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/admin/vendas/nova" className={btn.primary}>
            <ShoppingBag className="size-4" aria-hidden /> Nova venda
          </Link>
          <Link href="/admin/caderninho" className={btn.secondary}>
            <NotebookPen className="size-4" aria-hidden /> Caderninho
          </Link>
          <Link href="/admin/financeiro?novo=1" className={`${btn.secondary} max-sm:hidden`}>
            <Wallet className="size-4" aria-hidden /> Lançar no caixa
          </Link>
          <Link href="/admin/produtos/novo" className={`${btn.secondary} max-sm:hidden`}>
            <PackagePlus className="size-4" aria-hidden /> Novo produto
          </Link>
        </div>
      </div>

      {error && <LoadFailed message={error} className="mb-4" />}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Entradas hoje" value={money(todayIncome)} icon={TrendingUp} href={`/admin/financeiro?dia=${today}&tipo=entrada`} />
        <StatTile label="Saldo do mês" value={money(balance)} icon={Wallet} href="/admin/financeiro" />
        <StatTile label="Pedidos novos" value={String(newOrders.length)} hint="esperando confirmação" icon={ShoppingBag} href="/admin/vendas" />
        <StatTile label="Estoque baixo" value={String(lowStock.length)} hint={lowStock.length === 1 ? "produto para repor" : "produtos para repor"} icon={Boxes} href="/admin/estoque?filtro=baixo" />
      </div>

      <div className="mt-6 grid gap-4">
        <Card title="Pedidos novos" action={<SeeAll href="/admin/vendas" />}>
          {newOrders.length ? (
            <ul className="divide-y divide-line">
              {newOrders.map((o) => (
                <li key={o.id}>
                  <Link href={`/admin/vendas/${o.id}`} className="flex min-h-16 items-center gap-3 px-4 py-3 hover:bg-text/3 md:px-5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">
                        <span className="text-muted tabular-nums">#{o.number}</span> {o.customer.name}
                      </p>
                      <p className="truncate text-sm text-muted">
                        {o.items.length} {o.items.length === 1 ? "item" : "itens"} · {o.channel === "online" ? "envio" : "Fortaleza"} · {formatRelative(o.createdAt)}
                      </p>
                    </div>
                    <span className="font-semibold tabular-nums">{formatPrice(orderTotal(o))}</span>
                    <Badge tone={orderStatus[o.status].tone}>{orderStatus[o.status].label}</Badge>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={ShoppingBag} title="Nenhum pedido novo" />
          )}
        </Card>

        <Card title="Estoque baixo" action={<SeeAll href="/admin/estoque?filtro=baixo" />}>
          {lowStock.length ? (
            <ul className="grid divide-y divide-line md:grid-cols-2 md:divide-y-0">
              {lowStock.slice(0, 8).map((p) => (
                <li key={p.id} className="md:border-b md:border-line md:odd:border-r">
                  <Link href={`/admin/estoque?produto=${p.id}`} className="flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-text/3 md:px-5">
                    <AlertTriangle className={`size-4 shrink-0 ${p.stock === 0 ? "text-red-600 dark:text-red-400" : "text-amber-600 dark:text-amber-400"}`} aria-hidden />
                    <span className="min-w-0 flex-1 truncate">{p.name}</span>
                    <span className="text-sm font-semibold tabular-nums">{p.stock === 0 ? "Esgotado" : `${p.stock} un.`}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={PackagePlus} title="Estoque em dia" />
          )}
        </Card>
      </div>
    </>
  );
}

function SeeAll({ href }: { href: string }) {
  return (
    <Link href={href} className="pressable -mr-2 inline-flex min-h-11 shrink-0 items-center gap-0.5 rounded-full px-2 text-sm font-semibold whitespace-nowrap text-accent-2 hover:underline">
      Ver tudo <ChevronRight className="size-4" aria-hidden />
    </Link>
  );
}
