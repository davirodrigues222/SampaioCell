"use client";

/**
 * Consultas feitas direto no banco, para listas e totais que não podem depender do que
 * está carregado no painel (lib/admin/store.ts carrega só os registros mais recentes).
 */
import { useEffect, useEffectEvent, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { check, errorMessage, toFinance, toReturn, useAdminData } from "./store";
import type { QuoteOption, QuoteState } from "@/lib/quotes";
import type { DayRange } from "./reports";
import type { FinanceArea, FinanceEntry, PartLine, PartRefund, ServiceStatus } from "./types";

/**
 * Busca no banco e busca de novo quando `key` muda ou quando o painel recarrega
 * (depois de cada ação e ao voltar para a aba). `loading` só vale para uma `key` nova.
 */
export function useRemote<T>(key: string, load: () => Promise<T>) {
  const version = useAdminData();
  const [state, setState] = useState<{ key?: string; value?: T; error?: string }>({});
  const run = useEffectEvent(load);

  useEffect(() => {
    let alive = true;
    run().then(
      (value) => alive && setState({ key, value }),
      (e) => alive && setState((p) => ({ key, value: p.key === key ? p.value : undefined, error: errorMessage(e) })),
    );
    return () => {
      alive = false;
    };
  }, [key, version]);

  return { value: state.value, error: state.key === key ? state.error : undefined, loading: state.key !== key };
}

/** Texto da busca depois que a pessoa para de digitar. */
export function useDebounced(text: string) {
  const [value, setValue] = useState(text.trim());
  useEffect(() => {
    const t = setTimeout(() => setValue(text.trim()), 300);
    return () => clearTimeout(t);
  }, [text]);
  return value;
}

/* ---------- Ordens de serviço ---------- */

/** Resumo de uma OS, para as listas. */
export type ServiceOrderSummary = {
  id: string;
  number: number;
  status: ServiceStatus;
  deviceType: "celular" | "tablet";
  device: string;
  customer: string;
  problem: string;
  price: number | null;
  createdAt: string;
  /** Data de abertura escolhida ("2026-12-16"); vazia em OS antiga. */
  openedOn?: string | null;
  dueDate: string | null;
  deliveredAt: string | null;
  /** Previsão vencida e conserto ainda em andamento. */
  late: boolean;
};

export type ServiceDashboardData = {
  open: number;
  awaitingApproval: number;
  awaitingPart: number;
  ready: number;
  late: number;
  receivedToday: number;
  /** Mês atual, pela data de entrega. */
  month: string;
  delivered: number;
  revenue: number;
  profit: number;
  goal: number | null;
  /** Custo dos retornos em garantia do mês (já descontado do lucro). */
  warrantyCost: number;
  /** Retornos em garantia em andamento. */
  openReturns: number;
  /** Peças no estoque mínimo ou abaixo. */
  lowParts: number;
  /** Reembolsos de fornecedor a receber. */
  pendingRefunds: number;
  /** Contas vencidas e as que vencem até daqui a 3 dias. */
  lateBills: number;
  dueBills: number;
  /** Orçamentos autorizados que ainda não viraram OS. */
  authorizedQuotes: number;
  attention: ServiceOrderSummary[];
};

/** O resumo do banco só traz o dia do cadastro: completa com a data de abertura escolhida na OS. */
async function withOpenedOn(items: ServiceOrderSummary[]): Promise<ServiceOrderSummary[]> {
  const ids = items.map((s) => s.id);
  // em partes, para o endereço da consulta não ficar longo demais
  const chunks = Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, (i + 1) * 100));
  const rows = await Promise.all(chunks.map(async (c) => check(await supabaseBrowser().from("service_orders").select("id, opened_on").in("id", c))));
  const days = new Map(rows.flat().map((r) => [r.id as string, r.opened_on as string | null]));
  return items.map((s) => ({ ...s, openedOn: days.get(s.id) }));
}

export async function fetchServiceDashboard() {
  const d = check(await supabaseBrowser().rpc("service_dashboard")) as ServiceDashboardData;
  return { ...d, attention: await withOpenedOn(d.attention) };
}

export type ServiceListFilter = "abertas" | "atrasadas" | "todas" | ServiceStatus;
export type ServiceListSort = "recentes" | "antigas" | "valor";
export type ServiceListQuery = {
  status: ServiceListFilter;
  search: string;
  /** Id do técnico, "sem" (nenhum) ou vazio (todos). */
  technician: string;
  /** O período vale para a data de abertura ou de entrega. */
  base: "abertura" | "entrega";
  /** "2026", "2026-12", "2026-12-16" ou vazio. */
  period: string;
  sort: ServiceListSort;
  limit: number;
};

