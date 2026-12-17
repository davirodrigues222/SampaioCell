"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Minus, Package, Plus, Search, X } from "lucide-react";
import { categories, getCategory, groupProducts, type Product } from "@/lib/catalog";
import { formatPrice } from "@/lib/format";
import type { AdminProduct } from "@/lib/admin/types";
import { btn, iconBtn, inputClass } from "./ui";

export type PickedLine = { product: AdminProduct; quantity: number };

/**
 * Janela com TODOS os produtos cadastrados para escolher o que foi vendido.
 * Foto, categoria, preço e estoque ajudam a não confundir produtos de nome parecido.
 * A busca e o filtro por categoria são atalhos — a lista completa aparece de início.
 */
export function ProductPicker({
  products,
  initial,
  onConfirm,
  onClose,
}: {
  products: AdminProduct[];
  initial: PickedLine[];
  onConfirm: (lines: PickedLine[]) => void;
  onClose: () => void;
}) {
  const [picked, setPicked] = useState<Map<string, number>>(() => new Map(initial.map((l) => [l.product.id, l.quantity])));
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const q = query.trim().toLowerCase();
  const sorted = [...products].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  const byId = new Map(products.map((p) => [p.id, p]));
  const matches = (p: { name: string }) => !q || p.name.toLowerCase().includes(q);
  const visible = groupProducts(products)
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))
    .filter((p) => (!category || p.category === category) && (matches(p) || !!p.models?.some(matches)));
  const usedCategories = categories.filter((c) => products.some((p) => p.category === c.slug));

  const setQty = (p: AdminProduct, qty: number) =>
    setPicked((prev) => {
      const next = new Map(prev);
      if (qty <= 0) next.delete(p.id);
      else next.set(p.id, Math.min(qty, p.stock));
      return next;
    });

  const lines: PickedLine[] = sorted.filter((p) => picked.has(p.id)).map((p) => ({ product: p, quantity: picked.get(p.id)! }));
  const units = lines.reduce((s, l) => s + l.quantity, 0);
  const total = lines.reduce((s, l) => s + l.product.price * l.quantity, 0);

  const row = (p: AdminProduct) => {
    const qty = picked.get(p.id) ?? 0;
    const soldOut = p.stock === 0;
    return (
      <li key={p.id} className={`flex items-center gap-3 px-4 py-2.5 ${qty ? "bg-brand-orange/8" : ""} ${soldOut ? "opacity-55" : ""}`}>
        <Thumb image={p.image} />
        <span className="min-w-0 flex-1">
          <span className="block font-medium leading-snug">{p.variant ?? p.name}</span>
          <span className="block text-xs text-muted">
            {getCategory(p.category)?.name ?? p.category} · <span className="tabular-nums">{formatPrice(p.price)}</span>
          </span>
          <span className={`block text-xs tabular-nums ${soldOut ? "text-red-700 dark:text-red-300" : "text-muted"}`}>
            {soldOut ? "Esgotado" : `${p.stock} em estoque`}
          </span>
        </span>
        {qty ? (
          <span className="inline-flex shrink-0 items-center rounded-full border border-line bg-card">
            <button type="button" onClick={() => setQty(p, qty - 1)} className={`${iconBtn} size-10`} aria-label={`Diminuir ${p.name}`}>
              <Minus className="size-4" aria-hidden />
            </button>
            <span className="w-7 text-center font-semibold tabular-nums" aria-live="polite">{qty}</span>
            <button type="button" onClick={() => setQty(p, qty + 1)} disabled={qty >= p.stock} className={`${iconBtn} size-10`} aria-label={`Aumentar ${p.name}`}>
              <Plus className="size-4" aria-hidden />
            </button>
          </span>
        ) : (
          <button type="button" onClick={() => setQty(p, 1)} disabled={soldOut} className={`${btn.secondary} shrink-0 px-4`} aria-label={`Adicionar ${p.name}`}>
            <Plus className="size-4" aria-hidden /> Adicionar
          </button>
        )}
      </li>
    );
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-stretch justify-center sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-labelledby="escolher-produtos">
      <div className="absolute inset-0 animate-fade-in bg-black/60" onClick={onClose} aria-hidden />
      <div className="relative flex h-full w-full flex-col bg-card pt-[env(safe-area-inset-top)] shadow-2xl sm:h-[min(85dvh,48rem)] sm:max-w-2xl sm:rounded-2xl sm:pt-0">
        {/* topo: título, busca e categorias */}
        <div className="space-y-3 border-b border-line p-4">
          <div className="flex items-center justify-between">
            <h2 id="escolher-produtos" className="text-lg font-bold">Selecionar produtos</h2>
            <button ref={closeRef} type="button" onClick={onClose} className={`${iconBtn} -mr-2`} aria-label="Fechar sem mudar">
              <X className="size-5" aria-hidden />
            </button>
          </div>
          <label className="relative block">
            <span className="sr-only">Buscar pelo nome</span>
            <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted" aria-hidden />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar pelo nome (opcional)" autoComplete="off" className={`${inputClass} pl-11`} />
          </label>
          {usedCategories.length > 1 && (
            <div role="group" aria-label="Filtrar por categoria" className="scroller -mx-4 gap-2 px-4">
              {[{ slug: "", name: "Todas" }, ...usedCategories].map((c) => (
                <button
                  key={c.slug || "todas"}
                  type="button"
                  aria-pressed={category === c.slug}
                  onClick={() => setCategory(c.slug)}
                  className={`pressable inline-flex min-h-9 items-center rounded-full border px-3.5 text-sm font-semibold whitespace-nowrap ${
                    category === c.slug ? "border-transparent bg-text text-surface" : "border-line hover:bg-text/5"
                  }`}
                >
                  {c.name}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* lista completa */}
        <ul className="flex-1 divide-y divide-line overflow-y-auto overscroll-contain">
          {visible.length ? (
            visible.map((item) =>
              item.models ? (
                <GroupRow
                  key={item.id}
                  item={item}
                  picked={item.models.reduce((s, m) => s + (picked.get(m.id) ?? 0), 0)}
                  searching={!!q}
                >
                  {item.models.filter((m) => matches(item) || matches(m)).map((m) => row(byId.get(m.id)!))}
                </GroupRow>
              ) : (
                row(byId.get(item.id)!)
              ),
            )
          ) : (
            <li className="px-4 py-10 text-center text-sm text-muted">
              {products.length ? "Nenhum produto com esse nome nesta categoria." : "Nenhum produto cadastrado ainda. Cadastre em Produtos."}
            </li>
          )}
        </ul>

        {/* rodapé: resumo e confirmar */}
        <div className="flex items-center gap-3 border-t border-line p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-semibold">{units ? `${units} ${units === 1 ? "item" : "itens"}` : "Nenhum produto"}</p>
            {units > 0 && <p className="text-muted tabular-nums">{formatPrice(total)}</p>}
          </div>
          <button type="button" onClick={() => onConfirm(lines)} className={btn.primary}>
            <Check className="size-4" aria-hidden /> Confirmar
          </button>
        </div>
      </div>
    </div>
  );
}

/** Produto com modelos: toca para abrir e escolher qual foi vendido. A busca já abre. */
function GroupRow({ item, picked, searching, children }: { item: Product; picked: number; searching: boolean; children: React.ReactNode }) {
  const [opened, setOpened] = useState(false);
  const open = opened || searching;
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpened(!opened)}
        className={`flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-text/3 ${picked ? "bg-brand-orange/8" : ""}`}
      >
        <Thumb image={item.image} />
        <span className="min-w-0 flex-1">
          <span className="block font-medium leading-snug">{item.name}</span>
          <span className="block text-xs text-muted tabular-nums">
            {item.models?.length} {item.models?.length === 1 ? "modelo" : "modelos"} · {item.priceVaries && "a partir de "}
            {formatPrice(item.price)}
          </span>
          <span className={`block text-xs tabular-nums ${picked ? "font-semibold text-accent" : "text-muted"}`}>
            {picked ? `${picked} na venda` : item.stock ? "Toque para escolher o modelo" : "Esgotado"}
          </span>
        </span>
        <ChevronDown className={`size-5 shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {open && <ul className="divide-y divide-line border-t border-line bg-text/3 pl-4">{children}</ul>}
    </li>
  );
}

function Thumb({ image }: { image?: string }) {
  return (
    <span className="inline-flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-text/6 text-muted">
      {image ? (
        // eslint-disable-next-line @next/next/no-img-element -- miniatura
        <img src={image} alt="" className="size-full object-cover" loading="lazy" />
      ) : (
        <Package className="size-6" aria-hidden />
      )}
    </span>
  );
}
