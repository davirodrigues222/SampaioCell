"use client";

/**
 * Dados do painel, vindos do Supabase.
 * As telas leem com `useAdminData()` e alteram com `adminActions`. Toda ação grava no banco
 * e depois recarrega os dados, assim o que um faz aparece para o outro (e ao voltar para a aba).
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { refreshCatalog } from "@/app/admin/actions";
import { confirmMachineMatch, refundMachineFee, registerMachineReversal, undoMachineMatch } from "@/app/admin/maquininha/actions";
import { supabaseBrowser } from "@/lib/supabase/client";
import { shrinkImage } from "./image";
import { deleteServicePhotos } from "./service-photos";
import type {
  AdminData,
  AdminProduct,
  CardMatch,
  FinanceEntry,
  Order,
  OrderStatus,
  PartsClosing,
  PaymentSetting,
  RepairService,
  ServiceOrder,
  ServiceReturn,
  ServiceStatus,
  ServiceSupplier,
  StockMove,
  StockReason,
} from "./types";
import type { ServiceQuote } from "./queries";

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
    image: r.image_url ?? r.group_image_url ?? undefined,
    ownImage: r.image_url ?? undefined,
    variant: r.variant ?? undefined,
    group: r.group_id ? { id: r.group_id, name: r.group_name, slug: r.group_slug, image: r.group_image_url ?? undefined } : undefined,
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
    paymentMethodId: r.payment_method_id ?? undefined,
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
    mpAccount: r.mp_account ?? undefined,
  };
}

function toCardMatch(r: any): CardMatch {
  return {
    mpPaymentId: r.mp_payment_id,
    account: r.mp_account,
    refKind: r.ref_kind,
    refId: r.ref_id,
    line: r.line,
    paidAt: r.paid_at,
    mpAmount: Number(r.mp_amount),
    net: Number(r.net),
    fee: Number(r.fee),
    feeRefunded: Number(r.fee_refunded ?? 0),
    reversalEntry: r.reversal_entry ?? undefined,
    label: r.label ?? undefined,
    at: r.created_at,
    by: r.created_by,
  };
}

function toRepairService(r: any): RepairService {
  return {
    id: r.id,
    name: r.name,
    price: Number(r.price),
    warrantyDays: r.warranty_days,
    active: r.active,
    estimatedMinutes: r.estimated_minutes ?? undefined,
    description: r.description ?? undefined,
  };
}

function toSupplier(r: any): ServiceSupplier {
  return {
    id: r.id,
    name: r.name,
    phone: r.phone ?? undefined,
    email: r.email ?? undefined,
    doc: r.doc ?? undefined,
    category: r.category ?? undefined,
    notes: r.notes ?? undefined,
  };
}

function toService(r: any): ServiceOrder {
  return {
    id: r.id,
    number: r.number,
    createdAt: r.created_at,
    openedOn: r.opened_on ?? undefined,
    dueDate: r.due_date ?? undefined,
    customer: { id: r.customer_id ?? undefined, name: r.customer_name, phone: r.customer_phone, doc: r.customer_doc ?? undefined },
    device: {
      type: r.device_type,
      brand: r.device_brand,
      model: r.device_model,
      imei: r.device_imei ?? undefined,
      password: r.device_password ?? undefined,
    },
    problem: r.problem,
    diagnosis: r.diagnosis ?? undefined,
    technicianId: r.technician_id ?? undefined,
    accessories: r.accessories ?? undefined,
    warrantyType: r.warranty_type ?? undefined,
    warrantyDays: r.warranty_days ?? undefined,
    serviceId: r.service_id ?? undefined,
    serviceName: r.service_name ?? undefined,
    subtotal: num(r.subtotal),
    discount: Number(r.discount ?? 0),
    price: num(r.price),
    payments: (r.payments ?? []).map((p: any) => ({
      methodId: p.methodId,
      optionId: p.optionId,
      label: p.label,
      amount: Number(p.amount),
      surcharge: Number(p.surcharge ?? 0),
      charged: Number(p.charged ?? p.amount),
      fee: Number(p.fee),
      net: Number(p.net),
      passFee: !!p.passFee,
      feeAdjusted: !!p.feeAdjusted,
    })),
    partsCost: num(r.parts_cost),
    partsShipping: num(r.parts_shipping),
    stockCost: Number(r.stock_cost ?? 0),
    partsLostOn: r.parts_lost_on ?? undefined,
    supplier: r.parts_supplier ?? undefined,
    partType: r.part_type ?? undefined,
    partAuthorized: !!r.part_authorized,
    approval: r.approval ?? undefined,
    approvedAt: r.approved_at ?? undefined,
    checklist: r.checklist ?? {},
    checklistNote: r.checklist_note ?? undefined,
    status: r.status,
    publicNote: r.public_note ?? undefined,
    internalNote: r.internal_note ?? undefined,
    deliveredAt: r.delivered_at ?? undefined,
    history: (r.service_events ?? [])
      .sort((a: any, b: any) => a.created_at.localeCompare(b.created_at))
      .map((e: any) => ({ status: e.status, at: e.created_at, by: e.created_by, note: e.note ?? undefined })),
  };
}

export function toReturn(r: any): ServiceReturn {
  return {
    id: r.id,
    orderId: r.service_order_id,
    returnedOn: r.returned_on,
    problem: r.problem,
    part: r.part ?? undefined,
    partCost: Number(r.part_cost),
    partShipping: Number(r.part_shipping),
    stockCost: Number(r.stock_cost ?? 0),
    resolvedOn: r.resolved_on ?? undefined,
    createdBy: r.created_by,
  };
}

export function toFinance(r: any): FinanceEntry {
  return {
    id: r.id,
    type: r.type,
    area: r.area ?? "loja",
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
  // função, coluna ou tabela que ainda não existe no banco = falta rodar a migração
  if (["PGRST202", "PGRST204", "PGRST205"].includes(errorCode(e))) {
    return "Falta atualizar o banco: rode a migração 0026_foto_por_modelo.sql no Supabase.";
  }
  if (e && typeof e === "object" && "message" in e) return String((e as { message: unknown }).message);
  return "Algo deu errado. Tente de novo.";
}

const errorCode = (e: unknown) => (e && typeof e === "object" && "code" in e ? String(e.code) : "");

/** Como `check`, com mensagem própria para cadastro repetido ou em uso. */
function checkUnique<T>(res: { data: T; error: unknown }, messages: { repeated?: string; inUse?: string }) {
  const message = { "23505": messages.repeated, "23503": messages.inUse }[errorCode(res.error)];
  if (message) throw new Error(message);
  return check(res);
}

