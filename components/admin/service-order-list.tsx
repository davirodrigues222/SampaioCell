"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Plus, SlidersHorizontal, Smartphone, Tablet, Wrench } from "lucide-react";
import { formatPrice } from "@/lib/format";
import { dayKey, formatDay, formatMonth, formatRelative, monthKey } from "@/lib/admin/format";
import { openServiceStatuses, serviceStatus } from "@/lib/admin/labels";
import {
  fetchServiceList,
  useRemote,
  type ServiceListFilter,
  type ServiceListResult,
  type ServiceListSort,
  type ServiceOrderSummary,
} from "@/lib/admin/queries";
import { useAdminData } from "@/lib/admin/store";
import type { ServiceStatus } from "@/lib/admin/types";
import { SearchBox } from "./orders";
import { AdminLoading, Badge, Card, EmptyState, Field, FilterPills, LoadFailed, PageTitle, btn, inputClass } from "./ui";

/** Uma OS numa lista. */
export function ServiceOrderRow({ so: s }: { so: ServiceOrderSummary }) {
  return (
    <li>
      <Link href={`/admin/os/${s.id}`} className="flex min-h-18 items-center gap-3 px-4 py-3 hover:bg-text/3 md:px-5">
        <span className="hidden size-10 shrink-0 items-center justify-center rounded-full bg-text/6 text-muted sm:inline-flex">
          {s.deviceType === "tablet" ? <Tablet className="size-5" aria-hidden /> : <Smartphone className="size-5" aria-hidden />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">
            <span className="text-muted tabular-nums">#{s.number}</span> {s.device}
          </p>
          <p className="truncate text-sm text-muted">
            {s.customer} · {s.problem}
          </p>
          <p className="truncate text-xs text-muted">
            {s.late && s.dueDate ? (
              <span className="font-semibold text-red-700 dark:text-red-300">Atrasada: era para {formatDay(s.dueDate)}</span>
            ) : (
              formatRelative(s.createdAt)
            )}
            {s.price !== null && <span className="tabular-nums"> · {formatPrice(s.price)}</span>}
          </p>
          {/* no celular o status fica embaixo, para não espremer o texto */}
          <div className="mt-1.5 sm:hidden">
            <Badge tone={serviceStatus[s.status].tone}>{serviceStatus[s.status].label}</Badge>
          </div>
        </div>
        <span className="max-sm:hidden">
          <Badge tone={serviceStatus[s.status].tone}>{serviceStatus[s.status].label}</Badge>
        </span>
      </Link>
    </li>
  );
}

const PAGE = 40;

const filters: { value: ServiceListFilter; label: string }[] = [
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
  { value: "todas", label: "Todas" },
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

/** Lista de OS. Abrir por um link começa com os filtros dele; "voltar" mantém como estava. */
export function ServiceOrdersList() {
  const router = useRouter();
  // o bfcacheId não muda quando só os filtros do endereço mudam: eles entram na chave
  return <FilteredList key={`${router.bfcacheId}?${useSearchParams()}`} />;
}

function FilteredList() {
  const params = useSearchParams();
  const data = useAdminData();
  const [status, setStatus] = useState<ServiceListFilter>(() => filters.find((f) => f.value === params.get("status"))?.value ?? "abertas");
  const [period, setPeriod] = useState(() => {
    const p = params.get("periodo") ?? "";
    return /^\d{4}(-(0[1-9]|1[0-2])(-\d{2})?)?$/.test(p) ? p : "";
  });
  const [base, setBase] = useState<DateBase>(() => (params.get("data") === "entrega" ? "entrega" : "abertura"));
  const [technician, setTechnician] = useState("");
  const [sort, setSort] = useState<ServiceListSort>("recentes");
  const [text, setText] = useState("");
  const [search, setSearch] = useState("");
  const [showFilters, setShowFilters] = useState(() => !!params.get("periodo"));
  const [limit, setLimit] = useState(PAGE);

  // aberta por um cartão do painel: mostra o filtro escolhido, mesmo no fim da fila
  const pills = useRef<HTMLDivElement>(null);
  const loaded = !!data;
  useEffect(() => {
    if (loaded) pills.current?.querySelector("[aria-pressed=true]")?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [loaded]);

  // espera parar de digitar para buscar no banco
  useEffect(() => {
    const t = setTimeout(() => setSearch(text.trim()), 300);
    return () => clearTimeout(t);
  }, [text]);

  const query = { status, search, technician, base, period, sort, limit };
  const { value: result, error, loading } = useRemote(JSON.stringify(query), () => fetchServiceList(query));
  if (!data) return <AdminLoading />;

  /** Mudou um filtro: volta para o começo da lista. */
  const change =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setLimit(PAGE);
    };
  const active = (period ? 1 : 0) + (technician ? 1 : 0) + (sort !== "recentes" ? 1 : 0);
  const clear = () => {
    setPeriod("");
    setBase("abertura");
    setTechnician("");
    setSort("recentes");
    setLimit(PAGE);
  };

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
      <div className="mb-4 space-y-3">
        <div className="flex gap-2">
          <div className="min-w-0 flex-1">
            <SearchBox value={text} onChange={change(setText)} placeholder="Buscar por nº, cliente, telefone ou aparelho" />
          </div>
          <button
            type="button"
            onClick={() => setShowFilters((o) => !o)}
            aria-expanded={showFilters}
            aria-controls="os-filtros"
            className={`${btn.secondary} min-h-12! shrink-0 px-4!`}
          >
            <SlidersHorizontal className="size-4" aria-hidden />
            <span className="max-sm:sr-only">Filtros</span>
            {active > 0 && (
              <span className="rounded-full bg-brand-orange px-2 text-xs leading-5 font-bold text-black tabular-nums">
                {active}
                <span className="sr-only"> em uso</span>
              </span>
            )}
          </button>
        </div>

        {showFilters && (
          <div id="os-filtros" className="grid grid-cols-2 items-end gap-3 rounded-2xl border border-line bg-card p-4 shadow-soft sm:gap-4 lg:grid-cols-3">
            <PeriodFilter period={period} onPeriod={change(setPeriod)} base={base} onBase={change(setBase)} />
            <Field label="Técnico">
              <select value={technician} onChange={(e) => change(setTechnician)(e.target.value)} className={inputClass}>
                <option value="">Todos</option>
                {data.staff.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
                <option value="sem">Sem técnico</option>
              </select>
            </Field>
            <Field label="Ordem">
              <select value={sort} onChange={(e) => change(setSort)(e.target.value as ServiceListSort)} className={inputClass}>
                <option value="recentes">Recentes</option>
                <option value="antigas">Antigas</option>
                <option value="valor">Maior valor</option>
              </select>
            </Field>
            {active > 0 && (
              <button type="button" onClick={clear} className={`${btn.ghost} self-end justify-self-start`}>
                Limpar filtros
              </button>
            )}
          </div>
        )}

        <div ref={pills}>
          <FilterPills
            label="Filtrar ordens de serviço"
            options={filters.map((f) => ({ ...f, count: countOf(f.value, result) }))}
            value={status}
            onChange={change(setStatus)}
          />
        </div>
      </div>

      {error && <LoadFailed message={error} className="mb-4" />}
      {(result || !error) && (
        <Card>
          {!result ? (
            <p className="px-4 py-10 text-center text-sm text-muted" aria-busy="true">Buscando as OS…</p>
          ) : result.items.length ? (
            <>
              <ul className={`divide-y divide-line ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
                {result.items.map((s) => (
                  <ServiceOrderRow key={s.id} so={s} />
                ))}
              </ul>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3 text-sm text-muted md:px-5">
                <span aria-live="polite">Mostrando {result.items.length} de {result.total}</span>
                {result.items.length < result.total && (
                  <button type="button" onClick={() => setLimit((l) => l + PAGE)} disabled={loading} className={btn.secondary}>
                    {loading ? "Buscando…" : "Mostrar mais"}
                  </button>
                )}
              </div>
            </>
          ) : (
            <EmptyState icon={Wrench} title="Nenhuma OS aqui" text="Mude os filtros ou a busca." />
          )}
        </Card>
      )}
    </>
  );
}

/** Dia, mês ou ano; pela data de abertura ou de entrega. */
function PeriodFilter({
  period,
  onPeriod,
  base,
  onBase,
}: {
  period: string;
  onPeriod: (p: string) => void;
  base: DateBase;
  onBase: (b: DateBase) => void;
}) {
  const kind = kindOf(period);
  const today = dayKey(new Date());
  const thisYear = Number(today.slice(0, 4));
  const [year, month] = period.split("-");
  const years = [...new Set([...Array.from({ length: 6 }, (_, i) => String(thisYear - i)), ...(year ? [year] : [])])].sort().reverse();

  return (
    <>
      <Field label="Período">
        <select
          value={kind}
          onChange={(e) => {
            const k = e.target.value as PeriodKind;
            onPeriod(k === "dia" ? today : k === "mes" ? monthKey(new Date()) : k === "ano" ? String(thisYear) : "");
          }}
          className={inputClass}
        >
          <option value="">Qualquer data</option>
          <option value="dia">Um dia</option>
          <option value="mes">Um mês</option>
          <option value="ano">Um ano</option>
        </select>
      </Field>
      {kind === "dia" && (
        <Field label="Dia">
          <input type="date" value={period} onChange={(e) => e.target.value && onPeriod(e.target.value)} className={inputClass} />
        </Field>
      )}
      {kind === "mes" && (
        <Field label="Mês">
          <select value={month} onChange={(e) => onPeriod(`${year}-${e.target.value}`)} className={inputClass}>
            {months.map((m) => (
              <option key={m.key} value={m.key}>{m.label}</option>
            ))}
          </select>
        </Field>
      )}
      {(kind === "mes" || kind === "ano") && (
        <Field label="Ano">
          <select value={year} onChange={(e) => onPeriod(kind === "mes" ? `${e.target.value}-${month}` : e.target.value)} className={inputClass}>
            {years.map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
        </Field>
      )}
      {kind && (
        <Field label="Contar pela data de">
          <select value={base} onChange={(e) => onBase(e.target.value as DateBase)} className={inputClass}>
            <option value="abertura">Abertura</option>
            <option value="entrega">Entrega</option>
          </select>
        </Field>
      )}
    </>
  );
}
