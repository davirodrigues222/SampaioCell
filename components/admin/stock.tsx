"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Boxes, History, Minus, Plus, X } from "lucide-react";
import { formatDateTime } from "@/lib/admin/format";
import { stockReason } from "@/lib/admin/labels";
import { adminActions, useAdminData } from "@/lib/admin/store";
import { useAction } from "./use-action";
import type { AdminProduct, StockReason } from "@/lib/admin/types";
import { SearchBox } from "./orders";
import { StockBadge } from "./products";
import { AdminLoading, Card, EmptyState, Field, FilterPills, PageTitle, btn, iconBtn, inputClass } from "./ui";

type Filter = "todos" | "baixo" | "esgotado";

/** Controle de estoque: substitui o caderno. Toda mudança fica registrada com quem fez e por quê. */
export function StockPage() {
  const params = useSearchParams();
  const data = useAdminData();
  const [filter, setFilter] = useState<Filter>(params.get("filtro") === "baixo" ? "baixo" : "todos");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(params.get("produto"));
  if (!data) return <AdminLoading />;

  const match = (p: AdminProduct, f: Filter) => (f === "baixo" ? p.stock <= p.minStock : f === "esgotado" ? p.stock === 0 : true);
  const q = query.trim().toLowerCase();
  const list = data.products
    .filter((p) => match(p, filter))
    .filter((p) => !q || p.name.toLowerCase().includes(q))
    .sort((a, b) => a.stock - b.stock || a.name.localeCompare(b.name, "pt-BR"));
  const current = selected ? data.products.find((p) => p.id === selected) : undefined;
  const units = data.products.reduce((s, p) => s + p.stock, 0);
  const value = data.products.reduce((s, p) => s + p.stock * (p.cost ?? 0), 0);

  return (
    <>
      <PageTitle
        title="Estoque"
        description={`${units} unidades no total · ${value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} em mercadoria (preço de custo)`}
      />
      <div className="mb-4 space-y-3">
        <SearchBox value={query} onChange={setQuery} placeholder="Buscar produto" />
        <FilterPills
          label="Filtrar estoque"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "todos", label: "Todos", count: data.products.length },
            { value: "baixo", label: "Estoque baixo", count: data.products.filter((p) => match(p, "baixo")).length },
            { value: "esgotado", label: "Esgotados", count: data.products.filter((p) => match(p, "esgotado")).length },
          ]}
        />
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[1fr_22rem]">
        <Card>
          {list.length ? (
            <ul className="divide-y divide-line">
              {list.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(p.id)}
                    aria-pressed={selected === p.id}
                    className={`flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left hover:bg-text/3 md:px-5 ${selected === p.id ? "bg-brand-orange/8" : ""}`}
                  >
                    <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
                    <StockBadge product={p} />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={Boxes} title="Nada por aqui" />
          )}
        </Card>

        {/* Painel de movimentação: ao lado no desktop, folha por cima no celular */}
        {current && (
          <>
            <div className="fixed inset-0 z-40 bg-black/50 lg:hidden" onClick={() => setSelected(null)} aria-hidden />
            <div className="fixed inset-x-0 bottom-0 z-50 max-h-[85dvh] overflow-y-auto rounded-t-3xl bg-card pb-[env(safe-area-inset-bottom)] shadow-2xl lg:sticky lg:top-6 lg:z-auto lg:max-h-none lg:rounded-2xl lg:border lg:border-line lg:pb-0 lg:shadow-soft">
              <StockMover key={current.id} product={current} onClose={() => setSelected(null)} />
              <MoveHistory productId={current.id} />
            </div>
          </>
        )}
      </div>
    </>
  );
}