export type ServiceListResult = {
  total: number;
  late: number;
  byStatus: Partial<Record<ServiceStatus, number>>;
  items: ServiceOrderSummary[];
};

/** "2026-12" → primeiro e último dia do mês (vale também para ano e dia). */
export function periodRange(period: string): { from: string; to: string } | undefined {
  const [y, m, d] = period.split("-");
  if (!/^\d{4}$/.test(y)) return undefined;
  if (!m) return { from: `${y}-01-01`, to: `${y}-12-31` };
  if (d) return { from: period, to: period };
  const last = new Date(Date.UTC(Number(y), Number(m), 0)).getUTCDate();
  return { from: `${y}-${m}-01`, to: `${y}-${m}-${last}` };
}

export async function fetchServiceList(q: ServiceListQuery) {
  const range = periodRange(q.period);
  const result = check(
    await supabaseBrowser().rpc("service_order_list", {
      p_status: q.status,
      p_search: q.search || null,
      p_technician: q.technician || null,
      p_base: q.base,
      p_from: range?.from ?? null,
      p_to: range?.to ?? null,
      p_sort: q.sort,
      p_limit: q.limit,
    }),
  ) as ServiceListResult;
  return { ...result, items: await withOpenedOn(result.items) };
}

/** Quantas OS existem, sem nenhum filtro. */
export async function fetchServiceCount() {
  const { count, error } = await supabaseBrowser().from("service_orders").select("id", { count: "exact", head: true });
  if (error) throw error;
  return count ?? 0;
}

/* ---------- Garantias ---------- */

export type WarrantyFilter = "vigentes" | "a-vencer" | "vencidas" | "retorno" | "todas";
export type WarrantySummary = ServiceOrderSummary & {
  warrantyDays: number | null;
  /** Último dia da garantia ("2026-12-16"). */
  endsOn: string;
  /** 0 = hoje é o último dia; negativo = vencida. */
  daysLeft: number;
  returns: number;
  openReturns: number;
  returnsCost: number;
};

export async function fetchWarranties(q: { filter: WarrantyFilter; search: string; limit: number }) {
  return check(await supabaseBrowser().rpc("service_warranty_list", { p_filter: q.filter, p_search: q.search || null, p_limit: q.limit })) as {
    total: number;
    counts: Record<WarrantyFilter, number>;
    items: WarrantySummary[];
  };
}

/** Retornos em garantia de uma OS, do mais recente para o mais antigo. */
export async function fetchReturns(orderId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) return [];
  return check(
    await supabaseBrowser().from("service_returns").select("*").eq("service_order_id", orderId).order("returned_on", { ascending: false }).order("created_at", { ascending: false }),
  ).map(toReturn);
}

/* ---------- Estoque de peças ---------- */

export type PartFilter = "todas" | "repor" | "baixo" | "zeradas" | "inativas";
export type PartSort = "nome" | "quantidade" | "valor";
export type PartSummary = {
  id: string;
  name: string;
  models: string | null;
  code: string | null;
  category: string | null;
  quantity: number;
  minStock: number;
  /** Custo médio de uma unidade. */
  cost: number;
  active: boolean;
};

export async function fetchParts(q: { filter: PartFilter; search: string; category: string; sort: PartSort; limit: number }) {
  return check(
    await supabaseBrowser().rpc("repair_part_list", { p_filter: q.filter, p_search: q.search || null, p_category: q.category || null, p_sort: q.sort, p_limit: q.limit }),
  ) as { total: number; stats: { registered: number; low: number; out: number; value: number }; categories: string[]; items: PartSummary[] };
}

export type PartMove = {
  id: number;
  at: string;
  by: string;
  kind: "entrada" | "ajuste" | "os" | "devolucao";
  delta: number;
  /** Saldo depois do movimento. */
  balance: number;
  unitCost: number;
  reason: string | null;
  supplier: string | null;
  orderId: string | null;
  orderNumber: number | null;
};
export type PartRecord = PartSummary & { notes: string | null; supplier: string | null; totalMoves: number; moves: PartMove[] };

/** Peça com os movimentos mais recentes; `null` se não existe. */
export async function fetchPart(id: string, limit: number) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  return check(await supabaseBrowser().rpc("repair_part_record", { p_id: id, p_limit: limit })) as PartRecord | null;
}

