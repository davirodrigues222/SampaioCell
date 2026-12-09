"use client";

import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, Minus, PackageSearch, Plus, Trash2, TrendingDown, TrendingUp, Wallet, X } from "lucide-react";
import { formatPrice } from "@/lib/format";
import { dayKey, formatMonth, formatShortDate, monthKey } from "@/lib/admin/format";
import { financeCategories } from "@/lib/admin/labels";
import { adminActions, useAdminData } from "@/lib/admin/store";
import type { AdminProduct, FinanceEntry, FinanceType } from "@/lib/admin/types";
import { AdminLoading, Card, EmptyState, Field, FilterPills, PageTitle, StatTile, btn, iconBtn, inputClass } from "./ui";
import { ProductPicker } from "./product-picker";
import { runOrAlert, useAction } from "./use-action";

function shiftMonth(key: string, by: number) {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function FinancePage() {
  const params = useSearchParams();
  const data = useAdminData();
  const thisMonth = monthKey(new Date());
  const [month, setMonth] = useState(thisMonth);
  const [typeFilter, setTypeFilter] = useState<"todos" | FinanceType>("todos");
  const [formOpen, setFormOpen] = useState(params.get("novo") === "1");
  if (!data) return <AdminLoading />;

  const entries = data.finance.filter((f) => monthKey(f.date) === month).sort((a, b) => b.date.localeCompare(a.date));
  const sum = (t: FinanceType) => entries.filter((f) => f.type === t).reduce((s, f) => s + f.amount, 0);
  const income = sum("entrada");
  const expense = sum("saida");
  const shown = entries.filter((f) => typeFilter === "todos" || f.type === typeFilter);

  return (
    <>
      <PageTitle
        title="Financeiro"
        description="Entradas e saídas da loja. Pedidos e OS entregues entram sozinhos."
        actions={
          <button type="button" onClick={() => setFormOpen(true)} className={btn.primary}>
            <Plus className="size-4" aria-hidden /> Novo lançamento
          </button>
        }
      />

      {/* seletor de mês */}
      <div className="mb-4 flex items-center justify-between gap-2 rounded-2xl border border-line bg-card p-1.5 shadow-soft sm:inline-flex sm:justify-start">
        <button type="button" onClick={() => setMonth((m) => shiftMonth(m, -1))} className={iconBtn} aria-label="Mês anterior">
          <ChevronLeft className="size-5" aria-hidden />
        </button>
        <span className="min-w-40 text-center font-semibold" aria-live="polite">{formatMonth(month)}</span>
        <button type="button" onClick={() => setMonth((m) => shiftMonth(m, 1))} disabled={month >= thisMonth} className={iconBtn} aria-label="Próximo mês">
          <ChevronRight className="size-5" aria-hidden />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatTile label="Entradas" value={formatPrice(income)} icon={TrendingUp} />
        <StatTile label="Saídas" value={formatPrice(expense)} icon={TrendingDown} />
        <div className="col-span-2 lg:col-span-1">
          <StatTile label="Saldo do mês" value={formatPrice(income - expense)} hint={income - expense < 0 ? "o mês está no vermelho" : undefined} icon={Wallet} />
        </div>
      </div>

      <Card title="Entradas por dia" className="mt-4">
        <DailyChart month={month} entries={entries} />
      </Card>

      <Card title="Lançamentos" className="mt-4">
        <div className="border-b border-line px-4 py-3 md:px-5">
          <FilterPills
            label="Filtrar lançamentos"
            value={typeFilter}
            onChange={setTypeFilter}
            options={[
              { value: "todos", label: "Todos", count: entries.length },
              { value: "entrada", label: "Entradas", count: entries.filter((f) => f.type === "entrada").length },
              { value: "saida", label: "Saídas", count: entries.filter((f) => f.type === "saida").length },
            ]}
          />
        </div>
        {shown.length ? (
          <ul className="divide-y divide-line">
            {shown.map((f) => (
              <EntryRow key={f.id} entry={f} />
            ))}
          </ul>
        ) : (
          <EmptyState icon={Wallet} title="Nenhum lançamento neste mês" />
        )}
      </Card>

      {formOpen && <EntryForm onClose={() => setFormOpen(false)} />}
    </>
  );
}

function EntryRow({ entry: f }: { entry: FinanceEntry }) {
  const href = f.ref ? (f.ref.kind === "pedido" ? `/admin/pedidos/${f.ref.id}` : `/admin/os/${f.ref.id}`) : undefined;
  return (
    <li className="flex min-h-16 items-center gap-3 px-4 py-2 md:px-5">
      <span className="hidden w-14 shrink-0 text-sm whitespace-nowrap text-muted tabular-nums sm:block">{formatShortDate(f.date)}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">
          {href ? <Link href={href} className="hover:underline">{f.description}</Link> : f.description}
        </p>
        <p className="truncate text-sm text-muted">
          <span className="sm:hidden">{formatShortDate(f.date)} · </span>
          {f.category}
          {f.ref ? " · automático" : ""}
          {f.items?.length ? ` · ${f.items.reduce((s, i) => s + i.quantity, 0)} ${f.items.reduce((s, i) => s + i.quantity, 0) === 1 ? "item" : "itens"} do estoque` : ""}
        </p>
      </div>
      <span className={`font-semibold tabular-nums ${f.type === "entrada" ? "text-emerald-700 dark:text-emerald-300" : "text-red-700 dark:text-red-300"}`}>
        {f.type === "entrada" ? "+" : "−"} {formatPrice(f.amount)}
      </span>
      {!f.ref && (
        <button
          type="button"
          onClick={() =>
            confirm(`Apagar o lançamento "${f.description}"?${f.items?.length ? " Os produtos voltam para o estoque." : ""}`) &&
            runOrAlert(() => adminActions.deleteFinanceEntry(f.id))
          }
          className="pressable -mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted hover:bg-red-500/10 hover:text-red-700"
          aria-label={`Apagar ${f.description}`}
        >
          <Trash2 className="size-4" aria-hidden />
        </button>
      )}
    </li>
  );
}

/* ---------- Gráfico: entradas por dia (uma série, colunas) ---------- */

function niceMax(value: number) {
  if (value <= 0) return 100;
  const pow = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 2.5, 5, 10].map((s) => s * pow).find((s) => s * 4 >= value) ?? 10 * pow;
  return step * 4;
}

