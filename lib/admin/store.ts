"use client";

/**
 * Dados do painel, vindos do Supabase.
 * As telas leem com `useAdminData()` e alteram com `adminActions`. Toda ação grava no banco
 * e depois recarrega os dados, assim o que um faz aparece para o outro (e ao voltar para a aba).
 */
import { useSyncExternalStore } from "react";
import { refreshCatalog } from "@/app/admin/actions";
import { supabaseBrowser } from "@/lib/supabase/client";
import type {
  AdminData,
  AdminProduct,
  FinanceEntry,
  Order,
  OrderStatus,
  PaymentSetting,
  ServiceOrder,
  ServiceStatus,
  StockMove,
  StockReason,
} from "./types";

/* ---------- Conversão: linha do banco → formato das telas ---------- */

/* eslint-disable @typescript-eslint/no-explicit-any -- linhas cruas do banco */
const num = (v: any) => (v === null || v === undefined ? undefined : Number(v));

function toProduct(r: any): AdminProduct {
  return {
    id: r.id,
    slug: r.slug,
    name: r.name,
    category: r.category,
    price: Number(r.price),
    compareAtPrice: num(r.compare_at_price),
    cost: num(r.cost),
    description: r.description,
    stock: r.stock,
    minStock: r.min_stock,
    featured: r.featured,
    active: r.active,
    image: r.image_url ?? undefined,
  };
}

function toMove(r: any): StockMove {
  return { id: r.id, productId: r.product_id, delta: r.delta, reason: r.reason, note: r.note ?? undefined, at: r.created_at, by: r.created_by };
}

function toOrder(r: any): Order {
  return {
    id: r.id,
    number: r.number,
    createdAt: r.created_at,
    channel: r.channel,
    status: r.status,
    customer: { name: r.customer_name, phone: r.customer_phone, city: r.customer_city },
    items: (r.order_items ?? []).map((i: any) => ({ id: i.id, productId: i.product_id ?? "", name: i.name, price: Number(i.price), quantity: i.quantity })),
    shipping: Number(r.shipping),
    discount: Number(r.discount ?? 0),
    surcharge: Number(r.surcharge ?? 0),
    fee: Number(r.fee ?? 0),
    paymentLabel: r.payment_label ?? undefined,
    payment: r.payment,
    paid: r.paid,
    mpPaymentId: r.mp_payment_id ?? undefined,
    stockTaken: r.stock_taken,
    trackingCode: r.tracking_code ?? undefined,
    notes: r.notes ?? undefined,
    history: (r.order_events ?? [])
      .sort((a: any, b: any) => a.created_at.localeCompare(b.created_at))
      .map((e: any) => ({ status: e.status, at: e.created_at, by: e.created_by, note: e.note ?? undefined })),
    returnInfo: r.return_info
      ? {
          items: (r.return_info.items ?? []).map((i: any) => ({ name: i.name, price: Number(i.price), quantity: i.quantity, restock: !!i.restock })),
          refund: Number(r.return_info.refund),
          reason: r.return_info.reason,
          partial: !!r.return_info.partial,
          at: r.return_info.at,
          by: r.return_info.by,
        }
      : undefined,
  };
}

function toPaymentSetting(r: any): PaymentSetting {
  return {
    id: r.id,
    name: r.name,
    kind: r.kind,
    options: (Array.isArray(r.options) ? r.options : []).map((o: any) => ({
      id: String(o.id),
      label: String(o.label ?? ""),
      percent: Number(o.percent ?? 0),
      fixed: Number(o.fixed ?? 0),
    })),
  };
}

function toService(r: any): ServiceOrder {
  return {
    id: r.id,
    number: r.number,
    createdAt: r.created_at,
    customer: { name: r.customer_name, phone: r.customer_phone },
    device: { type: r.device_type, brand: r.device_brand, model: r.device_model },
    problem: r.problem,
    accessories: r.accessories ?? undefined,
    price: num(r.price),
    partsCost: num(r.parts_cost),
    status: r.status,
    publicNote: r.public_note ?? undefined,
    internalNote: r.internal_note ?? undefined,
    deliveredAt: r.delivered_at ?? undefined,
    history: (r.service_events ?? [])
      .sort((a: any, b: any) => a.created_at.localeCompare(b.created_at))
      .map((e: any) => ({ status: e.status, at: e.created_at, by: e.created_by, note: e.note ?? undefined })),
  };
}

