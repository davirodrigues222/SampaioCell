"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Download, Scale, Target, TrendingUp, Wallet, Wrench } from "lucide-react";
import { formatPrice } from "@/lib/format";
import { dayKey, formatDay, formatMonth, monthKey, shiftMonth } from "@/lib/admin/format";
import { fetchReport, fetchReportOrders, useDebounced, useRemote, type ReportGroup, type ReportOrderSort, type ReportTotals, type ServiceReport } from "@/lib/admin/queries";
import { downloadCsv, rangeLabel, reportRanges, type DayRange, type ReportPeriod } from "@/lib/admin/reports";
import { useAdminData } from "@/lib/admin/store";
import { SearchBox } from "./orders";
import { useAction } from "./use-action";
import { AdminLoading, Card, EmptyState, Field, FilterPills, ListFooter, LoadFailed, PageTitle, StatTile, btn, iconBtn, inputClass } from "./ui";

const PAGE = 40;

/** Relatórios da assistência: o lucro do período, pelas OS entregues. */
export function ServiceReportsPage() {
  return <ServiceReports key={useRouter().bfcacheId} />;
}

function ServiceReports() {
  const ready = !!useAdminData();
  const today = dayKey(new Date());
  const [period, setPeriod] = useState<ReportPeriod>({ kind: "mes", key: monthKey(new Date()) });
  const free = period.kind === "livre" ? period : undefined;
  const invalid = free && (!free.from || !free.to ? "Escolha as duas datas." : free.to < free.from ? "A data final é antes da inicial." : free.to > today ? "A data final não pode ser no futuro." : undefined);
  // com datas inválidas, continua mostrando o último período certo
  const [lastValid, setLastValid] = useState(period);
  if (!invalid && lastValid !== period) setLastValid(period);
  const { current, previous } = reportRanges(invalid ? lastValid : period, today);
  const { value: r, error, loading } = useRemote(`relatorio-${current.from}-${current.to}-${previous.from}-${previous.to}`, () => fetchReport(current, previous));
  if (!ready) return <AdminLoading />;

  const choose = (kind: ReportPeriod["kind"]) => {
    if (kind === period.kind) return;
    if (kind === "mes") setPeriod({ kind, key: current.to.slice(0, 7) });
    else if (kind === "ano") setPeriod({ kind, key: current.to.slice(0, 4) });
    else setPeriod({ kind, ...current });
  };

  return (
    <>
      <PageTitle title="Relatórios" description="Quanto a assistência lucrou no período, pelas OS entregues." />

      <div className="mb-4 space-y-3">
        <FilterPills
          label="Tipo de período"
          options={[{ value: "mes", label: "Mês" }, { value: "ano", label: "Ano" }, { value: "livre", label: "Escolher datas" }]}
          value={period.kind}
          onChange={choose}
        />
        {free ? (
          <div>
            <div className="grid grid-cols-2 gap-3 sm:max-w-md">
              <Field label="De">
                <input type="date" value={free.from} max={today} onChange={(e) => setPeriod({ ...free, from: e.target.value })} className={`${inputClass} px-3!`} />
              </Field>
              <Field label="Até">
                <input type="date" value={free.to} max={today} onChange={(e) => setPeriod({ ...free, to: e.target.value })} className={`${inputClass} px-3!`} />
              </Field>
            </div>
            {invalid && <p role="alert" className="mt-2 text-sm font-medium text-red-700 dark:text-red-300">{invalid}</p>}
          </div>
        ) : (
          <PeriodStepper period={period as { kind: "mes" | "ano"; key: string }} today={today} onChange={setPeriod} />
        )}
        <p className="text-sm text-muted">
          {rangeLabel(current)}, comparado com {rangeLabel(previous)}.
        </p>
      </div>

      {error && <LoadFailed message={error} className="mb-4" />}
      {!r ? (
        !error && <AdminLoading />
      ) : (
        <div className={loading ? "opacity-60" : ""} aria-busy={loading}>
          <ReportBody r={r} range={current} previous={previous} />
        </div>
      )}
    </>
  );
}

function PeriodStepper({ period, today, onChange }: { period: { kind: "mes" | "ano"; key: string }; today: string; onChange: (p: ReportPeriod) => void }) {
  const month = period.kind === "mes";
  const step = (by: number) => onChange({ ...period, key: month ? shiftMonth(period.key, by) : String(Number(period.key) + by) });
  return (
    <div className="flex items-center justify-between gap-2 rounded-2xl border border-line bg-card p-1.5 shadow-soft sm:inline-flex sm:justify-start">
      <button type="button" onClick={() => step(-1)} className={iconBtn} aria-label={month ? "Mês anterior" : "Ano anterior"}>
        <ChevronLeft className="size-5" aria-hidden />
      </button>
      <span className="min-w-40 text-center font-semibold" aria-live="polite">{month ? formatMonth(period.key) : period.key}</span>
      <button type="button" onClick={() => step(1)} disabled={period.key >= today.slice(0, month ? 7 : 4)} className={iconBtn} aria-label={month ? "Próximo mês" : "Próximo ano"}>
        <ChevronRight className="size-5" aria-hidden />
      </button>
    </div>
  );
}