function DailyChart({ month, entries }: { month: string; entries: FinanceEntry[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const [y, m] = month.split("-").map(Number);
  const today = dayKey(new Date());
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const days = Array.from({ length: daysInMonth }, (_, i) => {
    const key = `${month}-${String(i + 1).padStart(2, "0")}`;
    const total = entries.filter((f) => f.type === "entrada" && dayKey(f.date) === key).reduce((s, f) => s + f.amount, 0);
    return { day: i + 1, key, total, future: key > today };
  });
  const max = niceMax(Math.max(...days.map((d) => d.total)));
  const ticks = [0, 1, 2, 3, 4].map((i) => (max / 4) * i);
  const best = days.reduce((a, b) => (b.total > a.total ? b : a), days[0]);
  const active = hover !== null ? days[hover] : null;
  const fmtTick = (v: number) => (v >= 1000 ? `${(v / 1000).toLocaleString("pt-BR")} mil` : v.toLocaleString("pt-BR"));

  return (
    <figure className="px-4 pt-4 pb-3 md:px-5">
      <figcaption className="mb-3 min-h-10 text-sm" aria-live="polite">
        {active ? (
          <>
            <span className="text-muted">Dia {active.day}: </span>
            <strong className="tabular-nums">{formatPrice(active.total)}</strong>
          </>
        ) : best.total > 0 ? (
          <>
            <span className="text-muted">Melhor dia: </span>
            <strong>dia {best.day}</strong>, <span className="tabular-nums">{formatPrice(best.total)}</span>
            <span className="block text-xs text-muted">Passe o dedo ou o mouse nas colunas para ver cada dia.</span>
          </>
        ) : (
          <span className="text-muted">Sem entradas neste mês.</span>
        )}
      </figcaption>

      <div className="mt-5 flex gap-2">
        {/* eixo Y */}
        <div className="relative h-44 w-12 shrink-0 text-right text-[0.6875rem] text-muted tabular-nums" aria-hidden>
          {ticks.map((t) => (
            <span key={t} className="absolute right-0 -translate-y-1/2" style={{ bottom: `${(t / max) * 100}%` }}>
              {fmtTick(t)}
            </span>
          ))}
        </div>

        <div className="relative h-44 min-w-0 flex-1">
          {/* linhas de grade */}
          {ticks.map((t) => (
            <span key={t} aria-hidden className="absolute inset-x-0 h-px bg-line" style={{ bottom: `${(t / max) * 100}%` }} />
          ))}
          <div className="absolute inset-0 flex" onMouseLeave={() => setHover(null)}>
            {days.map((d, i) => (
              <button
                key={d.key}
                type="button"
                aria-label={`Dia ${d.day}: ${formatPrice(d.total)}`}
                onMouseEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                onClick={() => setHover(i)}
                className="group relative flex h-full flex-1 items-end justify-center focus-visible:outline-offset-0"
              >
                {hover === i && <span aria-hidden className="absolute inset-y-0 w-full rounded bg-text/5" />}
                <span
                  aria-hidden
                  className={`relative w-[70%] max-w-6 rounded-t-[4px] ${d.future ? "" : "bg-brand-blue dark:bg-[#4d8ff5]"} ${hover !== null && hover !== i ? "opacity-50" : ""}`}
                  style={{ height: `${(d.total / max) * 100}%` }}
                />
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* eixo X: alguns dias de referência */}
      <div className="mt-1 flex pl-14 text-[0.6875rem] text-muted tabular-nums" aria-hidden>
        {days.map((d) => (
          <span key={d.key} className="flex-1 text-center">
            {d.day === 1 || d.day % 5 === 0 ? d.day : ""}
          </span>
        ))}
      </div>
    </figure>
  );
}

/* ---------- Novo lançamento ---------- */

const COUNTER_SALE = "Venda no balcão";
const toMoneyText = (v: number) => v.toFixed(2).replace(".", ",");
const parseAmount = (s: string) => Number(s.replace(/\./g, "").replace(",", "."));

type SaleLine = { product: AdminProduct; quantity: number };

function EntryForm({ onClose }: { onClose: () => void }) {
  const data = useAdminData();
  const [type, setType] = useState<FinanceType>("entrada");
  const [category, setCategory] = useState<string>(financeCategories.entrada[0]);
  const [lines, setLines] = useState<SaleLine[]>([]);
  const [amount, setAmount] = useState("");
  const action = useAction();
  const todayKey = dayKey(new Date());
  const isSale = type === "entrada" && category === COUNTER_SALE;
  const withProducts = isSale && lines.length > 0;

  /** Produtos mudaram → o valor volta a ser a soma (pode ser editado depois, ex.: desconto). */
  function updateLines(next: SaleLine[]) {
    setLines(next);
    const total = next.reduce((s, l) => s + l.product.price * l.quantity, 0);
    setAmount(next.length ? toMoneyText(total) : "");
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-labelledby="novo-lancamento">
      <div className="absolute inset-0 animate-fade-in bg-black/50" onClick={onClose} aria-hidden />
      <form
        className="relative max-h-[90dvh] w-full overflow-y-auto rounded-t-3xl bg-card p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:max-w-md sm:rounded-2xl"
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const value = parseAmount(amount);
          const description = String(f.get("descricao") ?? "").trim();
          const date = String(f.get("data") ?? todayKey);
          // meio-dia no horário de Fortaleza, para não "pular" de dia no fuso
          const iso = new Date(`${date}T12:00:00-03:00`).toISOString();
          if (!Number.isFinite(value) || value <= 0) {
            action.setError("Informe um valor maior que zero.");
            return;
          }
          if (!withProducts && !description) {
            action.setError(isSale ? "Escolha os produtos vendidos ou escreva uma descrição." : "Informe a descrição.");
            return;
          }
          const ok = await action.run(() =>
            withProducts
              ? adminActions.registerCounterSale({
                  items: lines.map((l) => ({ productId: l.product.id, quantity: l.quantity })),
                  amount: Math.round(value * 100) / 100,
                  description: description || undefined,
                  date: iso,
                })
              : adminActions.addFinanceEntry({ type, category, description, amount: Math.round(value * 100) / 100, date: iso }),
          );
          if (ok) onClose();
        }}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 id="novo-lancamento" className="text-lg font-bold">Novo lançamento</h2>
          <button type="button" onClick={onClose} className="pressable -mr-2 inline-flex size-11 items-center justify-center rounded-full hover:bg-text/10" aria-label="Fechar">
            <X className="size-5" aria-hidden />
          </button>
        </div>

        <div className="space-y-4">
          <div role="group" aria-label="Tipo" className="grid grid-cols-2 gap-2">
            {(["entrada", "saida"] as const).map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={type === t}
                onClick={() => {
                  setType(t);
                  setCategory(financeCategories[t][0]);
                  updateLines([]);
                }}
                className={`pressable min-h-11 rounded-xl border font-semibold ${type === t ? "border-transparent bg-text text-surface" : "border-line hover:bg-text/5"}`}
              >
                {t === "entrada" ? "Entrada" : "Saída"}
              </button>
            ))}
          </div>
          <Field label="Categoria">
            <select
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                updateLines([]);
              }}
              className={inputClass}
            >
              {financeCategories[type].map((c) => <option key={c}>{c}</option>)}
            </select>
          </Field>

          {isSale && data && <SaleProducts products={data.products} lines={lines} onChange={updateLines} />}

          <Field label={withProducts ? "Descrição (opcional)" : "Descrição"}>
            <input
              name="descricao"
              placeholder={withProducts ? "Preenchida com os produtos" : type === "entrada" ? "Ex.: vendas do dia" : "Ex.: conta de luz"}
              autoComplete="off"
              className={inputClass}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Valor (R$)" hint={withProducts ? "Soma dos produtos; mude para dar desconto." : undefined}>
              <input
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                required
                inputMode="decimal"
                placeholder="0,00"
                autoComplete="off"
                className={inputClass}
              />
            </Field>
            <Field label="Data">
              <input name="data" type="date" required defaultValue={todayKey} max={todayKey} className={inputClass} />
            </Field>
          </div>
          <p role="alert" className="text-sm font-medium text-red-700 dark:text-red-300">{action.error}</p>
          <button type="submit" disabled={action.pending} className={`${btn.primary} w-full`}>
            {action.pending ? "Salvando…" : withProducts ? "Registrar venda e baixar estoque" : "Salvar lançamento"}
          </button>
        </div>
      </form>
    </div>
  );
}