function toFinance(r: any): FinanceEntry {
  return {
    id: r.id,
    type: r.type,
    category: r.category,
    description: r.description,
    amount: Number(r.amount),
    date: r.date,
    ref: r.ref_kind ? { kind: r.ref_kind, id: r.ref_id, number: r.ref_number } : undefined,
    items: Array.isArray(r.items)
      ? r.items.map((i: any) => ({ productId: i.productId, name: i.name, price: Number(i.price), quantity: i.quantity }))
      : undefined,
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/* ---------- Estado compartilhado ---------- */

let data: AdminData | null = null;
let error: string | null = null;
let inflight: Promise<void> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Mensagem legível de um erro do Supabase (as funções do banco já respondem em português). */
export function errorMessage(e: unknown) {
  if (e && typeof e === "object" && "message" in e) return String((e as { message: unknown }).message);
  return "Algo deu errado. Tente de novo.";
}

function check<T>(res: { data: T; error: unknown }): NonNullable<T> {
  if (res.error) throw res.error;
  return res.data as NonNullable<T>;
}

async function fetchAll(): Promise<AdminData> {
  const sb = supabaseBrowser();
  const [products, moves, orders, services, finance, payments] = await Promise.all([
    sb.from("products").select("*").order("name"),
    sb.from("stock_moves").select("*").order("created_at", { ascending: false }).limit(1000),
    sb.from("orders").select("*, order_items(*), order_events(*)").order("created_at", { ascending: false }).limit(500),
    sb.from("service_orders").select("*, service_events(*)").order("created_at", { ascending: false }).limit(1000),
    sb.from("finance_entries").select("*").order("date", { ascending: false }).limit(5000),
    sb.from("payment_methods").select("*").order("created_at"),
  ]);
  return {
    products: check(products).map(toProduct),
    stockMoves: check(moves).map(toMove),
    orders: check(orders).map(toOrder),
    serviceOrders: check(services).map(toService),
    finance: check(finance).map(toFinance),
    paymentMethods: check(payments).map(toPaymentSetting),
  };
}

/** Recarrega tudo do banco (junta chamadas simultâneas numa só). */
export function reloadAdminData() {
  inflight ??= fetchAll()
    .then((d) => {
      data = d;
      error = null;
    })
    .catch((e) => {
      error = errorMessage(e);
    })
    .finally(() => {
      inflight = null;
      emit();
    });
  return inflight;
}

/** Limpa os dados ao sair da conta. */
export function clearAdminData() {
  data = null;
  error = null;
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  // a primeira carga é disparada pelo login (lib/admin/session.ts), quando já se sabe que é da equipe
  // voltou para a aba (ou desbloqueou o celular) → busca o que mudou
  const onFocus = () => document.visibilityState === "visible" && data && void reloadAdminData();
  document.addEventListener("visibilitychange", onFocus);
  return () => {
    listeners.delete(listener);
    document.removeEventListener("visibilitychange", onFocus);
  };
}

/** Dados do painel; `null` enquanto carrega. */
export function useAdminData() {
  return useSyncExternalStore(subscribe, () => data, () => null);
}

/** Erro ao carregar (sem internet, sessão expirada…). */
export function useAdminError() {
  return useSyncExternalStore(subscribe, () => error, () => null);
}

/* ---------- Utilidades ---------- */

export function orderTotal(o: Pick<Order, "items" | "shipping" | "discount" | "surcharge">) {
  const total = o.items.reduce((s, i) => s + i.price * i.quantity, 0) + o.shipping - o.discount + o.surcharge;
  return Math.round(total * 100) / 100; // evita 139,70000000000002
}

/** Cliente foi para o pagamento online e ainda não pagou (pode ter desistido). */
export function isAwaitingPayment(o: Pick<Order, "status" | "payment" | "paid">) {
  return o.status === "novo" && o.payment === "mercado-pago" && !o.paid;
}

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

/** Depois de mexer em produto/estoque: recarrega o painel e avisa o site para atualizar a loja. */
async function afterCatalogChange() {
  await Promise.all([reloadAdminData(), refreshCatalog().catch(() => undefined)]);
}

/** Diminui a foto no navegador antes de enviar (celular tira fotos de vários MB). */
async function shrinkImage(file: File, max = 1200): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/webp", 0.85));
  if (!blob) throw new Error("Não foi possível preparar a foto.");
  return blob;
}

/* ---------- Ações ---------- */

export type ProductInput = Omit<AdminProduct, "id" | "slug" | "image"> & { id?: string };

export const adminActions = {
  /* Produtos */
  async saveProduct(input: ProductInput, photo?: File | null, removePhoto = false) {
    const sb = supabaseBrowser();
    const current = data?.products ?? [];
    const before = input.id ? current.find((p) => p.id === input.id) : undefined;
    const row = {
      name: input.name.trim(),
      slug: uniqueSlug(input.name, current, input.id),
      category: input.category,
      price: input.price,
      compare_at_price: input.compareAtPrice ?? null,
      cost: input.cost ?? null,
      description: input.description,
      min_stock: input.minStock,
      featured: !!input.featured,
      active: input.active,
    };

    let id = input.id;
    if (id) {
      check(await sb.from("products").update(row).eq("id", id));
    } else {
      id = check(await sb.from("products").insert(row).select("id").single()).id as string;
    }

    // estoque só muda pela função do banco, que registra a movimentação
    const delta = input.stock - (before?.stock ?? 0);
    if (delta) {
      check(
        await sb.rpc("move_stock", {
          p_product: id,
          p_delta: delta,
          p_reason: before ? "ajuste" : "compra",
          p_note: before ? "Editado no cadastro" : "Estoque inicial",
        }),
      );
    }

    if (photo) {
      const path = `${id}/${Date.now()}.webp`;
      check(await sb.storage.from("produtos").upload(path, await shrinkImage(photo), { contentType: "image/webp" }));
      const url = sb.storage.from("produtos").getPublicUrl(path).data.publicUrl;
      check(await sb.from("products").update({ image_url: url }).eq("id", id));
      if (before?.image) await removeStoredPhoto(before.image);
    } else if (removePhoto && before?.image) {
      check(await sb.from("products").update({ image_url: null }).eq("id", id));
      await removeStoredPhoto(before.image);
    }

    await afterCatalogChange();
    return id;
  },

  async deleteProduct(id: string) {
    const before = data?.products.find((p) => p.id === id);
    check(await supabaseBrowser().from("products").delete().eq("id", id));
    if (before?.image) await removeStoredPhoto(before.image);
    await afterCatalogChange();
  },

  /* Estoque */
  async moveStock(productId: string, delta: number, reason: StockReason, note?: string) {
    if (!delta) return;
    check(await supabaseBrowser().rpc("move_stock", { p_product: productId, p_delta: delta, p_reason: reason, p_note: note ?? null }));
    await afterCatalogChange();
  },

  /* Pedidos */
  async setOrderStatus(id: string, status: OrderStatus) {
    check(await supabaseBrowser().rpc("set_order_status", { p_order: id, p_status: status }));
    await afterCatalogChange(); // pode ter mexido no estoque
  },

  /** Devolução de pedido entregue: estoque volta (itens bons) e o valor sai do caixa. */
  async returnOrder(id: string, ret: { items: { itemId: string; quantity: number; restock: boolean }[]; refund: number; reason: string }) {
    check(
      await supabaseBrowser().rpc("return_order", { p_order: id, p_items: ret.items, p_refund: ret.refund, p_reason: ret.reason }),
    );
    await afterCatalogChange();
  },

  async updateOrder(id: string, patch: Partial<Pick<Order, "paid" | "trackingCode" | "notes">>) {
    const row: Record<string, unknown> = {};
    if ("paid" in patch) row.paid = patch.paid;
    if ("trackingCode" in patch) row.tracking_code = patch.trackingCode ?? null;
    if ("notes" in patch) row.notes = patch.notes ?? null;
    check(await supabaseBrowser().from("orders").update(row).eq("id", id));
    await reloadAdminData();
  },

  /* Ordens de serviço */
  async createServiceOrder(input: Pick<ServiceOrder, "customer" | "device" | "problem" | "accessories" | "price" | "internalNote">) {
    const created = check(
      await supabaseBrowser()
        .rpc("create_service_order", {
          p_customer_name: input.customer.name,
          p_customer_phone: input.customer.phone,
          p_device_type: input.device.type,
          p_device_brand: input.device.brand,
          p_device_model: input.device.model,
          p_problem: input.problem,
          p_accessories: input.accessories ?? null,
          p_price: input.price ?? null,
          p_internal_note: input.internalNote ?? null,
        }),
    ) as { id: string; number: number };
    await reloadAdminData();
    return created;
  },

  async updateServiceOrder(id: string, patch: Pick<ServiceOrder, "price" | "partsCost" | "publicNote" | "internalNote">) {
    check(
      await supabaseBrowser()
        .from("service_orders")
        .update({
          price: patch.price ?? null,
          parts_cost: patch.partsCost ?? null,
          public_note: patch.publicNote ?? null,
          internal_note: patch.internalNote ?? null,
        })
        .eq("id", id),
    );
    await reloadAdminData();
  },

  async setServiceStatus(id: string, status: ServiceStatus, note?: string) {
    check(await supabaseBrowser().rpc("set_service_status", { p_id: id, p_status: status, p_note: note ?? null }));
    await reloadAdminData();
  },

  /* Financeiro */
  /** Cria ou atualiza uma forma de pagamento (com as taxas de cada opção). */
  async savePaymentMethod(method: Omit<PaymentSetting, "id"> & { id?: string }) {
    const row = { name: method.name.trim(), kind: method.kind, options: method.options };
    const sb = supabaseBrowser();
    check(method.id ? await sb.from("payment_methods").update(row).eq("id", method.id) : await sb.from("payment_methods").insert(row));
    await reloadAdminData();
  },

  async deletePaymentMethod(id: string) {
    check(await supabaseBrowser().from("payment_methods").delete().eq("id", id));
    await reloadAdminData();
  },

  async addFinanceEntry(entry: Omit<FinanceEntry, "id" | "ref">) {
    check(
      await supabaseBrowser()
        .from("finance_entries")
        .insert({ type: entry.type, category: entry.category, description: entry.description, amount: entry.amount, date: entry.date }),
    );
    await reloadAdminData();
  },

  /** Venda no balcão: baixa o estoque, entra no caixa e já nasce entregue. Devolve o id da venda. */
  async createCounterSale(sale: {
    items: { productId: string; quantity: number }[];
    methodId: string;
    optionId: string;
    discount: number;
    /** Repassar a taxa ao cliente (ele paga a mais, a loja recebe o valor cheio). */
    passFee: boolean;
    customerName?: string;
    customerPhone?: string;
    notes?: string;
  }): Promise<string> {
    const row = check(
      await supabaseBrowser()
        .rpc("create_counter_sale", {
          p_items: sale.items,
          p_method: sale.methodId,
          p_option: sale.optionId,
          p_discount: sale.discount,
          p_pass_fee: sale.passFee,
          p_customer_name: sale.customerName ?? null,
          p_customer_phone: sale.customerPhone ?? null,
          p_notes: sale.notes ?? null,
        })
        .single<{ id: string }>(),
    );
    await afterCatalogChange();
    return row.id;
  },

  /** Apaga o lançamento; venda com produtos devolve os itens ao estoque. */
  async deleteFinanceEntry(id: string) {
    const hadItems = !!data?.finance.find((f) => f.id === id)?.items?.length;
    check(await supabaseBrowser().rpc("delete_finance_entry", { p_id: id }));
    await (hadItems ? afterCatalogChange() : reloadAdminData());
  },
};

/** Apaga do Storage a foto antiga (falha aqui não impede o resto). */
async function removeStoredPhoto(url: string) {
  const marker = "/storage/v1/object/public/produtos/";
  const i = url.indexOf(marker);
  if (i < 0) return;
  await supabaseBrowser().storage.from("produtos").remove([url.slice(i + marker.length)]);
}
