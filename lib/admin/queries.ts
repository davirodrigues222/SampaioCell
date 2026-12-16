"use client";

/**
 * Consultas feitas direto no banco, para listas e totais que não podem depender do que
 * está carregado no painel (lib/admin/store.ts carrega só os registros mais recentes).
 */
import { useEffect, useEffectEvent, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { check, errorMessage, toFinance, useAdminData } from "./store";
import type { FinanceArea, FinanceEntry, ServiceStatus } from "./types";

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
      (e) => alive && setState((p) => ({ key, value: p.key === key ? p.value : undefined, error: friendly(e) })),
    );
    return () => {
      alive = false;
    };
  }, [key, version]);

  return { value: state.value, error: state.key === key ? state.error : undefined, loading: state.key !== key };
}

/** Função que ainda não existe no banco = falta rodar a migração. */
function friendly(e: unknown) {
  const code = e && typeof e === "object" && "code" in e ? e.code : "";
  if (code === "PGRST202" || code === "PGRST205") return "Falta atualizar o banco: rode a migração 0016_painel_assistencia.sql no Supabase.";
  return errorMessage(e);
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
  attention: ServiceOrderSummary[];
};

export async function fetchServiceDashboard() {
  return check(await supabaseBrowser().rpc("service_dashboard")) as ServiceDashboardData;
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
  return check(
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