/** Peças do estoque de uma OS (`returnId` = usadas num retorno) e as devolvidas ao fornecedor. */
export async function fetchOrderStock(orderId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) return { parts: [], refunds: [] };
  const raw = check(await supabaseBrowser().rpc("service_order_stock", { p_order: orderId })) as {
    parts: (Omit<PartLine, "max"> & { returnId: string | null; available: number })[];
    refunds: PartRefund[];
  };
  return { parts: raw.parts.map(({ available, ...l }) => ({ ...l, max: available + l.quantity })), refunds: raw.refunds };
}

export type OrderStock = Awaited<ReturnType<typeof fetchOrderStock>>;

export type RefundFilter = "aguardando" | "recebidas" | "todas";

export async function fetchPartRefunds(q: { filter: RefundFilter; search: string; limit: number }) {
  return check(await supabaseBrowser().rpc("part_refund_list", { p_filter: q.filter, p_search: q.search || null, p_limit: q.limit })) as {
    total: number;
    counts: Record<RefundFilter, number>;
    /** Soma do que falta receber. */
    pending: number;
    items: (PartRefund & { number: number; device: string })[];
  };
}

/* ---------- Caderninho da loja ---------- */

/** Produto que um cliente pediu e não tinha na loja. */
export type ProductRequest = {
  id: string;
  createdAt: string;
  createdBy: string;
  product: string;
  quantity: number;
  customerName: string | null;
  customerPhone: string | null;
  note: string | null;
  /** Vazio = ainda falta trazer. */
  arrivedAt: string | null;
};

/** O que falta trazer vem primeiro; depois, o que chegou por último. */
export async function fetchProductRequests(): Promise<ProductRequest[]> {
  const rows = check(
    await supabaseBrowser().from("product_requests").select("*").order("arrived_at", { ascending: false, nullsFirst: true }).order("created_at", { ascending: false }).limit(1000),
  );
  return rows.map((r) => ({
    id: r.id,
    createdAt: r.created_at,
    createdBy: r.created_by,
    product: r.product,
    quantity: r.quantity,
    customerName: r.customer_name,
    customerPhone: r.customer_phone,
    note: r.note,
    arrivedAt: r.arrived_at,
  }));
}

/* ---------- Orçamentos ---------- */

export type QuoteFilter = "todos" | QuoteState;
export type ServiceQuote = {
  id: string;
  createdAt: string;
  createdBy: string;
  /** Código do link do cliente. */
  token: string;
  state: QuoteState;
  name: string;
  phone: string;
  deviceType: "celular" | "tablet";
  brand: string;
  model: string;
  serviceId: string | null;
  service: string;
  warrantyDays: number;
  gift: string | null;
  payment: string | null;
  note: string | null;
  options: QuoteOption[];
  validDays: number | null;
  validUntil: string | null;
  linkExpiresAt: string;
  /** Posição da opção autorizada. */
  chosen: number | null;
  refuseReason: string | null;
  answeredAt: string | null;
  /** "cliente" (pelo link) ou quem da equipe registrou. */
  answeredBy: string | null;
  orderId: string | null;
  orderNumber: number | null;
  /** Dados pessoais apagados. */
  erased: boolean;
};

export async function fetchQuotes(q: { filter: QuoteFilter; search: string; limit: number }) {
  return check(await supabaseBrowser().rpc("service_quote_list", { p_filter: q.filter, p_search: q.search || null, p_limit: q.limit })) as {
    total: number;
    counts: Record<QuoteFilter, number>;
    items: ServiceQuote[];
  };
}

export async function fetchQuote(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  return check(await supabaseBrowser().rpc("service_quote_record", { p_id: id })) as ServiceQuote | null;
}

/* ---------- Contas a pagar ---------- */

export type BillFilter = "pagar" | "vencidas" | "pagas" | "todas";
export type ServiceBill = {
  id: string;
  description: string;
  category: string;
  amount: number;
  /** "2026-12-16" */
  dueDate: string;
  supplier: string | null;
  method: string | null;
  notes: string | null;
  /** Vazio = a pagar. */
  paidOn: string | null;
  paidAmount: number | null;
  /** Conta repetida: 2 de 12. */
  seriesPos: number | null;
  seriesTotal: number | null;
  late: boolean;
};

/** `month` ("2026-12") é o do vencimento; vazio = todos. */
export async function fetchBills(q: { filter: BillFilter; month: string; search: string; limit: number }) {
  return check(await supabaseBrowser().rpc("service_bill_list", { p_filter: q.filter, p_month: q.month || null, p_search: q.search || null, p_limit: q.limit })) as {
    total: number;
    counts: Record<BillFilter, number>;
    /** Em aberto, vencidas, que vencem em 7 dias e pagas (R$). */
    sums: { open: number; late: number; week: number; paid: number };
    items: ServiceBill[];
  };
}