export function check<T>(res: { data: T; error: unknown }): NonNullable<T> {
  if (res.error) throw res.error;
  return res.data as NonNullable<T>;
}

async function fetchAll(): Promise<AdminData> {
  const sb = supabaseBrowser();
  const [products, moves, orders, services, finance, payments, repairServices, suppliers, staff, cardMatches] = await Promise.all([
    sb.from("products").select("*").order("name"),
    sb.from("stock_moves").select("*").order("created_at", { ascending: false }).limit(1000),
    sb.from("orders").select("*, order_items(*), order_events(*)").order("created_at", { ascending: false }).limit(500),
    sb.from("service_orders").select("*, service_events(*)").order("created_at", { ascending: false }).limit(1000),
    sb.from("finance_entries").select("*").order("date", { ascending: false }).limit(5000),
    sb.from("payment_methods").select("*").order("created_at"),
    sb.from("repair_services").select("*").order("name"),
    sb.from("service_suppliers").select("*").order("name"),
    sb.from("staff").select("id, name, role").order("name"),
    sb.from("card_matches").select("*").order("paid_at", { ascending: false }).limit(2000),
  ]);
  const loaded: AdminData = {
    products: check(products).map(toProduct),
    stockMoves: check(moves).map(toMove),
    orders: check(orders).map(toOrder),
    serviceOrders: check(services).map(toService),
    finance: check(finance).map(toFinance),
    paymentMethods: check(payments).map(toPaymentSetting),
    // a tabela nasce na migração 0008: sem ela, o resto do painel continua funcionando
    repairServices: repairServices.error?.code === "PGRST205" ? [] : check(repairServices).map(toRepairService),
    // a tabela nasce na migração 0017
    serviceSuppliers: suppliers.error?.code === "PGRST205" ? [] : check(suppliers).map(toSupplier),
    staff: check(staff),
    // a tabela nasce na migração 0011: sem ela, o resto do painel continua funcionando
    cardMatches: cardMatches.error?.code === "PGRST205" ? [] : check(cardMatches).map(toCardMatch),
  };
  return oldServiceOrders.size ? withServiceOrders(loaded, [...oldServiceOrders]) : loaded;
}

