"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Ban, Check, MessageCircle, Package, PackageCheck, PackageX, Search, ShoppingBag, Truck, Undo2 } from "lucide-react";
import { formatPrice } from "@/lib/format";
import { customerWhatsapp, formatDateTime, formatRelative } from "@/lib/admin/format";
import { orderChannel, orderNext, orderStatus, paymentMethod } from "@/lib/admin/labels";
import { adminActions, orderTotal, useAdminData } from "@/lib/admin/store";
import { runOrAlert, useAction } from "./use-action";
import { OrderReturnDialog } from "./order-return";
import type { Order, OrderStatus } from "@/lib/admin/types";
import { AdminLoading, Badge, Card, EmptyState, Field, FilterPills, PageTitle, btn, inputClass, textareaClass } from "./ui";

type Filter = "abertos" | OrderStatus | "todos";

/* ---------- Lista ---------- */

export function OrdersList() {
  const data = useAdminData();
  const [filter, setFilter] = useState<Filter>("abertos");
  const [query, setQuery] = useState("");
  if (!data) return <AdminLoading />;

  const isOpen = (s: OrderStatus) => s !== "entregue" && s !== "cancelado" && s !== "devolvido";
  const q = query.trim().toLowerCase();
  const orders = data.orders
    .filter((o) => (filter === "todos" ? true : filter === "abertos" ? isOpen(o.status) : o.status === filter))
    .filter((o) => !q || o.customer.name.toLowerCase().includes(q) || String(o.number).includes(q))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const count = (f: Filter) =>
    data.orders.filter((o) => (f === "todos" ? true : f === "abertos" ? isOpen(o.status) : o.status === f)).length;

  const options: { value: Filter; label: string; count?: number }[] = [
    { value: "abertos", label: "Em aberto", count: count("abertos") },
    { value: "novo", label: "Novos", count: count("novo") },
    { value: "enviado", label: "Enviados", count: count("enviado") },
    { value: "entregue", label: "Entregues", count: count("entregue") },
    { value: "cancelado", label: "Cancelados", count: count("cancelado") },
    { value: "devolvido", label: "Devolvidos", count: count("devolvido") },
    { value: "todos", label: "Todos", count: count("todos") },
  ];

  return (
    <>
      <PageTitle title="Pedidos" description="Pedidos feitos pelo site: WhatsApp (Fortaleza) e online (com envio)." />
      <div className="mb-4 space-y-3">
        <SearchBox value={query} onChange={setQuery} placeholder="Buscar por cliente ou nº do pedido" />
        <FilterPills label="Filtrar pedidos" options={options} value={filter} onChange={setFilter} />
      </div>

      <Card>
        {orders.length ? (
          <ul className="divide-y divide-line">
            {orders.map((o) => (
              <li key={o.id}>
                <Link href={`/admin/pedidos/${o.id}`} className="flex min-h-18 items-center gap-3 px-4 py-3 hover:bg-text/3 md:px-5">
                  <span className={`hidden size-10 shrink-0 items-center justify-center rounded-full sm:inline-flex ${o.channel === "online" ? "bg-brand-blue/12 text-accent-2" : "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"}`}>
                    {o.channel === "online" ? <Truck className="size-5" aria-hidden /> : <MessageCircle className="size-5" aria-hidden />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">
                      <span className="text-muted tabular-nums">#{o.number}</span> {o.customer.name}
                    </p>
                    <p className="truncate text-sm text-muted">
                      {orderChannel[o.channel]} · {formatRelative(o.createdAt)}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <span className="font-semibold tabular-nums">{formatPrice(orderTotal(o))}</span>
                    <Badge tone={orderStatus[o.status].tone}>{orderStatus[o.status].label}</Badge>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={ShoppingBag} title="Nenhum pedido aqui" text="Mude o filtro ou a busca." />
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
        <PageTitle title="Pedido não encontrado" back={{ href: "/admin/pedidos", label: "Pedidos" }} />
        <Card><EmptyState icon={ShoppingBag} title="Este pedido não existe" text="Confira o número ou volte para a lista de pedidos." /></Card>
      </>
    );
  }

  const st = orderStatus[order.status];
  // pedido online separado → próximo passo é "enviado"; em Fortaleza, "entregue"
  const next: OrderStatus | undefined =
    order.status === "separado" && order.channel === "online" ? "enviado" : orderNext[order.status];
  const closed = order.status === "entregue" || order.status === "cancelado" || order.status === "devolvido";
  const subtotal = order.items.reduce((s, i) => s + i.price * i.quantity, 0);

  return (
    <>
      <PageTitle
        title={`Pedido #${order.number}`}
        back={{ href: "/admin/pedidos", label: "Pedidos" }}
        description={<>Feito em {formatDateTime(order.createdAt)} · {orderChannel[order.channel]}</>}
        actions={<Badge tone={st.tone}>{st.label}</Badge>}
      />

      {!closed && (
        <div className="mb-4 flex flex-col gap-2 rounded-2xl border border-line bg-card p-4 shadow-soft sm:flex-row sm:items-center">
          <p className="flex-1 text-sm text-muted">
            {order.status === "novo"
              ? "Confira os itens e o pagamento com o cliente. Ao confirmar, o estoque é baixado."
              : "Atualize o status conforme o pedido anda."}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={btn.danger}
              disabled={action.pending}
              onClick={() =>
                confirm(`Cancelar o pedido #${order.number}?${order.stockTaken ? " Os itens voltam para o estoque." : ""}`) &&
                action.run(() => adminActions.setOrderStatus(order.id, "cancelado"))
              }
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
                <li key={i.productId} className="flex items-center gap-3 px-4 py-3 md:px-5">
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
              <Row label="Frete" value={order.shipping ? formatPrice(order.shipping) : "—"} />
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
              <p className="text-muted">{order.customer.phone}</p>
              <p className="text-muted">{order.customer.city}</p>
              <a
                href={customerWhatsapp(order.customer.phone, `Olá, ${order.customer.name.split(" ")[0]}! Aqui é da Sampaio Cell, sobre o seu pedido #${order.number}.`)}
                target="_blank"
                rel="noopener noreferrer"
                className={`${btn.secondary} mt-3 w-full`}
              >
                <MessageCircle className="size-4" aria-hidden /> Chamar no WhatsApp
              </a>
            </div>
          </Card>

          <Card title="Pagamento">
            <div className="space-y-3 px-4 py-3 text-sm md:px-5">
              <p>{paymentMethod[order.payment]}</p>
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
