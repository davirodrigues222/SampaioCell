"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronDown, Plus, Wrench } from "lucide-react";
import { formatPrice } from "@/lib/format";
import { dayKey, formatDay, formatMonth, monthKey } from "@/lib/admin/format";
import { openServiceStatuses, serviceStatus } from "@/lib/admin/labels";
import {
  fetchServiceCount,
  fetchServiceList,
  useDebounced,
  useRemote,
  type ServiceListFilter,
  type ServiceListResult,
  type ServiceListSort,
  type ServiceOrderSummary,
} from "@/lib/admin/queries";
import { useAdminData } from "@/lib/admin/store";
import type { ServiceStatus } from "@/lib/admin/types";
import { SearchBox } from "./orders";
import { AdminLoading, Badge, Card, EmptyState, ListFooter, LoadFailed, PageTitle, btn, inputClass } from "./ui";

/* ---------- Uma OS ---------- */

const openedDay = (s: ServiceOrderSummary) => formatDay(s.openedOn ?? dayKey(s.createdAt));

function LateNotice({ so: s }: { so: ServiceOrderSummary }) {
  return s.late && s.dueDate ? <span className="font-semibold text-red-700 dark:text-red-300">Atrasada: era para {formatDay(s.dueDate)}</span> : null;
}

/** Uma OS numa lista (também no painel e na ficha do cliente). */
export function ServiceOrderRow({ so: s }: { so: ServiceOrderSummary }) {
  return (
    <li>
      <Link href={`/admin/os/${s.id}`} className="block px-4 py-3 hover:bg-text/3 active:bg-text/5 md:px-5">
        <span className="flex items-center gap-2">
          <span className="font-mono text-sm font-bold text-accent-2">#{s.number}</span>
          <Badge tone={serviceStatus[s.status].tone}>{serviceStatus[s.status].label}</Badge>
        </span>
        {/* nome comprido encurta primeiro, para o aparelho continuar aparecendo */}
        <span className="mt-1.5 flex gap-1.5">
          <span className="truncate font-semibold">{s.customer}</span>
          <span className="max-w-[60%] shrink-0 truncate text-muted">• {s.device}</span>
        </span>
        <span className="block truncate text-sm text-muted">{s.problem}</span>
        <span className="mt-1.5 flex items-end justify-between gap-3 text-sm">
          <span className="flex min-w-0 flex-wrap gap-x-2 text-muted">
            <span className="tabular-nums">{openedDay(s)}</span>
            <LateNotice so={s} />
          </span>
          <span className={`shrink-0 tabular-nums ${s.price !== null ? "font-bold" : "text-muted"}`}>{s.price !== null ? formatPrice(s.price) : "Sem valor"}</span>
        </span>
      </Link>
    </li>
  );
}

const cell = "px-3 py-3.5 align-top first:pl-5 last:pr-5";
const headCell = "px-3 py-3 font-semibold first:pl-5 last:pr-5";

