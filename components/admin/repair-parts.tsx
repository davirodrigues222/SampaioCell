"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Cpu, PackageMinus, PackagePlus, PackageX, Pencil, Plus, Scale, Trash2, Undo2, Wallet } from "lucide-react";
import { formatPrice } from "@/lib/format";
import { formatDateTime, moneyInput, parseMoney } from "@/lib/admin/format";
import type { Tone } from "@/lib/admin/labels";
import { fetchPart, fetchParts, useDebounced, useRemote, type PartFilter, type PartMove, type PartRecord, type PartSort, type PartSummary } from "@/lib/admin/queries";
import { adminActions, useAdminData } from "@/lib/admin/store";
import { confirmDialog } from "./dialogs";
import { SearchBox } from "./orders";
import { useAction } from "./use-action";
import { AdminLoading, Badge, Card, EmptyState, Field, FilterPills, ListFooter, LoadFailed, PageTitle, StatTile, btn, inputClass, textareaClass } from "./ui";

const PAGE = 40;
const home = "/admin/assistencia/pecas";

const filters: { value: PartFilter; label: string }[] = [
  { value: "todas", label: "Todas" },
  { value: "repor", label: "Para repor" },
  { value: "baixo", label: "Estoque baixo" },
  { value: "zeradas", label: "Sem estoque" },
  { value: "inativas", label: "Desativadas" },
];

function stockBadge(p: Pick<PartSummary, "quantity" | "minStock" | "active">): { text: string; tone: Tone } | undefined {
  if (!p.active) return { text: "Desativada", tone: "neutral" };
  if (p.quantity === 0) return { text: "Sem estoque", tone: "danger" };
  if (p.quantity <= p.minStock) return { text: "Estoque baixo", tone: "warning" };
  return undefined;
}

/* ---------- Lista ---------- */

export function RepairPartsPage() {
  // entrar pelo menu abre a tela limpa; "voltar" mantém como estava
  return <RepairPartsList key={`${useRouter().bfcacheId}?${useSearchParams()}`} />;
}