/** OS abertas na tela que ficaram de fora da carga (só as mais recentes são carregadas). */
const oldServiceOrders = new Set<string>();

/** Junta aos dados estas OS, com os lançamentos e as conferências delas. */
async function withServiceOrders(d: AdminData, ids: string[]): Promise<AdminData> {
  const sb = supabaseBrowser();
  const [services, finance, matches] = await Promise.all([
    sb.from("service_orders").select("*, service_events(*)").in("id", ids),
    sb.from("finance_entries").select("*").in("ref_id", ids),
    sb.from("card_matches").select("*").eq("ref_kind", "os").in("ref_id", ids),
  ]);
  const merge = <T,>(old: T[], extra: T[], key: (x: T) => string) => {
    const keys = new Set(extra.map(key));
    return [...old.filter((x) => !keys.has(key(x))), ...extra];
  };
  return {
    ...d,
    serviceOrders: merge(d.serviceOrders, check(services).map(toService), (s) => s.id),
    finance: merge(d.finance, check(finance).map(toFinance), (f) => f.id),
    cardMatches: merge(d.cardMatches, matches.error?.code === "PGRST205" ? [] : check(matches).map(toCardMatch), (m) => m.mpPaymentId),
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
  oldServiceOrders.clear();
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

/**
 * Uma OS pelo id, mesmo antiga: se ela (ou a entrada dela no caixa) não está na carga
 * do painel, busca no banco. `loading` enquanto não dá para ter certeza.
 */
export function useServiceOrder(id: string) {
  const d = useAdminData();
  const [result, setResult] = useState<{ id: string; error?: string }>({ id: "" });
  const so = d?.serviceOrders.find((s) => s.id === id);
  const incomplete = !!d && (!so || (!!so.deliveredAt && so.price !== undefined && !d.finance.some((f) => f.ref?.kind === "os" && f.ref.id === id)));
  const missing = incomplete && result.id !== id;

  useEffect(() => {
    if (!missing) return;
    let alive = true;
    const load = async () => {
      let failure: string | undefined;
      try {
        if (!/^[0-9a-f-]{36}$/i.test(id)) return;
        const base = data;
        if (!base) return;
        const merged = await withServiceOrders(base, [id]);
        if (merged.serviceOrders.some((s) => s.id === id)) oldServiceOrders.add(id);
        // se o painel recarregou enquanto isso, a próxima carga já traz a OS
        if (data === base) data = merged;
        else await reloadAdminData();
        emit();
      } catch (e) {
        failure = errorMessage(e);
      } finally {
        if (alive) setResult({ id, error: failure });
      }
    };
    void load();
    return () => {
      alive = false;
    };
  }, [missing, id]);

  return { data: d, so, loading: !d || missing, error: result.id === id ? result.error : undefined };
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
  for (let i = 2; products.some((p) => p.group?.slug === slug || (p.slug === slug && p.id !== ignoreId)); i++) slug = `${base}-${i}`;
  return slug;
}

/** Depois de mexer em produto/estoque: recarrega o painel e avisa o site para atualizar a loja. */
async function afterCatalogChange() {
  await Promise.all([reloadAdminData(), refreshCatalog().catch(() => undefined)]);
}

/* ---------- Ações ---------- */

type PartQuantity = { partId: string; quantity: number };

/** Dados da Nova OS / edição, no formato que a função save_service_order do banco espera. */
export type ServiceOrderInput = {
  customerName: string;
  customerPhone: string;
  customerDoc: string;
  deviceType: string;
  deviceBrand: string;
  deviceModel: string;
  imei: string;
  password: string;
  openedOn: string | null;
  dueDate: string | null;
  problem: string;
  diagnosis: string;
  technicianId: string | null;
  accessories: string;
  /** Só na abertura; depois é editada na própria tela da OS. */
  internalNote?: string;
  warrantyType: string | null;
  warrantyDays: number | null;
  serviceId: string | null;
  subtotal: number | null;
  discount: number;
  /** `fee` só vai quando a taxa foi ajustada na mão. */
  payments: { methodId: string; optionId: string; amount: number; fee?: number }[];
  partsCost: number | null;
  partsShipping: number | null;
  supplier: string;
  /** Peças do estoque; sem isto, ficam como estão. */
  parts?: PartQuantity[];
  partType: string | null;
  partAuthorized: boolean;
  approval: string | null;
  checklist: ServiceOrder["checklist"];
  checklistNote: string;
};

/** Ficha de cliente ou de fornecedor; campos vazios ficam sem valor. */
export type ServiceCustomerInput = { id?: string; name: string; phone: string; doc: string; email: string; notes: string };
export type ServiceSupplierInput = ServiceCustomerInput & { category: string };

export type ProductInput = Omit<AdminProduct, "id" | "slug" | "image"> & { id?: string };

export type ProductGroupInput = {
  name: string;
  category: string;
  description: string;
  minStock: number;
  featured: boolean;
  active: boolean;
  models: { id?: string; variant: string; price: number; cost?: number; stock: number; stockWas: number }[];
  /** Modelos tirados na tela. */
  removed: string[];
};

/** Troca ou tira a foto de um produto (`id`) ou a foto principal de um produto com modelos (`group_id`). */
async function savePhoto(column: "id" | "group_id", id: string, old: string | undefined, photo: File | null | undefined, remove: boolean) {
  const sb = supabaseBrowser();
  const field = column === "id" ? "image_url" : "group_image_url";
  if (photo) {
    const path = `${id}/${Date.now()}.webp`;
    check(await sb.storage.from("produtos").upload(path, await shrinkImage(photo), { contentType: "image/webp" }));
    const url = sb.storage.from("produtos").getPublicUrl(path).data.publicUrl;
    check(await sb.from("products").update({ [field]: url }).eq(column, id));
  } else if (remove && old) {
    check(await sb.from("products").update({ [field]: null }).eq(column, id));
  } else return;
  if (old) await removeStoredPhoto(old);
}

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

    await savePhoto("id", id, before?.ownImage, photo, removePhoto);
    await afterCatalogChange();
    return id;
  },

  /**
   * Cria ou edita um produto com modelos. `group` vem da tela: repetir o clique não cria outro.
   * Devolve o que ficou sem a foto nova (o resto já está salvo).
   */
  async saveProductGroup(
    group: string,
    input: ProductGroupInput,
    photo: File | null,
    removePhoto: boolean,
    modelPhotos: { variant: string; file: File | null }[],
  ): Promise<string[]> {
    const current = data?.products ?? [];
    const before = current.find((p) => p.group?.id === group);
    // os endereços deste produto ficam livres para acompanhar o nome
    const own = new Set(input.models.map((m) => m.id));
    const others = current.filter((p) => p.group?.id !== group && !own.has(p.id));
    const slug = uniqueSlug(input.name, others);
    const models = input.models.map((m) => ({ ...m, slug: uniqueSlug(`${input.name} ${m.variant}`, others) }));
    checkUnique(await supabaseBrowser().rpc("save_product_group", { p_group: group, p_data: { ...input, slug, models } }), {
      repeated: "Tem dois modelos com nome igual ou parecido demais. Mude o nome de um deles.",
    });
    const failed: string[] = [];
    await savePhoto("group_id", group, before?.group?.image, photo, removePhoto).catch(() => failed.push("foto principal"));
    if (modelPhotos.length) {
      const rows = check(await supabaseBrowser().from("products").select("id, variant, image_url").eq("group_id", group));
      for (const p of modelPhotos) {
        const row = rows.find((r) => r.variant?.toLowerCase() === p.variant.toLowerCase());
        if (row) await savePhoto("id", row.id, row.image_url ?? undefined, p.file, !p.file).catch(() => failed.push(p.variant));
      }
    }
    for (const p of current) if (p.ownImage && input.removed.includes(p.id)) await removeStoredPhoto(p.ownImage);
    await afterCatalogChange();
    return failed;
  },

  async deleteProductGroup(group: string) {
    const models = (data?.products ?? []).filter((p) => p.group?.id === group);
    check(await supabaseBrowser().from("products").delete().eq("group_id", group));
    for (const url of new Set([models[0]?.group?.image, ...models.map((m) => m.ownImage)])) if (url) await removeStoredPhoto(url);
    await afterCatalogChange();
  },

  async deleteProduct(id: string) {
    const before = data?.products.find((p) => p.id === id);
    check(await supabaseBrowser().from("products").delete().eq("id", id));
    if (before?.ownImage) await removeStoredPhoto(before.ownImage);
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
  /** Abre (sem id) ou edita uma OS. Os valores e as taxas são conferidos no banco. */
  /** `quoteId`: OS nova de um orçamento autorizado (cada um abre uma só). */
  async saveServiceOrder(id: string | null, input: ServiceOrderInput, quoteId?: string) {
    const sb = supabaseBrowser();
    const saved = check(
      quoteId && !id ? await sb.rpc("open_quote_order", { p_quote: quoteId, p_data: input }) : await sb.rpc("save_service_order", { p_id: id, p_data: input }),
    ) as { id: string; number: number };
    await reloadAdminData();
    return saved;
  },

  async updateServiceNotes(id: string, notes: Pick<ServiceOrder, "publicNote" | "internalNote">) {
    check(
      await supabaseBrowser()
        .from("service_orders")
        .update({ public_note: notes.publicNote ?? null, internal_note: notes.internalNote ?? null })
        .eq("id", id),
    );
    await reloadAdminData();
  },

  /**
   * Ao entregar, `payments` é a forma de pagamento confirmada na hora e `discount` o desconto
   * dado no balcão (em reais). Ao cancelar, `parts` é o destino das peças.
   */
  async setServiceStatus(id: string, status: ServiceStatus, note?: string, payments?: ServiceOrderInput["payments"], parts?: PartsClosing, discount?: number) {
    check(
      await supabaseBrowser().rpc("set_service_status", {
        p_id: id,
        p_status: status,
        p_note: note ?? null,
        p_payments: payments ?? null,
        p_parts: parts ?? null,
        ...(discount !== undefined && { p_discount: discount }),
      }),
    );
    await reloadAdminData();
  },

  /** Meta de lucro da assistência a partir deste mês ("2026-12"); vazio = sem meta. */
  async saveServiceGoal(month: string, amount: number | null) {
    check(await supabaseBrowser().from("service_goals").upsert({ month: `${month}-01`, amount }, { onConflict: "month" }));
    await reloadAdminData();
  },

  async saveRepairService(service: Omit<RepairService, "id"> & { id?: string }) {
    const row = {
      name: service.name.trim(),
      price: service.price,
      warranty_days: service.warrantyDays,
      active: service.active,
      estimated_minutes: service.estimatedMinutes ?? null,
      description: service.description?.trim() || null,
    };
    const sb = supabaseBrowser();
    check(service.id ? await sb.from("repair_services").update(row).eq("id", service.id) : await sb.from("repair_services").insert(row));
    await reloadAdminData();
  },

  async deleteRepairService(id: string) {
    check(await supabaseBrowser().from("repair_services").delete().eq("id", id));
    await reloadAdminData();
  },

  /* Clientes e fornecedores da assistência */
  /** Cria ou corrige a ficha do cliente e devolve o id. As OS antigas continuam com os dados da época. */
  async saveServiceCustomer(c: ServiceCustomerInput) {
    const row = { name: c.name.trim(), phone: c.phone.trim(), doc: c.doc.trim() || null, email: c.email.trim() || null, notes: c.notes.trim() || null };
    const table = supabaseBrowser().from("service_customers");
    const messages = { repeated: "Já existe um cliente com este nome e este telefone." };
    if (c.id) checkUnique(await table.update(row).eq("id", c.id), messages);
    const id = c.id ?? (checkUnique(await table.insert(row).select("id").single(), messages).id as string);
    await reloadAdminData();
    return id;
  },

  /**
   * Exclui a OS em definitivo: some do caixa, das taxas, dos relatórios e da lista; as peças
   * do estoque voltam. `afterDelete` roda antes de recarregar (para sair da tela da OS).
   */
  async deleteServiceOrder(id: string, afterDelete?: () => void) {
    check(await supabaseBrowser().rpc("delete_service_order", { p_id: id }));
    // a OS já saiu do banco: foto que não apagar agora só fica sem uso no armazenamento
    await deleteServicePhotos(id).catch((e) => console.error("Fotos da OS excluída:", e));
    afterDelete?.();
    await reloadAdminData();
  },

  async deleteServiceCustomer(id: string) {
    checkUnique(await supabaseBrowser().from("service_customers").delete().eq("id", id), { inUse: "Este cliente tem OS e não pode ser excluído." });
    await reloadAdminData();
  },

  /** LGPD: apaga as fotos das OS e os dados pessoais do cliente; os valores ficam. */
  async anonymizeServiceCustomer(id: string, serviceOrderIds: string[]) {
    for (const so of serviceOrderIds) await deleteServicePhotos(so);
    check(await supabaseBrowser().rpc("anonymize_service_customer", { p_id: id }));
    await reloadAdminData();
  },

  /** Registra (sem id) ou edita um retorno em garantia. O banco confere a OS e o prazo. */
  async saveServiceReturn({ id, ...r }: Omit<ServiceReturn, "id" | "createdBy" | "stockCost"> & { id?: string; parts?: PartQuantity[] }) {
    const { orderId, returnedOn, problem, part, partCost, partShipping, resolvedOn, parts } = r;
    check(await supabaseBrowser().rpc("save_service_return", { p_id: id ?? null, p_data: { orderId, returnedOn, problem, part, partCost, partShipping, resolvedOn, parts } }));
    await reloadAdminData();
  },

  async deleteServiceReturn(id: string) {
    check(await supabaseBrowser().rpc("delete_service_return", { p_id: id }));
    await reloadAdminData();
  },

  /* Estoque de peças */
  /** Cadastra (sem id) ou edita a peça e devolve o id. Quantidade e custo só valem no cadastro. */
  async saveRepairPart(
    id: string | null,
    input: { name: string; models: string; code: string; category: string; supplier: string; minStock: number; notes: string; active: boolean; quantity?: number; cost?: number },
  ) {
    const saved = check(await supabaseBrowser().rpc("save_repair_part", { p_id: id, p_data: input })) as string;
    await reloadAdminData();
    return saved;
  },

  async deleteRepairPart(id: string) {
    checkUnique(await supabaseBrowser().from("repair_parts").delete().eq("id", id), { inUse: "Esta peça já teve movimento. Em vez de apagar, desative em Editar." });
    await reloadAdminData();
  },

  async addPartEntry(id: string, e: { quantity: number; cost: number; supplier: string; reason: string }) {
    check(await supabaseBrowser().rpc("repair_part_entry", { p_id: id, p_quantity: e.quantity, p_cost: e.cost, p_supplier: e.supplier, p_reason: e.reason }));
    await reloadAdminData();
  },

  async adjustPart(id: string, a: { counted: number; reason: string; cost?: number }) {
    check(await supabaseBrowser().rpc("repair_part_adjust", { p_id: id, p_counted: a.counted, p_reason: a.reason, p_cost: a.cost ?? null }));
    await reloadAdminData();
  },

  /** O fornecedor devolveu o dinheiro (0 = não devolveu nada): entra no caixa uma vez só. */
  async settlePartRefund(id: string, amount: number) {
    check(await supabaseBrowser().rpc("settle_part_refund", { p_id: id, p_amount: amount }));
    await reloadAdminData();
  },

  /** Desfaz o recebimento ou, se ainda aguardava, a devolução. */
  async undoPartRefund(id: string) {
    check(await supabaseBrowser().rpc("undo_part_refund", { p_id: id }));
    await reloadAdminData();
  },

  /* Caderninho da loja */
  async saveProductRequest(r: { id?: string; newId?: string; product: string; quantity: number; customerName: string; customerPhone: string; note: string }) {
    const row = {
      product: r.product.trim(),
      quantity: r.quantity,
      customer_name: r.customerName.trim() || null,
      customer_phone: r.customerPhone.trim() || null,
      note: r.note.trim() || null,
    };
    const table = supabaseBrowser().from("product_requests");
    check(r.id ? await table.update(row).eq("id", r.id) : r.newId ? await table.upsert({ id: r.newId, ...row }) : await table.insert(row));
    await reloadAdminData();
  },

  async markProductRequest(id: string, arrived: boolean) {
    check(await supabaseBrowser().from("product_requests").update({ arrived_at: arrived ? new Date().toISOString() : null }).eq("id", id));
    await reloadAdminData();
  },

  async deleteProductRequest(id: string) {
    check(await supabaseBrowser().from("product_requests").delete().eq("id", id));
    await reloadAdminData();
  },

  /* Orçamentos */
  /** Cria (sem id) ou edita e devolve como ficou. `newId` evita orçamento repetido em clique duplo. */
  async saveQuote(
    id: string | null,
    input: Pick<ServiceQuote, "name" | "phone" | "deviceType" | "brand" | "model" | "serviceId" | "service" | "warrantyDays" | "validDays"> & {
      newId?: string;
      gift: string;
      payment: string;
      note: string;
      options: { quality: string; price: number; description: string }[];
    },
  ) {
    const saved = check(await supabaseBrowser().rpc("save_service_quote", { p_id: id, p_data: input })) as ServiceQuote;
    await reloadAdminData();
    return saved;
  },

  /** Resposta que chegou por mensagem ou no balcão; `option` nulo = recusou. */
  async registerQuoteAnswer(id: string, option: number | null, reason: string) {
    check(await supabaseBrowser().rpc("register_quote_answer", { p_id: id, p_option: option, p_reason: reason }));
    await reloadAdminData();
  },

  async deleteQuote(id: string) {
    check(await supabaseBrowser().rpc("delete_service_quote", { p_id: id }));
    await reloadAdminData();
  },

  /* Contas a pagar */
  /** Cria (sem id) ou edita. `newId` evita conta repetida em clique duplo; `next` muda também as próximas da repetição. */
  async saveBill(
    id: string | null,
    input: {
      description: string;
      category: string;
      amount: number;
      dueDate: string;
      supplier: string;
      method: string;
      notes: string;
      newId?: string;
      repeat?: number;
      paidOn?: string;
      next?: boolean;
    },
  ) {
    check(await supabaseBrowser().rpc("save_service_bill", { p_id: id, p_data: input }));
    await reloadAdminData();
  },

  /** Lança uma saída só no caixa da assistência. */
  async payBill(id: string, p: { paidOn: string; amount: number; method: string }) {
    check(await supabaseBrowser().rpc("pay_service_bill", { p_id: id, p_paid_on: p.paidOn, p_amount: p.amount, p_method: p.method }));
    await reloadAdminData();
  },

  async undoBillPayment(id: string) {
    check(await supabaseBrowser().rpc("undo_service_bill_payment", { p_id: id }));
    await reloadAdminData();
  },

  async deleteBill(id: string, next: boolean) {
    check(await supabaseBrowser().rpc("delete_service_bill", { p_id: id, p_next: next }));
    await reloadAdminData();
  },

  async saveServiceSupplier(s: ServiceSupplierInput) {
    const row = {
      name: s.name.trim(),
      phone: s.phone.trim() || null,
      email: s.email.trim() || null,
      doc: s.doc.trim() || null,
      category: s.category.trim() || null,
      notes: s.notes.trim() || null,
    };
    const table = supabaseBrowser().from("service_suppliers");
    checkUnique(s.id ? await table.update(row).eq("id", s.id) : await table.insert(row), { repeated: "Já existe um fornecedor com este nome." });
    await reloadAdminData();
  },

  async deleteServiceSupplier(id: string) {
    check(await supabaseBrowser().from("service_suppliers").delete().eq("id", id));
    await reloadAdminData();
  },

  /* Financeiro */
  /** Cria ou atualiza uma forma de pagamento (com as taxas de cada opção). */
  async savePaymentMethod(method: Omit<PaymentSetting, "id"> & { id?: string }) {
    const row = {
      name: method.name.trim(),
      kind: method.kind,
      options: method.options,
      // só vai quando a tela mostra a escolha da conta (precisa da migração 0011)
      ...(method.mpAccount !== undefined && { mp_account: method.kind === "cartao" ? method.mpAccount || null : null }),
    };
    const sb = supabaseBrowser();
    check(method.id ? await sb.from("payment_methods").update(row).eq("id", method.id) : await sb.from("payment_methods").insert(row));
    await reloadAdminData();
  },

  /** Conferência da maquininha: liga a venda ao pagamento real (o servidor busca no Mercado Pago). */
  async confirmCardMatch(input: { refKind: "pedido" | "os"; refId: string; line: number; account: string; paymentId: string }) {
    const { error } = await confirmMachineMatch(input);
    if (error) throw new Error(error);
    await reloadAdminData();
  },

  /** Estorno na maquininha: tira do caixa a taxa que o Mercado Pago devolveu. */
  async refundCardFee(account: string, paymentId: string) {
    const { error } = await refundMachineFee(account, paymentId);
    if (error) throw new Error(error);
    await reloadAdminData();
  },

  /** Estorno na maquininha de uma OS: saída do valor devolvido + taxa devolvida, de uma vez. */
  async registerCardReversal(account: string, paymentId: string) {
    const { error } = await registerMachineReversal(account, paymentId);
    if (error) throw new Error(error);
    await reloadAdminData();
  },

  async undoCardMatch(paymentId: string) {
    const { error } = await undoMachineMatch(paymentId);
    if (error) throw new Error(error);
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
        .insert({ type: entry.type, area: entry.area, category: entry.category, description: entry.description, amount: entry.amount, date: entry.date }),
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
    /** Taxa ajustada na mão (o que a maquininha cobrou). Vazio = a cadastrada. */
    fee?: number;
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
          p_fee: sale.fee ?? null,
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
