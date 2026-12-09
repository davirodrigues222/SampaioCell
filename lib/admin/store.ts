"use client";

/**
 * "Banco de dados" de DEMONSTRAÇÃO do painel, guardado no navegador (localStorage).
 * Cada navegador tem a sua cópia: o que você muda aqui não aparece no site nem em outro aparelho.
 * Na Fase 4 este arquivo é trocado por consultas ao Supabase, mantendo as mesmas ações.
 */
import { useSyncExternalStore } from "react";
import { createSeed } from "./mock-data";
import type {
  AdminData,
  AdminProduct,
  FinanceEntry,
  Order,
  OrderStatus,
  ServiceOrder,
  ServiceStatus,
  StockMove,
  StockReason,
} from "./types";

const STORAGE_KEY = "sampaiocell:admin-demo:v1";

let data: AdminData | null = null;
const listeners = new Set<() => void>();

function load(): AdminData {
  if (data) return data;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as AdminData) : null;
    data = parsed?.version === 1 ? parsed : createSeed();
  } catch {
    data = createSeed();
  }
  return data;
}

function commit(next: AdminData) {
  data = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // armazenamento cheio/bloqueado: as mudanças valem só até recarregar
  }
  listeners.forEach((l) => l());
}

function update(fn: (d: AdminData) => AdminData) {
  commit(fn(load()));
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key !== STORAGE_KEY) return;
    data = null;
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** Dados do painel; `null` no servidor e no primeiro render (antes de ler o navegador). */
export function useAdminData() {
  return useSyncExternalStore(subscribe, load, () => null);
}

