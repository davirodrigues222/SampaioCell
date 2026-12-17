"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Ban, Check, MessageCircle, Package, PackageCheck, PackageX, Plus, Search, ShoppingBag, Store, Truck, Undo2 } from "lucide-react";
import { formatPrice } from "@/lib/format";
import { customerWhatsapp, formatDateTime, formatRelative } from "@/lib/admin/format";
import { orderChannel, orderNext, orderStatus, paymentMethod } from "@/lib/admin/labels";
import { adminActions, isAwaitingPayment, orderTotal, useAdminData } from "@/lib/admin/store";
import { runOrAlert, useAction } from "./use-action";
import { OrderReturnDialog } from "./order-return";
import type { Order, OrderChannel, OrderStatus } from "@/lib/admin/types";
import { OrderDelivery } from "./order-delivery";
import { CardCheck, orderRows } from "./card-check";
import { confirmDialog } from "./dialogs";
import { AdminLoading, Badge, Card, EmptyState, Field, FilterPills, PageTitle, btn, inputClass, textareaClass } from "./ui";

type Filter = "abertos" | "aguardando" | OrderStatus | "todos";
type Origin = "todas" | "site" | "balcao";

const originOf = (c: OrderChannel): Exclude<Origin, "todas"> => (c === "balcao" ? "balcao" : "site");

function ChannelIcon({ channel }: { channel: OrderChannel }) {
  const style =
    channel === "balcao"
      ? "bg-brand-orange/15 text-accent"
      : channel === "online"
        ? "bg-brand-blue/12 text-accent-2"
        : "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300";
  const Icon = channel === "balcao" ? Store : channel === "online" ? Truck : MessageCircle;
  return (
    <span className={`hidden size-10 shrink-0 items-center justify-center rounded-full sm:inline-flex ${style}`}>
      <Icon className="size-5" aria-hidden />
    </span>
  );
}

/* ---------- Lista ---------- */