function RepairPartsList() {
  const router = useRouter();
  const params = useSearchParams();
  const ready = !!useAdminData();
  const [filter, setFilter] = useState<PartFilter>(() => filters.find((f) => f.value === params.get("filtro"))?.value ?? "todas");
  const [category, setCategory] = useState("");
  const [sort, setSort] = useState<PartSort>("nome");
  const [text, setText] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const [adding, setAdding] = useState(false);
  const search = useDebounced(text);
  const query = { filter, search, category, sort, limit };
  const { value: result, error, loading } = useRemote(JSON.stringify(query), () => fetchParts(query));
  if (!ready) return <AdminLoading />;
  const stats = result?.stats;

  return (
    <>
      <PageTitle
        title="Peças"
        description="Estoque de peças da assistência, separado dos produtos da loja."
        actions={
          <>
            <Link href={`${home}/devolucoes`} className={btn.secondary}>
              <Undo2 className="size-4" aria-hidden /> Devoluções
            </Link>
            <button type="button" onClick={() => setAdding(true)} className={btn.primary}>
              <Plus className="size-4" aria-hidden /> Nova peça
            </button>
          </>
        }
      />

      {adding && (
        <Card title="Nova peça" className="mb-4">
          <PartEditor
            categories={result?.categories ?? []}
            onClose={() => setAdding(false)}
            onSaved={(id) => {
              setAdding(false);
              router.push(`${home}/${id}`);
            }}
          />
        </Card>
      )}

      {stats && (
        <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile label="Cadastradas" value={String(stats.registered)} icon={Cpu} href={home} />
          <StatTile label="Estoque baixo" value={String(stats.low)} icon={PackageMinus} href={`${home}?filtro=baixo`} alert={stats.low > 0} />
          <StatTile label="Sem estoque" value={String(stats.out)} icon={PackageX} href={`${home}?filtro=zeradas`} />
          <StatTile label="Valor em estoque" value={formatPrice(stats.value)} hint="pelo custo médio" icon={Wallet} />
        </div>
      )}

      <div className="mb-4 space-y-3">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_12rem_12rem]">
          <div className="col-span-2 sm:col-span-1">
            <SearchBox value={text} onChange={(t) => { setText(t); setLimit(PAGE); }} placeholder="Buscar por nome, modelo ou código" />
          </div>
          <select aria-label="Categoria" value={category} onChange={(e) => { setCategory(e.target.value); setLimit(PAGE); }} className={inputClass}>
            <option value="">Categorias</option>
            {(result?.categories ?? (category ? [category] : [])).map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
          <select aria-label="Ordem da lista" value={sort} onChange={(e) => { setSort(e.target.value as PartSort); setLimit(PAGE); }} className={inputClass}>
            <option value="nome">Nome (A a Z)</option>
            <option value="quantidade">Menor saldo</option>
            <option value="valor">Maior valor</option>
          </select>
        </div>
        <FilterPills label="Filtrar peças" options={filters} value={filter} onChange={(f) => { setFilter(f); setLimit(PAGE); }} />
      </div>

      {error && <LoadFailed message={error} className="mb-4" />}
      {(result || !error) && (
        <Card>
          {!result ? (
            <p className="px-4 py-10 text-center text-sm text-muted" aria-busy="true">Buscando as peças…</p>
          ) : result.items.length ? (
            <>
              <ul className={`divide-y divide-line ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
                {result.items.map((p) => (
                  <PartRow key={p.id} p={p} />
                ))}
              </ul>
              <ListFooter shown={result.items.length} total={result.total} loading={loading} onMore={() => setLimit((l) => l + PAGE)} />
            </>
          ) : search || category || filter !== "todas" ? (
            <EmptyState icon={Cpu} title="Nenhuma peça aqui" text="Mude os filtros ou a busca." />
          ) : (
            <EmptyState icon={Cpu} title="Nenhuma peça cadastrada" text="Cadastre as peças que você guarda. A pedida para uma OS só continua em “Outras peças”, na OS." />
          )}
        </Card>
      )}
    </>
  );
}

function PartRow({ p }: { p: PartSummary }) {
  const badge = stockBadge(p);
  return (
    <li>
      <Link href={`${home}/${p.id}`} className="flex min-h-18 items-center gap-3 px-4 py-3 hover:bg-text/3 md:px-5">
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{p.name}</p>
          <p className="truncate text-sm text-muted">{[p.models, p.category, p.code && `cód. ${p.code}`].filter(Boolean).join(" · ") || "Sem modelo informado"}</p>
          <p className="text-xs text-muted tabular-nums">custo médio {formatPrice(p.cost)}</p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1 text-right">
          <span className="font-semibold tabular-nums">{p.quantity} un.</span>
          {badge && <Badge tone={badge.tone}>{badge.text}</Badge>}
        </div>
      </Link>
    </li>
  );
}

/* ---------- Cadastro ---------- */

function SupplierField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const suppliers = useAdminData()?.serviceSuppliers ?? [];
  return (
    <Field label="Fornecedor" hint="Nome novo é cadastrado ao salvar.">
      <input value={value} onChange={(e) => onChange(e.target.value)} list="peca-fornecedores" autoComplete="off" className={inputClass} />
      <datalist id="peca-fornecedores">
        {suppliers.map((s) => (
          <option key={s.id} value={s.name} />
        ))}
      </datalist>
    </Field>
  );
}

const wholeNumber = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text) : NaN);

function PartEditor({ part, categories, onClose, onSaved }: { part?: PartRecord; categories: string[]; onClose: () => void; onSaved: (id: string) => void }) {
  const [v, setV] = useState({
    name: part?.name ?? "",
    models: part?.models ?? "",
    code: part?.code ?? "",
    category: part?.category ?? "",
    supplier: part?.supplier ?? "",
    minStock: String(part?.minStock ?? 1),
    notes: part?.notes ?? "",
    active: part?.active ?? true,
    quantity: "",
    cost: "",
  });
  const action = useAction();
  const set = (patch: Partial<typeof v>) => setV((p) => ({ ...p, ...patch }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const minStock = v.minStock.trim() ? wholeNumber(v.minStock) : 0;
    const quantity = v.quantity.trim() ? wholeNumber(v.quantity) : 0;
    const cost = parseMoney(v.cost);
    if (!v.name.trim()) return action.setError("Dê um nome à peça.");
    if (Number.isNaN(minStock)) return action.setError("Confira o estoque mínimo.");
    if (Number.isNaN(quantity)) return action.setError("Confira a quantidade.");
    if (cost !== undefined && !(cost >= 0)) return action.setError("Confira o custo.");
    if (quantity > 0 && cost === undefined) return action.setError("Informe o custo de cada peça.");
    let id = "";
    const saved = await action.run(async () => {
      id = await adminActions.saveRepairPart(part?.id ?? null, { ...v, minStock, ...(part ? { quantity: undefined, cost: undefined } : { quantity, cost: cost ?? 0 }) });
    });
    if (saved) onSaved(id);
  };

  return (
    <form onSubmit={submit} noValidate className="grid gap-4 p-4 sm:grid-cols-2 md:p-5">
      <Field label="Nome *">
        <input value={v.name} onChange={(e) => set({ name: e.target.value })} autoFocus placeholder="Ex.: Tela Incell" autoComplete="off" className={inputClass} />
      </Field>
      <Field label="Modelos compatíveis">
        <input value={v.models} onChange={(e) => set({ models: e.target.value })} placeholder="Ex.: Galaxy A15, A25" autoComplete="off" className={inputClass} />
      </Field>
      <Field label="Código">
        <input value={v.code} onChange={(e) => set({ code: e.target.value })} autoComplete="off" className={inputClass} />
      </Field>
      <Field label="Categoria">
        <input value={v.category} onChange={(e) => set({ category: e.target.value })} list="peca-categorias" placeholder="Ex.: Telas" autoComplete="off" className={inputClass} />
        <datalist id="peca-categorias">
          {[...new Set([...categories, "Telas", "Baterias", "Conectores", "Câmeras", "Tampas"])].map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </Field>
      <SupplierField value={v.supplier} onChange={(supplier) => set({ supplier })} />
      <Field label="Estoque mínimo" hint="Avisa no painel quando chegar nele. 0 = sem aviso.">
        <input value={v.minStock} onChange={(e) => set({ minStock: e.target.value.replace(/\D/g, "") })} inputMode="numeric" autoComplete="off" className={`${inputClass} tabular-nums`} />
      </Field>
      {!part && (
        <>
          <Field label="Quantidade que você tem">
            <input value={v.quantity} onChange={(e) => set({ quantity: e.target.value.replace(/\D/g, "") })} inputMode="numeric" placeholder="0" autoComplete="off" className={`${inputClass} tabular-nums`} />
          </Field>
          <Field label="Custo de cada uma (R$)">
            <input value={v.cost} onChange={(e) => set({ cost: e.target.value })} inputMode="decimal" placeholder="0,00" autoComplete="off" className={`${inputClass} tabular-nums`} />
          </Field>
        </>
      )}
      <Field label="Observações" className="sm:col-span-2">
        <textarea value={v.notes} onChange={(e) => set({ notes: e.target.value })} className={textareaClass} />
      </Field>
      {part && (
        <label className="flex min-h-11 items-center gap-3 text-sm font-semibold sm:col-span-2">
          <input type="checkbox" checked={v.active} onChange={(e) => set({ active: e.target.checked })} className="size-5 accent-brand-orange" />
          Aparece na OS e nos totais
        </label>
      )}
      <FormEnd action={action} label="Salvar" onClose={onClose} />
    </form>
  );
}

function FormEnd({ action, label, onClose }: { action: ReturnType<typeof useAction>; label: string; onClose: () => void }) {
  return (
    <>
      {action.error && <p role="alert" className="text-sm font-medium text-red-700 sm:col-span-2 dark:text-red-300">{action.error}</p>}
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <button type="submit" disabled={action.pending} className={btn.primary}>{action.pending ? "Salvando…" : label}</button>
        <button type="button" onClick={onClose} className={btn.ghost}>Cancelar</button>
      </div>
    </>
  );
}

/* ---------- Movimentos ---------- */

function EntryForm({ part, onClose }: { part: PartRecord; onClose: () => void }) {
  const [v, setV] = useState({ quantity: "", cost: "", supplier: part.supplier ?? "", reason: "" });
  const action = useAction();
  const set = (patch: Partial<typeof v>) => setV((p) => ({ ...p, ...patch }));
  const quantity = wholeNumber(v.quantity);
  const cost = parseMoney(v.cost);
  const ok = quantity > 0 && cost !== undefined && cost >= 0;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!(quantity > 0)) return action.setError("Informe a quantidade.");
    if (cost === undefined || !(cost >= 0)) return action.setError("Informe o custo de cada peça.");
    if (await action.run(() => adminActions.addPartEntry(part.id, { quantity, cost, supplier: v.supplier, reason: v.reason }))) onClose();
  };
  return (
    <form onSubmit={submit} noValidate className="grid gap-4 p-4 sm:grid-cols-2 md:p-5">
      <Field label="Quantidade *">
        <input value={v.quantity} onChange={(e) => set({ quantity: e.target.value.replace(/\D/g, "") })} autoFocus inputMode="numeric" autoComplete="off" className={`${inputClass} tabular-nums`} />
      </Field>
      <Field label="Custo de cada uma (R$) *" hint="Se pagou frete, pode somar no custo.">
        <input value={v.cost} onChange={(e) => set({ cost: e.target.value })} inputMode="decimal" placeholder="0,00" autoComplete="off" className={`${inputClass} tabular-nums`} />
      </Field>
      <SupplierField value={v.supplier} onChange={(supplier) => set({ supplier })} />
      <Field label="Observação">
        <input value={v.reason} onChange={(e) => set({ reason: e.target.value })} placeholder="Ex.: nota 123" autoComplete="off" className={inputClass} />
      </Field>
      <p className="text-sm text-muted sm:col-span-2">
        {ok && `Saldo novo: ${part.quantity + quantity} un., custo médio ${formatPrice((part.quantity * part.cost + quantity * cost) / (part.quantity + quantity))}. `}
        Não lança no caixa: registre o pagamento no Caixa, em “Peças de reparo”.
      </p>
      <FormEnd action={action} label="Dar entrada" onClose={onClose} />
    </form>
  );
}

function AdjustForm({ part, onClose }: { part: PartRecord; onClose: () => void }) {
  const [v, setV] = useState({ counted: String(part.quantity), reason: "", cost: "" });
  const action = useAction();
  const set = (patch: Partial<typeof v>) => setV((p) => ({ ...p, ...patch }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const counted = wholeNumber(v.counted);
    const cost = parseMoney(v.cost);
    if (Number.isNaN(counted)) return action.setError("Informe quantas peças você contou.");
    if (!v.reason.trim()) return action.setError("Informe o motivo do ajuste.");
    if (cost !== undefined && !(cost >= 0)) return action.setError("Confira o custo.");
    if (await action.run(() => adminActions.adjustPart(part.id, { counted, reason: v.reason, cost }))) onClose();
  };
  return (
    <form onSubmit={submit} noValidate className="grid gap-4 p-4 sm:grid-cols-2 md:p-5">
      <Field label="Quantas você contou *" hint={`No sistema: ${part.quantity}.`}>
        <input value={v.counted} onChange={(e) => set({ counted: e.target.value.replace(/\D/g, "") })} autoFocus inputMode="numeric" autoComplete="off" className={`${inputClass} tabular-nums`} />
      </Field>
      <Field label="Motivo *">
        <input value={v.reason} onChange={(e) => set({ reason: e.target.value })} placeholder="Ex.: contagem do mês, peça com defeito" autoComplete="off" className={inputClass} />
      </Field>
      <Field label="Corrigir o custo médio (R$)" hint="Só se estiver errado. Vazio = não muda.">
        <input value={v.cost} onChange={(e) => set({ cost: e.target.value })} inputMode="decimal" placeholder={moneyInput(Math.round(part.cost * 100) / 100)} autoComplete="off" className={`${inputClass} tabular-nums`} />
      </Field>
      <FormEnd action={action} label="Salvar ajuste" onClose={onClose} />
    </form>
  );
}

/* ---------- Ficha ---------- */

const back = { href: home, label: "Peças" };

export function RepairPartDetail({ id }: { id: string }) {
  const { bfcacheId } = useRouter();
  return <PartView key={`${bfcacheId}-${id}`} id={id} />;
}

function PartView({ id }: { id: string }) {
  const router = useRouter();
  const ready = !!useAdminData();
  const [limit, setLimit] = useState(PAGE);
  const [open, setOpen] = useState<"" | "entrada" | "ajuste" | "editar">("");
  const action = useAction();
  const { value: p, error, loading } = useRemote(`${id}:${limit}`, () => fetchPart(id, limit));
  if (!ready || (loading && !p)) return <AdminLoading />;
  if (!p) {
    return (
      <>
        <PageTitle title="Peça não encontrada" back={back} />
        {error ? <LoadFailed message={error} /> : <Card><EmptyState icon={Cpu} title="Esta peça não existe" text="Volte para a lista de peças." /></Card>}
      </>
    );
  }
  const badge = stockBadge(p);
  const close = () => setOpen("");
  const remove = async () => {
    if (!(await confirmDialog({ title: `Apagar "${p.name}"?`, message: "Ela nunca teve movimento. Não dá para desfazer.", confirmLabel: "Apagar", danger: true }))) return;
    if (await action.run(() => adminActions.deleteRepairPart(p.id))) router.replace(home);
  };

  return (
    <>
      <PageTitle title={p.name} back={back} description={[p.models, p.category, p.code && `cód. ${p.code}`].filter(Boolean).join(" · ")} actions={badge && <Badge tone={badge.tone}>{badge.text}</Badge>} />
      <div className="mb-4 flex flex-wrap gap-2">
        <button type="button" onClick={() => setOpen("entrada")} className={btn.primary}><PackagePlus className="size-4" aria-hidden /> Dar entrada</button>
        <button type="button" onClick={() => setOpen("ajuste")} className={btn.secondary}><Scale className="size-4" aria-hidden /> Ajustar contagem</button>
        <button type="button" onClick={() => setOpen("editar")} className={btn.secondary}><Pencil className="size-4" aria-hidden /> Editar</button>
        {p.totalMoves === 0 && (
          <button type="button" onClick={remove} disabled={action.pending} className={btn.danger}><Trash2 className="size-4" aria-hidden /> Apagar</button>
        )}
      </div>
      {action.error && <p role="alert" className="mb-4 text-sm font-medium text-red-700 dark:text-red-300">{action.error}</p>}
      {open && (
        <Card key={open} title={{ entrada: "Entrada de peças", ajuste: "Ajuste por contagem", editar: "Editar peça" }[open]} className="mb-4">
          {open === "entrada" && <EntryForm part={p} onClose={close} />}
          {open === "ajuste" && <AdjustForm part={p} onClose={close} />}
          {open === "editar" && <PartEditor part={p} categories={[]} onClose={close} onSaved={close} />}
        </Card>
      )}

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Saldo" value={`${p.quantity} un.`} icon={Cpu} alert={p.active && p.quantity <= p.minStock} />
        <StatTile label="Estoque mínimo" value={String(p.minStock)} icon={PackageMinus} />
        <StatTile label="Custo médio" value={formatPrice(p.cost)} icon={Scale} />
        <StatTile label="Valor em estoque" value={formatPrice(p.quantity * p.cost)} icon={Wallet} />
      </div>
      {(p.supplier || p.notes) && (
        <Card className="mb-4">
          <div className="space-y-1 px-4 py-4 text-sm md:px-5">
            {p.supplier && <p><span className="text-muted">Fornecedor:</span> {p.supplier}</p>}
            {p.notes && <p className="whitespace-pre-line"><span className="text-muted">Observações:</span> {p.notes}</p>}
          </div>
        </Card>
      )}

      <Card title="Movimentos">
        {p.moves.length ? (
          <>
            <ul className="divide-y divide-line">
              {p.moves.map((m) => (
                <MoveRow key={m.id} m={m} />
              ))}
            </ul>
            <ListFooter shown={p.moves.length} total={p.totalMoves} loading={loading} onMore={() => setLimit((l) => l + PAGE)} />
          </>
        ) : (
          <EmptyState icon={Cpu} title="Nenhum movimento" text="Use “Dar entrada” quando a peça chegar." />
        )}
      </Card>
    </>
  );
}

const kindLabel: Record<PartMove["kind"], string> = { entrada: "Entrada", ajuste: "Ajuste", os: "Usada", devolucao: "Voltou" };

function MoveRow({ m }: { m: PartMove }) {
  return (
    <li className="flex items-center gap-3 px-4 py-3 text-sm md:px-5">
      <div className="min-w-0 flex-1">
        <p className="font-semibold">
          {kindLabel[m.kind]}
          {m.orderId && (
            <>
              {" · "}
              <Link href={`/admin/os/${m.orderId}`} className="hover:underline">OS #{m.orderNumber}</Link>
            </>
          )}
        </p>
        {(m.reason || m.supplier) && <p className="text-muted">{[m.reason, m.supplier].filter(Boolean).join(" · ")}</p>}
        <p className="text-xs text-muted">{formatDateTime(m.at)} · {m.by} · custo {formatPrice(m.unitCost)}</p>
      </div>
      <div className="shrink-0 text-right tabular-nums">
        <p className={`font-semibold ${m.delta > 0 ? "text-emerald-700 dark:text-emerald-300" : m.delta < 0 ? "text-red-700 dark:text-red-300" : ""}`}>{m.delta > 0 ? `+${m.delta}` : m.delta < 0 ? `−${-m.delta}` : "só custo"}</p>
        <p className="text-xs text-muted">saldo {m.balance}</p>
      </div>
    </li>
  );
}