/**
 * Produtos vendidos no balcão: o botão abre a lista com TODOS os produtos (ProductPicker);
 * aqui fica o resumo do que foi escolhido, com ajuste de quantidade.
 */
function SaleProducts({ products, lines, onChange }: { products: AdminProduct[]; lines: SaleLine[]; onChange: (l: SaleLine[]) => void }) {
  const [pickerOpen, setPickerOpen] = useState(false);

  const setQty = (id: string, quantity: number) =>
    onChange(lines.map((l) => (l.product.id === id ? { ...l, quantity: Math.max(1, Math.min(quantity, l.product.stock)) } : l)));

  return (
    <div className="rounded-xl border border-line p-3">
      <p className="text-sm font-semibold">Produtos vendidos</p>
      <p className="text-xs text-muted">Saem do estoque ao salvar. Deixe vazio para lançar só o valor.</p>

      {lines.length > 0 && (
        <ul className="mt-3 divide-y divide-line">
          {lines.map((l) => (
            <li key={l.product.id} className="flex items-center gap-2 py-2">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{l.product.name}</span>
                <span className="text-xs text-muted tabular-nums">{formatPrice(l.product.price)} · {l.product.stock} em estoque</span>
              </span>
              <span className="inline-flex items-center rounded-full border border-line">
                <button type="button" onClick={() => setQty(l.product.id, l.quantity - 1)} disabled={l.quantity <= 1} className={`${iconBtn} size-9`} aria-label={`Diminuir ${l.product.name}`}>
                  <Minus className="size-3.5" aria-hidden />
                </button>
                <span className="w-6 text-center text-sm font-semibold tabular-nums" aria-live="polite">{l.quantity}</span>
                <button type="button" onClick={() => setQty(l.product.id, l.quantity + 1)} disabled={l.quantity >= l.product.stock} className={`${iconBtn} size-9`} aria-label={`Aumentar ${l.product.name}`}>
                  <Plus className="size-3.5" aria-hidden />
                </button>
              </span>
              <button type="button" onClick={() => onChange(lines.filter((x) => x.product.id !== l.product.id))} className={`${iconBtn} size-9 text-muted`} aria-label={`Tirar ${l.product.name}`}>
                <X className="size-4" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}

      <button type="button" onClick={() => setPickerOpen(true)} className={`${btn.secondary} mt-3 w-full`}>
        <PackageSearch className="size-4" aria-hidden />
        {lines.length ? "Adicionar ou trocar produtos" : "Selecionar produtos"}
      </button>

      {pickerOpen && (
        <ProductPicker
          products={products}
          initial={lines}
          onClose={() => setPickerOpen(false)}
          onConfirm={(next) => {
            onChange(next);
            setPickerOpen(false);
          }}
        />
      )}
    </div>
  );
}