/** "12% a mais que antes (R$ 900,00)". Sem porcentagem quando a conta não faria sentido. */
function compare(now: number, before: number) {
  if (now === before) return "igual ao período anterior";
  if (before <= 0) return `antes: ${formatPrice(before)}`;
  const percent = Math.round(Math.abs((now - before) / before) * 100);
  return `${percent < 1 ? "menos de 1" : percent}% a ${now > before ? "mais" : "menos"} que antes (${formatPrice(before)})`;
}

/** As linhas da conta, na ordem: `sign` −1 desconta. */
function statement(r: ServiceReport): { label: string; key: keyof ReportTotals; sign: 1 | -1; total?: boolean }[] {
  const used = (key: keyof ReportTotals) => r.current[key] !== 0 || r.previous[key] !== 0;
  return [
    { label: "Faturamento (pago pelos clientes)", key: "revenue", sign: 1 },
    { label: "Taxas de cartão", key: "fees", sign: -1 },
    ...(used("reversals") ? [{ label: "Estornos", key: "reversals", sign: -1 } as const] : []),
    { label: "Líquido recebido", key: "net", sign: 1, total: true },
    { label: "Peças e frete usados", key: "parts", sign: -1 },
    { label: "Retornos em garantia", key: "warranty", sign: -1 },
    { label: "Lucro das OS", key: "profit", sign: 1, total: true },
    ...(used("losses") ? [{ label: "Perdas de peças (OS sem conserto)", key: "losses", sign: -1 } as const] : []),
    { label: "Despesas", key: "expenses", sign: -1 },
    { label: "Resultado final", key: "result", sign: 1, total: true },
  ];
}

// 0 com sinal de menos apareceria como "-R$ 0,00"
const signed = (value: number, sign: 1 | -1) => (value === 0 ? 0 : value * sign);