/** Gera um id curto (crypto.randomUUID não existe ao abrir pelo IP da rede no celular). */
export function newId(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

const now = () => new Date().toISOString();

function slugify(text: string) {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function uniqueSlug(name: string, products: AdminProduct[], ignoreId?: string) {
  const base = slugify(name) || "produto";
  let slug = base;
  for (let i = 2; products.some((p) => p.slug === slug && p.id !== ignoreId); i++) slug = `${base}-${i}`;
  return slug;
}

function applyStock(d: AdminData, moves: Omit<StockMove, "id" | "at">[]): AdminData {
  const at = now();
  const products = d.products.map((p) => {
    const delta = moves.filter((m) => m.productId === p.id).reduce((s, m) => s + m.delta, 0);
    return delta ? { ...p, stock: Math.max(0, p.stock + delta) } : p;
  });
  const created = moves.map((m) => ({ ...m, id: newId("m"), at }));
  return { ...d, products, stockMoves: [...created, ...d.stockMoves] };
}

function addFinance(d: AdminData, entry: Omit<FinanceEntry, "id">): AdminData {
  // lançamentos automáticos não se repetem (ex.: marcar "entregue" duas vezes)
  if (entry.ref && d.finance.some((f) => f.ref?.kind === entry.ref!.kind && f.ref.id === entry.ref!.id)) return d;
  return { ...d, finance: [{ ...entry, id: newId("f") }, ...d.finance] };
}

export function orderTotal(o: Pick<Order, "items" | "shipping">) {
  const total = o.items.reduce((s, i) => s + i.price * i.quantity, 0) + o.shipping;
  return Math.round(total * 100) / 100; // evita 139,70000000000002
}

export const adminActions = {
  /* ---------- Produtos ---------- */
  saveProduct(input: Omit<AdminProduct, "id" | "slug"> & { id?: string }, by: string) {
    let savedId = input.id ?? "";
    update((d) => {
      if (input.id) {
        const before = d.products.find((p) => p.id === input.id);
        const products = d.products.map((p) =>
          p.id === input.id ? { ...p, ...input, id: p.id, slug: uniqueSlug(input.name, d.products, p.id) } : p,
        );
        let next = { ...d, products };
        // mudança de quantidade pelo formulário vira um registro de ajuste
        if (before && before.stock !== input.stock) {
          const move = { id: newId("m"), productId: before.id, delta: input.stock - before.stock, reason: "ajuste" as const, note: "Editado no cadastro", at: now(), by };
          next = { ...next, stockMoves: [move, ...next.stockMoves] };
        }
        return next;
      }
      savedId = newId("p");
      const product: AdminProduct = { ...input, id: savedId, slug: uniqueSlug(input.name, d.products) };
      let next = { ...d, products: [product, ...d.products] };
      if (product.stock > 0) {
        const move = { id: newId("m"), productId: savedId, delta: product.stock, reason: "compra" as const, note: "Estoque inicial", at: now(), by };
        next = { ...next, stockMoves: [move, ...next.stockMoves] };
      }
      return next;
    });
    return savedId;
  },

  setProductActive(id: string, active: boolean) {
    update((d) => ({ ...d, products: d.products.map((p) => (p.id === id ? { ...p, active } : p)) }));
  },

  deleteProduct(id: string) {
    update((d) => ({
      ...d,
      products: d.products.filter((p) => p.id !== id),
      stockMoves: d.stockMoves.filter((m) => m.productId !== id),
    }));
  },

  /* ---------- Estoque ---------- */
  moveStock(productId: string, delta: number, reason: StockReason, by: string, note?: string) {
    if (!delta) return;
    update((d) => applyStock(d, [{ productId, delta, reason, note, by }]));
  },

  /* ---------- Pedidos ---------- */
  setOrderStatus(id: string, status: OrderStatus, by: string) {
    update((d) => {
      const order = d.orders.find((o) => o.id === id);
      if (!order || order.status === status) return d;
      let next = d;
      let stockTaken = order.stockTaken;

      // confirmou (ou avançou) → baixa o estoque uma única vez
      if (status !== "novo" && status !== "cancelado" && !stockTaken) {
        next = applyStock(next, order.items.map((i) => ({ productId: i.productId, delta: -i.quantity, reason: "pedido" as const, note: `Pedido #${order.number}`, by })));
        stockTaken = true;
      }
      // cancelou depois de baixar → devolve ao estoque
      if (status === "cancelado" && stockTaken) {
        next = applyStock(next, order.items.map((i) => ({ productId: i.productId, delta: i.quantity, reason: "devolucao" as const, note: `Pedido #${order.number} cancelado`, by })));
        stockTaken = false;
      }
      const paid = status === "entregue" ? true : order.paid;
      if (status === "entregue") {
        next = addFinance(next, {
          type: "entrada", category: "Pedido do site", description: `Pedido #${order.number}`,
          amount: orderTotal(order), date: now(), ref: { kind: "pedido", id: order.id, number: order.number },
        });
      }
      const orders = next.orders.map((o) =>
        o.id === id ? { ...o, status, stockTaken, paid, history: [...o.history, { status, at: now(), by }] } : o,
      );
      return { ...next, orders };
    });
  },

  updateOrder(id: string, patch: Partial<Pick<Order, "paid" | "trackingCode" | "notes">>) {
    update((d) => ({ ...d, orders: d.orders.map((o) => (o.id === id ? { ...o, ...patch } : o)) }));
  },

  /* ---------- Ordens de serviço ---------- */
  createServiceOrder(
    input: Pick<ServiceOrder, "customer" | "device" | "problem" | "accessories" | "price" | "internalNote">,
    by: string,
  ) {
    const d = load();
    const number = Math.max(2000, ...d.serviceOrders.map((s) => s.number)) + 1;
    const id = newId("s");
    const at = now();
    const so: ServiceOrder = { ...input, id, number, createdAt: at, status: "recebido", history: [{ status: "recebido", at, by }] };
    commit({ ...d, serviceOrders: [so, ...d.serviceOrders] });
    return so;
  },

  updateServiceOrder(id: string, patch: Partial<Omit<ServiceOrder, "id" | "number" | "history" | "status">>) {
    update((d) => ({ ...d, serviceOrders: d.serviceOrders.map((s) => (s.id === id ? { ...s, ...patch } : s)) }));
  },

  setServiceStatus(id: string, status: ServiceStatus, by: string, note?: string) {
    update((d) => {
      const so = d.serviceOrders.find((s) => s.id === id);
      if (!so || so.status === status) return d;
      const at = now();
      let next = d;
      if (status === "entregue" && so.price) {
        next = addFinance(next, {
          type: "entrada", category: "Assistência técnica", description: `OS #${so.number}`,
          amount: so.price, date: at, ref: { kind: "os", id: so.id, number: so.number },
        });
      }
      const serviceOrders = next.serviceOrders.map((s) =>
        s.id === id
          ? { ...s, status, deliveredAt: status === "entregue" ? at : s.deliveredAt, history: [...s.history, { status, at, by, note }] }
          : s,
      );
      return { ...next, serviceOrders };
    });
  },

  /* ---------- Financeiro ---------- */
  addFinanceEntry(entry: Omit<FinanceEntry, "id" | "ref">) {
    update((d) => addFinance(d, entry));
  },

  deleteFinanceEntry(id: string) {
    update((d) => ({ ...d, finance: d.finance.filter((f) => f.id !== id) }));
  },

  /* ---------- Demonstração ---------- */
  resetDemo() {
    commit(createSeed());
  },
};