/* ---------- Relatórios ---------- */

export type ReportTotals = Record<
  "orders" | "revenue" | "fees" | "reversals" | "net" | "parts" | "warranty" | "profit" | "losses" | "expenses" | "result",
  number
>;
export type ReportGroup = { name: string | null; count: number; revenue: number; profit: number };
export type ServiceReport = {
  current: ReportTotals;
  previous: ReportTotals;
  expenses: { name: string; total: number }[];
  /** No caixa, mas fora do lucro. */
  partsBought: number;
  otherIncome: number;
  payments: { name: string | null; count: number; revenue: number; fees: number }[];
  services: ReportGroup[];
  models: ReportGroup[];
  technicians: ReportGroup[];
};

export async function fetchReport(current: DayRange, previous: DayRange) {
  return check(
    await supabaseBrowser().rpc("service_report", { p_from: current.from, p_to: current.to, p_prev_from: previous.from, p_prev_to: previous.to }),
  ) as ServiceReport;
}

export type ReportOrderSort = "recentes" | "lucro" | "prejuizo";
export type ReportOrder = {
  id: string;
  number: number;
  deliveredOn: string;
  customer: string;
  device: string;
  service: string | null;
  technician: string | null;
  payment: string | null;
  revenue: number;
  fees: number;
  reversals: number;
  parts: number;
  profit: number;
};

/** `limit` nulo = todas, para exportar. */
export async function fetchReportOrders(q: DayRange & { search: string; sort: ReportOrderSort; limit: number | null }) {
  return check(
    await supabaseBrowser().rpc("service_report_orders", { p_from: q.from, p_to: q.to, p_search: q.search || null, p_sort: q.sort, p_limit: q.limit }),
  ) as { total: number; items: ReportOrder[] };
}

/* ---------- Clientes, serviços e fornecedores ---------- */

export type CustomerFilter = "todos" | "abertas" | "sem-os";
export type CustomerSort = "recentes" | "nome" | "gasto";
export type CustomerSummary = {
  id: string;
  name: string;
  phone: string;
  doc: string | null;
  orders: number;
  open: number;
  spent: number;
  /** Última abertura ou entrega de OS ("2026-12-16"). */
  lastVisit: string | null;
};

export async function fetchCustomers(q: { filter: CustomerFilter; search: string; sort: CustomerSort; limit: number }) {
  return check(
    await supabaseBrowser().rpc("service_customer_list", { p_filter: q.filter, p_search: q.search || null, p_sort: q.sort, p_limit: q.limit }),
  ) as { total: number; counts: Record<CustomerFilter, number>; items: CustomerSummary[] };
}

export type CustomerOrder = ServiceOrderSummary & { imei: string | null; warrantyDays: number | null; openedOn: string };
export type CustomerRecord = {
  id: string;
  name: string;
  phone: string;
  doc: string | null;
  email: string | null;
  notes: string | null;
  createdAt: string;
  /** Dados pessoais apagados (LGPD). */
  anonymizedAt: string | null;
  spent: number;
  orders: CustomerOrder[];
};

/** Ficha do cliente com todas as OS; `null` se não existe. */
export async function fetchCustomer(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  return check(await supabaseBrowser().rpc("service_customer_record", { p_id: id })) as CustomerRecord | null;
}

/** Em quantas OS cada serviço e cada fornecedor aparece, pelo id. */
export async function fetchCatalogUsage() {
  return check(await supabaseBrowser().rpc("service_catalog_usage")) as { services: Record<string, number>; suppliers: Record<string, number> };
}

/* ---------- Caixa ---------- */

const PAGE = 1000;

/** Todos os lançamentos de um caixa no mês ("2026-12"), do mais novo para o mais antigo. */
export async function fetchFinanceMonth(area: FinanceArea, month: string): Promise<FinanceEntry[]> {
  const [y, m] = month.split("-").map(Number);
  const next = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
  const all: FinanceEntry[] = [];
  // o Supabase devolve no máximo 1000 linhas por vez
  for (let from = 0; ; from += PAGE) {
    const rows = check(
      await supabaseBrowser()
        .from("finance_entries")
        .select("*")
        .eq("area", area)
        .gte("date", `${month}-01T00:00:00-03:00`)
        .lt("date", `${next}T00:00:00-03:00`)
        .order("date", { ascending: false })
        .order("id")
        .range(from, from + PAGE - 1),
    );
    all.push(...rows.map(toFinance));
    if (rows.length < PAGE) return all;
  }
}