/** A lista no computador. */
function ServiceOrderTable({ items }: { items: ServiceOrderSummary[] }) {
  const router = useRouter();
  return (
    <table className="w-full table-fixed text-left text-sm">
      <thead className="border-b border-line text-xs text-muted">
        <tr>
          <th scope="col" className={`${headCell} w-[13%]`}>Ordem</th>
          <th scope="col" className={headCell}>Cliente</th>
          <th scope="col" className={`${headCell} w-[26%]`}>Aparelho</th>
          <th scope="col" className={`${headCell} w-[24%]`}>Status</th>
          <th scope="col" className={`${headCell} w-[14%] text-right`}>Valor</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-line">
        {items.map((s) => (
          <tr
            key={s.id}
            className="cursor-pointer hover:bg-text/3"
            onClick={(e) => {
              // o número já é um link (teclado e nova aba); a linha inteira também abre
              if ((e.target as HTMLElement).closest("a") || window.getSelection()?.toString()) return;
              if (e.ctrlKey || e.metaKey) window.open(`/admin/os/${s.id}`, "_blank", "noopener");
              else router.push(`/admin/os/${s.id}`);
            }}
          >
            <td className={cell}>
              <Link href={`/admin/os/${s.id}`} className="font-mono font-bold text-accent-2 hover:underline">#{s.number}</Link>
              <p className="mt-0.5 text-xs text-muted tabular-nums">{openedDay(s)}</p>
            </td>
            <td className={cell}>
              <p className="truncate font-semibold">{s.customer}</p>
            </td>
            <td className={cell}>
              <p className="truncate font-medium">{s.device}</p>
              <p className="mt-0.5 truncate text-xs text-muted">{s.problem}</p>
            </td>
            <td className={cell}>
              <Badge tone={serviceStatus[s.status].tone}>{serviceStatus[s.status].label}</Badge>
              <p className="mt-1 text-xs empty:hidden"><LateNotice so={s} /></p>
            </td>
            <td className={`${cell} text-right tabular-nums ${s.price !== null ? "font-bold" : "text-muted"}`}>{s.price !== null ? formatPrice(s.price) : "Sem valor"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/* ---------- Filtros ---------- */

const PAGE = 40;

const filters: { value: ServiceListFilter; label: string }[] = [
  { value: "todas", label: "Todos os status" },
  { value: "abertas", label: "Em aberto" },
  { value: "atrasadas", label: "Atrasadas" },
  { value: "recebido", label: "Recebidas" },
  { value: "em-analise", label: "Em análise" },
  { value: "aguardando-aprovacao", label: "Aguardando aprovação" },
  { value: "aguardando-peca", label: "Aguardando peça" },
  { value: "em-reparo", label: "Em reparo" },
  { value: "pronto", label: "Prontas" },
  { value: "entregue", label: "Entregues" },
  { value: "sem-conserto", label: "Sem conserto" },
  { value: "cancelado", label: "Canceladas" },
];

function countOf(f: ServiceListFilter, r?: ServiceListResult) {
  if (!r) return undefined;
  if (f === "atrasadas") return r.late;
  const statuses = f === "todas" ? (Object.keys(r.byStatus) as ServiceStatus[]) : f === "abertas" ? openServiceStatuses : [f];
  return statuses.reduce((n, s) => n + (r.byStatus[s] ?? 0), 0);
}

type DateBase = "abertura" | "entrega";
type PeriodKind = "" | "dia" | "mes" | "ano";

const kindOf = (period: string): PeriodKind => (period ? ((["ano", "mes", "dia"] as const)[period.split("-").length - 1] ?? "") : "");
const months = Array.from({ length: 12 }, (_, i) => {
  const key = String(i + 1).padStart(2, "0");
  return { key, label: formatMonth(`2026-${key}`).split(" ")[0] };
});

type ListState = { status: ServiceListFilter; period: string; base: DateBase; technician: string; sort: ServiceListSort; text: string; limit: number };
const initialState: ListState = { status: "todas", period: "", base: "abertura", technician: "", sort: "recentes", text: "", limit: PAGE };

/** Endereço do "voltar" da tela da OS: abre a lista com os filtros que ela tinha. */
export const serviceListReturn = "/admin/os?voltar=1";
const SAVED = "os-filtros";

function savedState(): ListState {
  try {
    return { ...initialState, ...JSON.parse(sessionStorage.getItem(SAVED) ?? "{}") };
  } catch {
    return initialState;
  }
}

function stateFrom(params: URLSearchParams): ListState {
  if (params.has("voltar")) return savedState();
  const period = params.get("periodo") ?? "";
  return {
    ...initialState,
    status: filters.find((f) => f.value === params.get("status"))?.value ?? "todas",
    period: /^\d{4}(-(0[1-9]|1[0-2])(-\d{2})?)?$/.test(period) ? period : "",
    base: params.get("data") === "entrega" ? "entrega" : "abertura",
  };
}

const plural = (n: number) => `${n} ${n === 1 ? "ordem" : "ordens"}`;

/** Lista de OS. Abrir por um link começa com os filtros dele; "voltar" mantém como estava. */
export function ServiceOrdersList() {
  const router = useRouter();
  // o bfcacheId não muda quando só os filtros do endereço mudam: eles entram na chave
  return <FilteredList key={`${router.bfcacheId}?${useSearchParams()}`} />;
}

function FilteredList() {
  const params = useSearchParams();
  const data = useAdminData();
  const [state, setState] = useState(() => stateFrom(params));
  const search = useDebounced(state.text);

  useEffect(() => {
    try {
      sessionStorage.setItem(SAVED, JSON.stringify(state));
    } catch {
      // navegador sem armazenamento: "voltar" abre a lista completa
    }
  }, [state]);

  const { status, technician, base, period, sort, limit } = state;
  const query = { status, search, technician, base, period, sort, limit };
  const { value: result, error, loading } = useRemote(JSON.stringify(query), () => fetchServiceList(query));
  const filtered = status !== "todas" || !!period || !!technician || !!state.text.trim();
  // com filtro, o banco só devolve o total filtrado: busca o total geral à parte
  const { value: everything } = useRemote(filtered ? "com-filtro" : "sem-filtro", async () => (filtered ? fetchServiceCount() : undefined));
  if (!data) return <AdminLoading />;

  /** Mudou um filtro: volta para o começo da lista. */
  const change = (patch: Partial<ListState>) => setState((s) => ({ ...s, limit: PAGE, ...patch }));
  const clear = () => setState((s) => ({ ...initialState, sort: s.sort }));

  return (
    <>
      <PageTitle
        title="Ordens de serviço"
        description="Aparelhos na assistência. O status aparece para o cliente na consulta do site."
        actions={
          <Link href="/admin/os/nova" className={btn.primary}>
            <Plus className="size-4" aria-hidden /> Nova OS
          </Link>
        }
      />

      <section aria-label="Filtros" className="mb-4 grid grid-cols-2 gap-2.5 rounded-2xl border border-line bg-card p-4 shadow-soft md:grid-cols-4 md:gap-3 md:p-5">
        <div className="col-span-full">
          <SearchBox value={state.text} onChange={(text) => change({ text })} placeholder="Buscar por nº, cliente, telefone ou aparelho" />
        </div>
        <PeriodFilter period={period} onPeriod={(p) => change({ period: p })} base={base} onBase={(b) => change({ base: b })}>
          <Select label="Status" value={status} onChange={(v) => change({ status: v as ServiceListFilter })}>
            {filters.map((f) => {
              const count = countOf(f.value, result);
              return <option key={f.value} value={f.value}>{count === undefined ? f.label : `${f.label} (${count})`}</option>;
            })}
          </Select>
        </PeriodFilter>
        <Select label="Ordenar" value={sort} onChange={(v) => change({ sort: v as ServiceListSort })} className="max-md:col-span-2">
          <option value="recentes">Mais recentes primeiro</option>
          <option value="antigas">Mais antigas primeiro</option>
          <option value="valor">Maior valor primeiro</option>
        </Select>
        <Select label="Técnico" value={technician} onChange={(v) => change({ technician: v })} className="max-md:col-span-2">
          <option value="">Todos os técnicos</option>
          {data.staff.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
          <option value="sem">Sem técnico</option>
        </Select>
        <div className="order-last col-span-full flex min-h-8 items-center justify-between gap-3 text-sm text-muted">
          <span className="flex items-center gap-2" role="status">
            <span aria-hidden className="size-1.5 rounded-full bg-brand-blue" />
            {!result ? (error ? "" : "Buscando…") : filtered && everything !== undefined ? `${result.total} de ${plural(everything)}` : plural(result.total)}
          </span>
          {filtered && (
            <button type="button" onClick={clear} className="pressable -my-1.5 -mr-2 inline-flex min-h-11 items-center rounded-full px-2 font-semibold text-accent-2 hover:underline">
              Limpar filtros
            </button>
          )}
        </div>
      </section>

      {error && <LoadFailed message={error} className="mb-4" />}
      {(result || !error) && (
        <Card className="overflow-hidden">
          {!result ? (
            <p className="px-4 py-10 text-center text-sm text-muted" aria-busy="true">Buscando as OS…</p>
          ) : result.items.length ? (
            <>
              <div className={loading ? "opacity-60" : ""} aria-busy={loading}>
                <ul className="divide-y divide-line md:hidden">
                  {result.items.map((s) => (
                    <ServiceOrderRow key={s.id} so={s} />
                  ))}
                </ul>
                <div className="max-md:hidden">
                  <ServiceOrderTable items={result.items} />
                </div>
              </div>
              <ListFooter shown={result.items.length} total={result.total} loading={loading} onMore={() => setState((s) => ({ ...s, limit: s.limit + PAGE }))} />
            </>
          ) : filtered ? (
            <EmptyState icon={Wrench} title="Nenhuma OS encontrada" text="Mude os filtros ou a busca." />
          ) : (
            <EmptyState icon={Wrench} title="Nenhuma OS ainda" text="Use o botão Nova OS para abrir a primeira." />
          )}
        </Card>
      )}
    </>
  );
}

function Select({ label, value, onChange, className = "", children }: { label: string; value: string; onChange: (v: string) => void; className?: string; children: React.ReactNode }) {
  return (
    <div className={`relative min-w-0 ${className}`}>
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={`${inputClass} appearance-none truncate pr-7! pl-3! md:pr-10! md:pl-4!`}>
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted" aria-hidden />
    </div>
  );
}

/** Dia, mês ou ano; pela data de abertura ou de entrega. `children` fica ao lado do seletor de datas. */
function PeriodFilter({
  period,
  onPeriod,
  base,
  onBase,
  children,
}: {
  period: string;
  onPeriod: (p: string) => void;
  base: DateBase;
  onBase: (b: DateBase) => void;
  children: React.ReactNode;
}) {
  const kind = kindOf(period);
  const today = dayKey(new Date());
  const thisYear = Number(today.slice(0, 4));
  const [year, month] = period.split("-");
  const years = [...new Set([...Array.from({ length: 6 }, (_, i) => String(thisYear - i)), ...(year ? [year] : [])])].sort().reverse();

  return (
    <>
      <Select
        label="Período"
        value={kind}
        onChange={(k) => onPeriod(k === "dia" ? today : k === "mes" ? monthKey(new Date()) : k === "ano" ? String(thisYear) : "")}
      >
        <option value="">Todas as datas</option>
        <option value="dia">Por dia</option>
        <option value="mes">Por mês</option>
        <option value="ano">Por ano</option>
      </Select>
      {children}
      {/* no computador, os campos do período ficam na linha de baixo */}
      {kind === "dia" && (
        <input type="date" aria-label="Dia" value={period} onChange={(e) => e.target.value && onPeriod(e.target.value)} className={`${inputClass} min-w-0 md:order-1`} />
      )}
      {kind === "mes" && (
        <Select label="Mês" value={month} onChange={(m) => onPeriod(`${year}-${m}`)} className="md:order-1">
          {months.map((m) => (
            <option key={m.key} value={m.key}>{m.label}</option>
          ))}
        </Select>
      )}
      {(kind === "mes" || kind === "ano") && (
        <Select label="Ano" value={year} onChange={(y) => onPeriod(kind === "mes" ? `${y}-${month}` : y)} className="md:order-1">
          {years.map((y) => (
            <option key={y}>{y}</option>
          ))}
        </Select>
      )}
      {kind && (
        <Select label="Contar pela data de" value={base} onChange={(b) => onBase(b as DateBase)} className={`md:order-1 ${kind === "mes" ? "max-md:col-span-2" : ""}`}>
          <option value="abertura">Pela abertura</option>
          <option value="entrega">Pela entrega</option>
        </Select>
      )}
    </>
  );
}