function ReportBody({ r, range, previous }: { r: ServiceReport; range: DayRange; previous: DayRange }) {
  const { current: c, previous: p } = r;
  const lines = statement(r);

  const exportSummary = () =>
    downloadCsv(`assistencia-resumo-${range.from}-a-${range.to}.csv`, [
      ["Relatório da assistência", rangeLabel(range)],
      [],
      ["Resumo", "Período", `Anterior (${rangeLabel(previous)})`],
      ["OS entregues", c.orders, p.orders],
      ...lines.map((l) => [l.label, signed(c[l.key], l.sign), signed(p[l.key], l.sign)]),
      ...group("Despesas por categoria", r.expenses.map((e) => [e.name, e.total]), ["Valor"]),
      ...group("Por forma de pagamento", r.payments.map((g) => [g.name ?? "Não informado", g.count, g.revenue, g.fees]), ["OS", "Recebido", "Taxas"]),
      ...group("Por serviço", rows(r.services, "Sem serviço do catálogo"), ["OS", "Faturamento", "Lucro"]),
      ...group("Por modelo", rows(r.models, ""), ["OS", "Faturamento", "Lucro"]),
      ...group("Por técnico", rows(r.technicians, "Sem técnico"), ["OS", "Faturamento", "Lucro"]),
    ]);

  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Faturamento" value={formatPrice(c.revenue)} hint={compare(c.revenue, p.revenue)} icon={TrendingUp} />
        <StatTile label="OS entregues" value={String(c.orders)} hint={`antes: ${p.orders}`} icon={Wrench} />
        <StatTile label="Lucro das OS" value={formatPrice(c.profit)} hint={compare(c.profit, p.profit)} icon={Target} alert={c.profit < 0} />
        <StatTile label="Resultado final" value={formatPrice(c.result)} hint={compare(c.result, p.result)} icon={Scale} alert={c.result < 0} />
      </div>

      <Card
        title="A conta do período"
        className="mt-4"
        action={
          <button type="button" onClick={exportSummary} className={`${btn.secondary} min-h-10! shrink-0 px-3.5!`}>
            <Download className="size-4" aria-hidden /> Resumo em CSV
          </button>
        }
      >
        <table className="w-full text-sm">
          <thead className="text-xs text-muted">
            <tr>
              <th className="px-4 py-2 text-left font-medium md:px-5"><span className="sr-only">Linha</span></th>
              <th className="py-2 pr-4 text-right font-medium">Período</th>
              <th className="py-2 pr-4 text-right font-medium md:pr-5">Anterior</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.key} className={l.total ? "border-t border-line font-semibold" : ""}>
                <th scope="row" className={`px-4 py-2 text-left md:px-5 ${l.total ? "font-semibold" : "font-normal"}`}>{l.label}</th>
                <td className={`py-2 pr-4 text-right whitespace-nowrap tabular-nums ${l.total && c[l.key] < 0 ? "text-red-700 dark:text-red-300" : ""}`}>{formatPrice(signed(c[l.key], l.sign))}</td>
                <td className="py-2 pr-4 text-right font-normal whitespace-nowrap text-muted tabular-nums md:pr-5">{formatPrice(signed(p[l.key], l.sign))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <section className="mt-4 rounded-2xl border border-line bg-text/3 px-4 py-4 text-sm md:px-5">
        <h2 className="flex items-center gap-2 font-semibold"><Wallet className="size-4" aria-hidden /> Por que é diferente do Caixa?</h2>
        <p className="mt-1 text-muted">
          O <Link href="/admin/os/financeiro" className="font-semibold text-text underline">Caixa</Link> mostra o dinheiro que entrou e saiu. Aqui é o lucro: cada OS conta no dia da entrega, com as peças que usou.
          Por isso taxas, estornos e compra de peças não entram em “Despesas”: já foram descontados nas OS.
        </p>
        {(r.partsBought > 0 || r.otherIncome > 0) && (
          <ul className="mt-2 list-disc space-y-1 pl-5 text-muted">
            {r.partsBought > 0 && <li>Compra e frete de peças lançados no caixa no período: <strong className="text-text tabular-nums">{formatPrice(r.partsBought)}</strong>. Contam no lucro só quando a peça é usada.</li>}
            {r.otherIncome > 0 && <li>Entradas no caixa sem OS: <strong className="text-text tabular-nums">{formatPrice(r.otherIncome)}</strong>. Não entram neste lucro.</li>}
          </ul>
        )}
      </section>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <GroupCard title="Despesas por categoria" empty="Nenhuma despesa no período" head={["Categoria", "Valor"]} rows={r.expenses.map((e) => ({ name: e.name, cells: [formatPrice(e.total)] }))} />
        <GroupCard
          title="Por forma de pagamento"
          empty="Nenhum recebimento de OS"
          head={["Forma", "OS", "Recebido", "Taxas"]}
          rows={r.payments.map((g) => ({ name: g.name ?? "Não informado", cells: [String(g.count), formatPrice(g.revenue), formatPrice(g.fees)] }))}
        />
        <GroupCard title="Por serviço" empty="Nenhuma OS entregue" head={["Serviço", "OS", "Faturou", "Lucro"]} rows={cells(r.services, "Sem serviço do catálogo")} />
        <GroupCard title="Modelos mais atendidos" empty="Nenhuma OS entregue" head={["Modelo", "OS", "Faturou", "Lucro"]} rows={cells(r.models, "")} />
        <GroupCard title="Por técnico" empty="Nenhuma OS entregue" head={["Técnico", "OS", "Faturou", "Lucro"]} rows={cells(r.technicians, "Sem técnico")} />
      </div>
      <p className="mt-2 px-1 text-xs text-muted">O lucro por serviço, modelo, técnico e OS é antes dos retornos em garantia, que são descontados só no total.</p>

      <OrdersCard range={range} />
    </>
  );
}

const rows = (groups: ReportGroup[], unnamed: string) => groups.map((g) => [g.name ?? unnamed, g.count, g.revenue, g.profit]);
const cells = (groups: ReportGroup[], unnamed: string) => groups.map((g) => ({ name: g.name ?? unnamed, cells: [String(g.count), formatPrice(g.revenue), formatPrice(g.profit)] }));
const group = (title: string, body: (string | number)[][], head: string[]) => (body.length ? [[], [title, ...head], ...body] : []);

const SHORT = 8;