function StockMover({ product, onClose }: { product: AdminProduct; onClose: () => void }) {
  const action = useAction();
  const [direction, setDirection] = useState<"entrada" | "saida">("entrada");
  const [qty, setQty] = useState(1);
  const [reason, setReason] = useState<StockReason>("compra");
  const [note, setNote] = useState("");
  const [done, setDone] = useState("");

  const reasons: StockReason[] = direction === "entrada" ? ["compra", "devolucao", "ajuste"] : ["venda", "ajuste"];

  return (
    <div className="p-4 md:p-5">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted">Movimentar estoque</p>
          <h2 className="font-semibold">{product.name}</h2>
          <p className="mt-1 text-3xl font-semibold">{product.stock} <span className="text-base font-normal text-muted">em estoque</span></p>
        </div>
        <button type="button" onClick={onClose} className="pressable -mr-2 inline-flex size-11 items-center justify-center rounded-full hover:bg-text/10" aria-label="Fechar">
          <X className="size-5" aria-hidden />
        </button>
      </div>

      <form
        className="mt-4 space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (qty < 1) return;
          const delta = direction === "entrada" ? qty : -Math.min(qty, product.stock);
          if (!delta) return;
          setDone("");
          const ok = await action.run(() => adminActions.moveStock(product.id, delta, reason, note.trim() || undefined));
          if (!ok) return;
          setDone(`${direction === "entrada" ? "Entrada" : "Saída"} de ${Math.abs(delta)} registrada.`);
          setQty(1);
          setNote("");
        }}
      >
        <div role="group" aria-label="Tipo de movimentação" className="grid grid-cols-2 gap-2">
          {(["entrada", "saida"] as const).map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={direction === d}
              onClick={() => {
                setDirection(d);
                setReason(d === "entrada" ? "compra" : "venda");
                setDone("");
              }}
              className={`pressable min-h-11 rounded-xl border font-semibold ${direction === d ? "border-transparent bg-text text-surface" : "border-line hover:bg-text/5"}`}
            >
              {d === "entrada" ? "Entrada" : "Saída"}
            </button>
          ))}
        </div>

        <Field label="Quantidade">
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setQty((q) => Math.max(1, q - 1))} className={`${iconBtn} size-12 border border-line bg-card`} aria-label="Diminuir">
              <Minus className="size-4" aria-hidden />
            </button>
            <input type="number" min={1} inputMode="numeric" value={qty} onChange={(e) => setQty(Math.max(1, Math.floor(Number(e.target.value) || 1)))} className={`${inputClass} text-center tabular-nums`} />
            <button type="button" onClick={() => setQty((q) => q + 1)} className={`${iconBtn} size-12 border border-line bg-card`} aria-label="Aumentar">
              <Plus className="size-4" aria-hidden />
            </button>
          </div>
        </Field>

        <Field label="Motivo">
          <select value={reason} onChange={(e) => setReason(e.target.value as StockReason)} className={inputClass}>
            {reasons.map((r) => <option key={r} value={r}>{stockReason[r]}</option>)}
          </select>
        </Field>
        <Field label="Observação (opcional)">
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex.: fornecedor, nota…" className={inputClass} />
        </Field>

        <button type="submit" disabled={(direction === "saida" && product.stock === 0) || action.pending} className={`${btn.primary} w-full`}>
          Registrar {direction === "entrada" ? `entrada (+${qty})` : `saída (−${Math.min(qty, product.stock)})`}
        </button>
        <p role="status" className={`min-h-5 text-sm ${action.error ? "text-red-700 dark:text-red-300" : "text-emerald-700 dark:text-emerald-300"}`}>
          {action.pending ? "Salvando…" : action.error || done}
        </p>
      </form>
    </div>
  );
}

function MoveHistory({ productId }: { productId: string }) {
  const data = useAdminData();
  const moves = (data?.stockMoves ?? []).filter((m) => m.productId === productId).slice(0, 10);
  return (
    <div className="border-t border-line p-4 md:p-5">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <History className="size-4" aria-hidden /> Últimas movimentações
      </h3>
      {moves.length ? (
        <ul className="mt-3 space-y-3 text-sm">
          {moves.map((m) => (
            <li key={m.id} className="flex gap-3">
              <span className={`w-10 shrink-0 font-semibold tabular-nums ${m.delta > 0 ? "text-emerald-700 dark:text-emerald-300" : "text-red-700 dark:text-red-300"}`}>
                {m.delta > 0 ? `+${m.delta}` : `−${Math.abs(m.delta)}`}
              </span>
              <span className="min-w-0">
                <span className="block">{stockReason[m.reason]}{m.note ? ` · ${m.note}` : ""}</span>
                <span className="text-muted">{formatDateTime(m.at)} · {m.by}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-muted">Nenhuma movimentação registrada ainda.</p>
      )}
    </div>
  );
}