export function OrdersList() {
  const data = useAdminData();
  const [filter, setFilter] = useState<Filter>("todos");
  const [origin, setOrigin] = useState<Origin>("todas");
  const [query, setQuery] = useState("");
  if (!data) return <AdminLoading />;

  const isOpen = (s: OrderStatus) => s !== "entregue" && s !== "cancelado" && s !== "devolvido";
  // quem foi pagar online e não pagou fica num filtro próprio, para não se misturar com os pedidos de verdade
  const matches = (o: Order, f: Filter) =>
    f === "aguardando"
      ? isAwaitingPayment(o)
      : !isAwaitingPayment(o) && (f === "todos" || (f === "abertos" ? isOpen(o.status) : o.status === f));
  const q = query.trim().toLowerCase();
  const byOrigin = data.orders.filter((o) => origin === "todas" || originOf(o.channel) === origin);
  const orders = byOrigin
    .filter((o) => matches(o, filter))
    .filter((o) => !q || o.customer.name.toLowerCase().includes(q) || String(o.number).includes(q))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const count = (f: Filter) => byOrigin.filter((o) => matches(o, f)).length;

  const allOptions: { value: Filter; label: string; count?: number }[] = [
    { value: "todos", label: "Todas", count: count("todos") },
    { value: "abertos", label: "Em aberto", count: count("abertos") },
    { value: "novo", label: "Novos", count: count("novo") },
    { value: "aguardando", label: "Aguardando pagamento", count: count("aguardando") },
    { value: "enviado", label: "Enviados", count: count("enviado") },
    { value: "entregue", label: "Entregues", count: count("entregue") },
    { value: "cancelado", label: "Cancelados", count: count("cancelado") },
    { value: "devolvido", label: "Devolvidos", count: count("devolvido") },
  ];
  // venda no balcão já nasce entregue: só faz sentido "todas" e "devolvidas"
  const options = origin === "balcao" ? allOptions.filter((o) => o.value === "todos" || o.value === "devolvido") : allOptions;
  const countOrigin = (o: Origin) => data.orders.filter((x) => !isAwaitingPayment(x) && (o === "todas" || originOf(x.channel) === o)).length;

  return (
    <>
      <PageTitle
        title="Vendas"
        description="Tudo o que foi vendido: pedidos do site e vendas no balcão da loja."
        actions={
          <Link href="/admin/vendas/nova" className={btn.primary}>
            <Plus className="size-4" aria-hidden /> Nova venda
          </Link>
        }
      />
      <div className="mb-4 space-y-3">
        <div role="group" aria-label="Origem da venda" className="grid grid-cols-3 gap-1 rounded-2xl border border-line bg-card p-1 sm:inline-grid sm:w-auto">
          {([
            ["todas", "Todas"],
            ["site", "Pedidos do site"],
            ["balcao", "Balcão"],
          ] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={origin === value}
              onClick={() => {
                setOrigin(value);
                if (value === "balcao" && filter !== "todos" && filter !== "devolvido") setFilter("todos");
              }}
              className={`pressable min-h-10 rounded-xl px-3 text-sm font-semibold whitespace-nowrap ${origin === value ? "bg-text text-surface" : "text-muted hover:bg-text/5"}`}
            >
              {label} <span className={`tabular-nums ${origin === value ? "opacity-70" : ""}`}>{countOrigin(value)}</span>
            </button>
          ))}
        </div>
        <SearchBox value={query} onChange={setQuery} placeholder="Buscar por cliente ou nº da venda" />
        <FilterPills label="Filtrar por situação" options={options} value={filter} onChange={setFilter} />
      </div>

      <Card>
        {orders.length ? (
          <ul className="divide-y divide-line">
            {orders.map((o) => (
              <li key={o.id}>
                <Link href={`/admin/vendas/${o.id}`} className="flex min-h-18 items-center gap-3 px-4 py-3 hover:bg-text/3 md:px-5">
                  <ChannelIcon channel={o.channel} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">
                      <span className="text-muted tabular-nums">#{o.number}</span> {o.customer.name}
                    </p>
                    <p className="truncate text-sm text-muted">
                      {orderChannel[o.channel]} · {o.shipping > 0 ? "Com entrega · " : ""}{o.mpPaymentId && o.paid ? "Pago online · " : ""}{formatRelative(o.createdAt)}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <span className="font-semibold tabular-nums">{formatPrice(orderTotal(o))}</span>
                    {isAwaitingPayment(o) ? (
                      <Badge tone="warning">Aguardando pagamento</Badge>
                    ) : (
                      <Badge tone={orderStatus[o.status].tone}>{orderStatus[o.status].label}</Badge>
                    )}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={ShoppingBag} title="Nenhuma venda aqui" text="Mude o filtro ou a busca." />
        )}
      </Card>
    </>
  );
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="relative block">
      <span className="sr-only">{placeholder}</span>
      <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted" aria-hidden />
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className={`${inputClass} pl-11`} />
    </label>
  );
}

/* ---------- Detalhe ---------- */

const nextLabel: Partial<Record<OrderStatus, string>> = {
  confirmado: "Confirmar pedido",
  separado: "Marcar como separado",
  enviado: "Marcar como enviado",
  entregue: "Marcar como entregue",
};

export function OrderDetail({ id }: { id: string }) {
  const data = useAdminData();
  const action = useAction();
  const [returning, setReturning] = useState(false);
  if (!data) return <AdminLoading />;

  const order = data.orders.find((o) => o.id === id);
  if (!order) {
    return (
      <>
        <PageTitle title="Venda não encontrada" back={{ href: "/admin/vendas", label: "Vendas" }} />
        <Card><EmptyState icon={ShoppingBag} title="Esta venda não existe" text="Confira o número ou volte para a lista de vendas." /></Card>
      </>
    );
  }

  const st = orderStatus[order.status];
  // pedido online separado → próximo passo é "enviado"; em Fortaleza, "entregue"
  const next: OrderStatus | undefined =
    order.status === "separado" && order.channel === "online" ? "enviado" : orderNext[order.status];
  const closed = order.status === "entregue" || order.status === "cancelado" || order.status === "devolvido";
  const subtotal = order.items.reduce((s, i) => s + i.price * i.quantity, 0);
  const counter = order.channel === "balcao";

  return (
    <>
      <PageTitle
        title={`${counter ? "Venda" : "Pedido"} #${order.number}`}
        back={{ href: "/admin/vendas", label: "Vendas" }}
        description={<>{counter ? "Feita" : "Feito"} em {formatDateTime(order.createdAt)} · {orderChannel[order.channel]}</>}
        actions={<Badge tone={st.tone}>{st.label}</Badge>}
      />

      {!closed && (
        <div className="mb-4 flex flex-col gap-2 rounded-2xl border border-line bg-card p-4 shadow-soft sm:flex-row sm:items-center">
          <p className="flex-1 text-sm text-muted">
            {isAwaitingPayment(order)
              ? "O cliente abriu o pagamento online e ainda não pagou. Quando pagar, o pedido é confirmado sozinho."
              : order.status === "novo"
              ? "Confira os itens e o pagamento com o cliente. Ao confirmar, o estoque é baixado."
              : "Atualize o status conforme o pedido anda."}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={btn.danger}
              disabled={action.pending}
              onClick={async () => {
                const ok = await confirmDialog({
                  title: `Cancelar o pedido #${order.number}?`,
                  message: [
                    order.stockTaken && "Os itens voltam para o estoque.",
                    order.shipping > 0 && "Se o entregador já foi chamado, cancele também a entrega, no quadro Entrega.",
                    order.mpPaymentId && order.paid && "Atenção: ele foi pago online. O dinheiro NÃO volta sozinho: devolva pelo aplicativo do Mercado Pago.",
                  ]
                    .filter(Boolean)
                    .join("\n"),
                  confirmLabel: "Cancelar o pedido",
                  cancelLabel: "Voltar",
                  danger: true,
                });
                if (ok) await action.run(() => adminActions.setOrderStatus(order.id, "cancelado"));
              }}
            >
              <Ban className="size-4" aria-hidden /> Cancelar
            </button>
            {next && (
              <button type="button" className={btn.primary} disabled={action.pending} onClick={() => action.run(() => adminActions.setOrderStatus(order.id, next))}>
                {next === "entregue" ? <Check className="size-4" aria-hidden /> : <ArrowRight className="size-4" aria-hidden />}
                {action.pending ? "Salvando…" : nextLabel[next]}
              </button>
            )}
          </div>
          {action.error && <p role="alert" className="text-sm font-medium text-red-700 sm:basis-full dark:text-red-300">{action.error}</p>}
        </div>
      )}

      {order.status === "entregue" && (
        <div className="mb-4 flex flex-col gap-2 rounded-2xl border border-line bg-card p-4 shadow-soft sm:flex-row sm:items-center">
          <p className="flex-1 text-sm text-muted">
            O cliente devolveu algum produto? Registre aqui: os itens em bom estado voltam ao estoque e o valor devolvido sai do caixa.
          </p>
          <button type="button" className={btn.secondary} onClick={() => setReturning(true)}>
            <Undo2 className="size-4" aria-hidden /> Registrar devolução
          </button>
        </div>
      )}
      {returning && <OrderReturnDialog order={order} onClose={() => setReturning(false)} />}

      <div className="grid gap-4 lg:grid-cols-[1fr_20rem] [&>*]:min-w-0">
        <div className="space-y-4">
          {order.returnInfo && <ReturnSummary info={order.returnInfo} />}

          <Card title="Itens">
            <ul className="divide-y divide-line">
              {order.items.map((i) => (
                <li key={i.id ?? i.productId} className="flex items-center gap-3 px-4 py-3 md:px-5">
                  <Package className="size-5 shrink-0 text-muted" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{i.name}</span>
                    <span className="text-sm text-muted tabular-nums">{i.quantity} × {formatPrice(i.price)}</span>
                  </span>
                  <span className="font-semibold tabular-nums">{formatPrice(i.price * i.quantity)}</span>
                </li>
              ))}
            </ul>
            <dl className="space-y-1 border-t border-line px-4 py-3 text-sm md:px-5">
              <Row label="Subtotal" value={formatPrice(subtotal)} />
              {!counter && <Row label="Frete" value={order.shipping ? formatPrice(order.shipping) : "—"} />}
              {order.discount > 0 && <Row label="Desconto" value={`− ${formatPrice(order.discount)}`} />}
              {order.surcharge > 0 && <Row label="Acréscimo (taxa repassada)" value={`+ ${formatPrice(order.surcharge)}`} />}
              <div className="flex justify-between pt-1 text-base font-bold">
                <dt>Total</dt>
                <dd className="tabular-nums">{formatPrice(orderTotal(order))}</dd>
              </div>
            </dl>
          </Card>

          <OrderExtras key={order.id} id={order.id} trackingCode={order.trackingCode} notes={order.notes} online={order.channel === "online"} />
        </div>

        <div className="space-y-4">
          <Card title="Cliente">
            <div className="space-y-1 px-4 py-3 text-sm md:px-5">
              <p className="font-semibold">{order.customer.name}</p>
              {order.customer.phone && <p className="text-muted">{order.customer.phone}</p>}
              {order.customer.city && <p className="text-muted">{order.customer.city}</p>}
              {order.customer.phone && (
              <a
                href={customerWhatsapp(order.customer.phone, `Olá, ${order.customer.name.split(" ")[0]}! Aqui é da Sampaio Cell, sobre ${counter ? "a sua compra" : "o seu pedido"} #${order.number}.`)}
                target="_blank"
                rel="noopener noreferrer"
                className={`${btn.secondary} mt-3 w-full`}
              >
                <MessageCircle className="size-4" aria-hidden /> Chamar no WhatsApp
              </a>
              )}
            </div>
          </Card>

          {order.shipping > 0 && <OrderDelivery order={order} />}

          <Card title="Pagamento">
            <div className="space-y-3 px-4 py-3 text-sm md:px-5">
              <p>{order.paymentLabel ?? paymentMethod[order.payment]}</p>
              {order.mpPaymentId && <p className="text-muted">Nº do pagamento: <span className="tabular-nums">{order.mpPaymentId}</span></p>}
              {order.fee > 0 && (
                <dl className="space-y-1 rounded-xl bg-text/5 px-3 py-2">
                  <div className="flex justify-between text-muted">
                    <dt>
                      {order.mpPaymentId ? "Taxa do Mercado Pago" : "Taxa da maquininha"}
                      {data.cardMatches.some((m) => m.refKind === "pedido" && m.refId === order.id) && " (conferida)"}
                    </dt>
                    <dd className="tabular-nums">− {formatPrice(order.fee)}</dd>
                  </div>
                  <div className="flex justify-between font-semibold">
                    <dt>Você recebeu (líquido)</dt>
                    <dd className="tabular-nums">{formatPrice(orderTotal(order) - order.fee)}</dd>
                  </div>
                </dl>
              )}
              <label className="flex min-h-11 items-center gap-3">
                <input
                  type="checkbox"
                  checked={order.paid}
                  disabled={order.status === "cancelado" || order.status === "devolvido"}
                  onChange={(e) => {
                    const paid = e.target.checked;
                    void runOrAlert(() => adminActions.updateOrder(order.id, { paid }));
                  }}
                  className="size-5 accent-brand-orange"
                />
                <span className="font-semibold">Pagamento recebido</span>
              </label>
              <CardCheck rows={orderRows(data, order)} data={data} />
            </div>
          </Card>

          <Card title="Histórico">
            <ol className="space-y-3 px-4 py-4 text-sm md:px-5">
              {[...order.history].reverse().map((h, i) => (
                <li key={i} className="flex gap-3">
                  <span aria-hidden className={`mt-1.5 size-2 shrink-0 rounded-full ${i === 0 ? "bg-brand-orange" : "bg-line"}`} />
                  <span>
                    <span className="font-semibold">{orderStatus[h.status].label}</span>
                    <span className="block text-muted">{formatDateTime(h.at)} · {h.by}</span>
                    {h.note && <span className="mt-0.5 block">{h.note}</span>}
                  </span>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>
    </>
  );
}

function ReturnSummary({ info }: { info: NonNullable<Order["returnInfo"]> }) {
  return (
    <Card title={info.partial ? "Devolução parcial" : "Devolução"}>
      <div className="space-y-1 border-b border-line px-4 py-3 text-sm md:px-5">
        <p><span className="font-semibold">Motivo:</span> {info.reason}</p>
        <p className="text-muted">{formatDateTime(info.at)} · {info.by}</p>
      </div>
      <ul className="divide-y divide-line">
        {info.items.map((i, k) => (
          <li key={k} className="flex items-center gap-3 px-4 py-3 md:px-5">
            {i.restock ? (
              <PackageCheck className="size-5 shrink-0 text-emerald-700 dark:text-emerald-300" aria-hidden />
            ) : (
              <PackageX className="size-5 shrink-0 text-red-700 dark:text-red-300" aria-hidden />
            )}
            <span className="min-w-0 flex-1">
              <span className="block truncate">{i.quantity} × {i.name}</span>
              <span className="text-sm text-muted">{i.restock ? "Voltou para o estoque" : "Com defeito: não voltou para o estoque"}</span>
            </span>
          </li>
        ))}
      </ul>
      <dl className="border-t border-line px-4 py-3 text-sm md:px-5">
        <div className="flex justify-between text-base font-bold">
          <dt>Devolvido ao cliente</dt>
          <dd className="tabular-nums">{info.refund ? formatPrice(info.refund) : "Nada (troca)"}</dd>
        </div>
      </dl>
    </Card>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between text-muted">
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

function OrderExtras({ id, trackingCode, notes, online }: { id: string; trackingCode?: string; notes?: string; online: boolean }) {
  const [code, setCode] = useState(trackingCode ?? "");
  const [text, setText] = useState(notes ?? "");
  const [saved, setSaved] = useState(false);
  const action = useAction();
  const dirty = code !== (trackingCode ?? "") || text !== (notes ?? "");

  return (
    <Card title="Anotações">
      <form
        className="space-y-4 px-4 py-4 md:px-5"
        onSubmit={async (e) => {
          e.preventDefault();
          const ok = await action.run(() =>
            adminActions.updateOrder(id, { trackingCode: code.trim().toUpperCase() || undefined, notes: text.trim() || undefined }),
          );
          setSaved(ok);
        }}
      >
        {online && (
          <Field label="Código de rastreio" hint="Aparece para o cliente quando o rastreio estiver ligado (fase do frete).">
            <input value={code} onChange={(e) => { setCode(e.target.value); setSaved(false); }} className={`${inputClass} uppercase`} autoComplete="off" />
          </Field>
        )}
        <Field label="Observações internas">
          <textarea value={text} onChange={(e) => { setText(e.target.value); setSaved(false); }} className={textareaClass} />
        </Field>
        <div className="flex items-center gap-3">
          <button type="submit" disabled={!dirty || action.pending} className={btn.secondary}>
            {action.pending ? "Salvando…" : "Salvar"}
          </button>
          <span role="status" className={`text-sm ${action.error ? "text-red-700 dark:text-red-300" : "text-muted"}`}>
            {action.error || (saved && !dirty ? "Salvo!" : "")}
          </span>
        </div>
      </form>
    </Card>
  );
}