function GroupCard({ title, head, rows, empty }: { title: string; head: string[]; rows: { name: string; cells: string[] }[]; empty: string }) {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, SHORT);
  return (
    <Card title={title}>
      {rows.length ? (
        <>
          <table className="w-full text-sm">
            <thead className="text-xs text-muted">
              <tr>
                {head.map((h, i) => (
                  <th key={h} className={`py-2 font-medium ${i ? "pr-3 text-right last:pr-4 md:last:pr-5" : "pr-2 pl-4 text-left md:pl-5"}`}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line border-t border-line">
              {shown.map((r, i) => (
                <tr key={`${r.name}-${i}`}>
                  <th scope="row" className="py-2.5 pr-2 pl-4 text-left font-medium wrap-anywhere md:pl-5">{r.name}</th>
                  {r.cells.map((c, j) => (
                    <td key={j} className="py-2.5 pr-3 text-right whitespace-nowrap tabular-nums last:pr-4 max-sm:text-xs md:last:pr-5">{c}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length > SHORT && (
            <button type="button" onClick={() => setAll((a) => !a)} className="pressable min-h-11 w-full border-t border-line text-sm font-semibold text-accent-2 hover:underline">
              {all ? "Mostrar menos" : `Ver todos (${rows.length})`}
            </button>
          )}
        </>
      ) : (
        <p className="px-4 py-8 text-center text-sm text-muted">{empty}</p>
      )}
    </Card>
  );
}

/** OS entregues no período, uma a uma. */
function OrdersCard({ range }: { range: DayRange }) {
  const [text, setText] = useState("");
  const [sort, setSort] = useState<ReportOrderSort>("recentes");
  const [limit, setLimit] = useState(PAGE);
  const search = useDebounced(text);
  const query = { ...range, search, sort };
  const { value: result, error, loading } = useRemote(`relatorio-os-${JSON.stringify({ ...query, limit })}`, () => fetchReportOrders({ ...query, limit }));
  const action = useAction();

  // exporta todas, não só as que estão na tela
  const exportOrders = () =>
    action.run(async () => {
      const { items } = await fetchReportOrders({ ...query, limit: null });
      downloadCsv(`assistencia-os-${range.from}-a-${range.to}.csv`, [
        ["OS", "Entrega", "Cliente", "Aparelho", "Serviço", "Técnico", "Pagamento", "Valor pago", "Taxas", "Estornos", "Peças e frete", "Lucro"],
        ...items.map((o) => [o.number, formatDay(o.deliveredOn), o.customer, o.device, o.service, o.technician, o.payment, o.revenue, o.fees, o.reversals, o.parts, o.profit]),
      ]);
    });

  return (
    <Card
      title="OS do período"
      className="mt-4"
      action={
        <button type="button" onClick={exportOrders} disabled={action.pending || !result?.total} className={`${btn.secondary} min-h-10! shrink-0 px-3.5!`}>
          <Download className="size-4" aria-hidden /> {action.pending ? "Gerando…" : "OS em CSV"}
        </button>
      }
    >
      <div className="grid gap-2 border-b border-line p-4 sm:grid-cols-[1fr_15rem] md:px-5">
        <SearchBox value={text} onChange={(t) => { setText(t); setLimit(PAGE); }} placeholder="Buscar por OS, cliente, aparelho ou serviço" />
        <select aria-label="Ordem das OS" value={sort} onChange={(e) => { setSort(e.target.value as ReportOrderSort); setLimit(PAGE); }} className={inputClass}>
          <option value="recentes">Entrega mais recente</option>
          <option value="lucro">Maior lucro</option>
          <option value="prejuizo">Menor lucro</option>
        </select>
      </div>
      {(error || action.error) && <LoadFailed message={error ?? action.error} className="m-4" />}
      {!result ? (
        !error && <p className="px-4 py-10 text-center text-sm text-muted" aria-busy="true">Buscando as OS…</p>
      ) : result.items.length ? (
        <>
          <ul className={`divide-y divide-line ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
            {result.items.map((o) => (
              <li key={o.id}>
                <Link href={`/admin/os/${o.id}`} className="flex min-h-18 items-center gap-3 px-4 py-3 hover:bg-text/3 md:px-5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold"><span className="text-muted tabular-nums">#{o.number}</span> {o.device}</p>
                    <p className="truncate text-sm text-muted">{[o.customer, o.service, o.technician].filter(Boolean).join(" · ")}</p>
                    <p className="text-xs text-muted tabular-nums">
                      {formatDay(o.deliveredOn)} · pago {formatPrice(o.revenue)} · custos {formatPrice(o.parts + o.fees + o.reversals)}
                    </p>
                  </div>
                  <span className="shrink-0 text-right">
                    <span className="block text-xs text-muted">lucro</span>
                    <span className={`font-semibold tabular-nums ${o.profit < 0 ? "text-red-700 dark:text-red-300" : ""}`}>{formatPrice(o.profit)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <ListFooter shown={result.items.length} total={result.total} loading={loading} onMore={() => setLimit((l) => l + PAGE)} />
        </>
      ) : (
        <EmptyState icon={Wrench} title={search ? "Nenhuma OS encontrada" : "Nenhuma OS entregue no período"} />
      )}
    </Card>
  );
}
