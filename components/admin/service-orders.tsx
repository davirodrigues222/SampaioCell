"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, MessageCircle, Plus, Smartphone, Tablet, Wrench } from "lucide-react";
import { formatPrice } from "@/lib/format";
import { store } from "@/lib/store-info";
import { customerWhatsapp, formatDate, formatDateTime, formatRelative } from "@/lib/admin/format";
import { openServiceStatuses, serviceFlow, serviceStatus } from "@/lib/admin/labels";
import { adminActions, useAdminData } from "@/lib/admin/store";
import { useAction } from "./use-action";
import type { ServiceOrder, ServiceStatus } from "@/lib/admin/types";
import { SearchBox } from "./orders";
import { AdminLoading, Badge, Card, EmptyState, Field, FilterPills, PageTitle, btn, inputClass, textareaClass } from "./ui";

type Filter = "abertas" | ServiceStatus | "todas";

/* ---------- Lista ---------- */

export function ServiceOrdersList() {
  const data = useAdminData();
  const [filter, setFilter] = useState<Filter>("abertas");
  const [query, setQuery] = useState("");
  if (!data) return <AdminLoading />;

  const match = (s: ServiceOrder, f: Filter) =>
    f === "todas" ? true : f === "abertas" ? openServiceStatuses.includes(s.status) : s.status === f;
  const q = query.trim().toLowerCase();
  const digits = q.replace(/\D/g, "");
  const list = data.serviceOrders
    .filter((s) => match(s, filter))
    .filter(
      (s) =>
        !q ||
        s.customer.name.toLowerCase().includes(q) ||
        `${s.device.brand} ${s.device.model}`.toLowerCase().includes(q) ||
        (digits && (String(s.number).includes(digits) || s.customer.phone.replace(/\D/g, "").includes(digits))),
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const count = (f: Filter) => data.serviceOrders.filter((s) => match(s, f)).length;
  const options: { value: Filter; label: string; count?: number }[] = [
    { value: "abertas", label: "Em aberto", count: count("abertas") },
    { value: "recebido", label: "Recebidas", count: count("recebido") },
    { value: "aguardando-aprovacao", label: "Aguardando aprovação", count: count("aguardando-aprovacao") },
    { value: "em-reparo", label: "Em reparo", count: count("em-reparo") },
    { value: "pronto", label: "Prontas", count: count("pronto") },
    { value: "entregue", label: "Entregues", count: count("entregue") },
    { value: "todas", label: "Todas", count: count("todas") },
  ];

  return (
    <>
      <PageTitle
        title="Ordens de serviço"
        description="Aparelhos na assistência. O status aparece para o cliente na consulta do site."
        actions={
          <Link href="/admin/os/nova" className={btn.blue}>
            <Plus className="size-4" aria-hidden /> Nova OS
          </Link>
        }
      />
      <div className="mb-4 space-y-3">
        <SearchBox value={query} onChange={setQuery} placeholder="Buscar por nº, cliente, telefone ou aparelho" />
        <FilterPills label="Filtrar ordens de serviço" options={options} value={filter} onChange={setFilter} />
      </div>

      <Card>
        {list.length ? (
          <ul className="divide-y divide-line">
            {list.map((s) => (
              <li key={s.id}>
                <Link href={`/admin/os/${s.id}`} className="flex min-h-18 items-center gap-3 px-4 py-3 hover:bg-text/3 md:px-5">
                  <span className="hidden size-10 shrink-0 items-center justify-center rounded-full bg-text/6 text-muted sm:inline-flex">
                    {s.device.type === "tablet" ? <Tablet className="size-5" aria-hidden /> : <Smartphone className="size-5" aria-hidden />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">
                      <span className="text-muted tabular-nums">#{s.number}</span> {s.device.brand} {s.device.model}
                    </p>
                    <p className="truncate text-sm text-muted">
                      {s.customer.name} · {s.problem}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <Badge tone={serviceStatus[s.status].tone}>{serviceStatus[s.status].label}</Badge>
                    <span className="text-xs text-muted">{formatRelative(s.createdAt)}</span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={Wrench} title="Nenhuma OS aqui" text="Mude o filtro ou a busca." />
        )}
      </Card>
    </>
  );
}

/* ---------- Nova OS ---------- */

const brands = ["Samsung", "Apple", "Motorola", "Xiaomi", "Realme", "LG", "Outra"];

function parseMoney(value: FormDataEntryValue | null) {
  const n = Number(String(value ?? "").replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : undefined;
}

export function NewServiceOrder() {
  const router = useRouter();
  const action = useAction();

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const get = (k: string) => String(f.get(k) ?? "").trim();
    const phoneDigits = get("telefone").replace(/\D/g, "");
    if (!get("nome") || phoneDigits.length < 10 || !get("modelo") || !get("problema")) {
      action.setError("Preencha nome, telefone com DDD, modelo e problema.");
      return;
    }
    let id = "";
    const ok = await action.run(async () => {
      const so = await adminActions.createServiceOrder({
        customer: { name: get("nome"), phone: get("telefone") },
        device: { type: get("tipo") === "tablet" ? "tablet" : "celular", brand: get("marca"), model: get("modelo") },
        problem: get("problema"),
        accessories: get("acessorios") || undefined,
        price: parseMoney(f.get("valor")),
        internalNote: get("obs") || undefined,
      });
      id = so.id;
    });
    if (ok) router.push(`/admin/os/${id}?criada=1`);
  }
  const error = action.error;

  return (
    <>
      <PageTitle title="Nova ordem de serviço" back={{ href: "/admin/os", label: "Ordens de serviço" }} />
      <form onSubmit={handleSubmit} className="space-y-4">
        <Card title="Cliente">
          <div className="grid gap-4 p-4 sm:grid-cols-2 md:p-5">
            <Field label="Nome">
              <input name="nome" required autoComplete="off" className={inputClass} />
            </Field>
            <Field label="Telefone / WhatsApp" hint="Os 4 últimos dígitos servem para a consulta no site.">
              <input name="telefone" type="tel" inputMode="tel" required placeholder="(85) 9 0000-0000" autoComplete="off" className={inputClass} />
            </Field>
          </div>
        </Card>

        <Card title="Aparelho">
          <div className="grid gap-4 p-4 sm:grid-cols-3 md:p-5">
            <Field label="Tipo">
              <select name="tipo" className={inputClass} defaultValue="celular">
                <option value="celular">Celular</option>
                <option value="tablet">Tablet</option>
              </select>
            </Field>
            <Field label="Marca">
              <select name="marca" className={inputClass} defaultValue="Samsung">
                {brands.map((b) => <option key={b}>{b}</option>)}
              </select>
            </Field>
            <Field label="Modelo">
              <input name="modelo" required placeholder="Ex.: Galaxy A15" autoComplete="off" className={inputClass} />
            </Field>
            <Field label="Problema relatado" className="sm:col-span-3">
              <textarea name="problema" required placeholder="O que o cliente disse que está acontecendo" className={textareaClass} />
            </Field>
            <Field label="Acessórios deixados" hint="Capinha, chip, cartão de memória, carregador…" className="sm:col-span-2">
              <input name="acessorios" autoComplete="off" className={inputClass} />
            </Field>
            <Field label="Valor combinado (R$)" hint="Pode deixar em branco e informar depois.">
              <input name="valor" inputMode="decimal" placeholder="0,00" autoComplete="off" className={inputClass} />
            </Field>
            <Field label="Observações internas" hint="Não aparece para o cliente." className="sm:col-span-3">
              <textarea name="obs" className={textareaClass} />
            </Field>
          </div>
        </Card>

        <p role="alert" className="text-sm font-medium text-red-700 dark:text-red-300">{error}</p>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Link href="/admin/os" className={btn.secondary}>Cancelar</Link>
          <button type="submit" disabled={action.pending} className={btn.blue}>{action.pending ? "Abrindo…" : "Abrir OS"}</button>
        </div>
      </form>
    </>
  );
}

/* ---------- Detalhe ---------- */

export function ServiceOrderDetail({ id, justCreated }: { id: string; justCreated: boolean }) {
  const data = useAdminData();
  if (!data) return <AdminLoading />;
  const so = data.serviceOrders.find((s) => s.id === id);

  if (!so) {
    return (
      <>
        <PageTitle title="OS não encontrada" back={{ href: "/admin/os", label: "Ordens de serviço" }} />
        <Card><EmptyState icon={Wrench} title="Esta OS não existe" text="Confira o número ou volte para a lista de OS." /></Card>
      </>
    );
  }

  const st = serviceStatus[so.status];
  const idx = serviceFlow.indexOf(so.status);
  const next = idx >= 0 && idx < serviceFlow.length - 1 ? serviceFlow[idx + 1] : undefined;
  const first = so.customer.name.split(" ")[0];
  const warrantyEnd = so.deliveredAt ? new Date(new Date(so.deliveredAt).setMonth(new Date(so.deliveredAt).getMonth() + store.repairWarrantyMonths)).toISOString() : undefined;

  const waMessage =
    so.status === "pronto"
      ? `Olá, ${first}! Aqui é da Sampaio Cell. Seu ${so.device.brand} ${so.device.model} (OS nº ${so.number}) está pronto para retirada.`
      : so.status === "aguardando-aprovacao"
        ? `Olá, ${first}! Aqui é da Sampaio Cell. O orçamento do seu ${so.device.model} (OS nº ${so.number}) ficou em ${so.price ? formatPrice(so.price) : "—"}. Podemos fazer o serviço?`
        : `Olá, ${first}! Aqui é da Sampaio Cell, sobre a OS nº ${so.number} (${so.device.model}).`;

  return (
    <>
      <PageTitle
        title={`OS #${so.number}`}
        back={{ href: "/admin/os", label: "Ordens de serviço" }}
        description={<>Aberta em {formatDateTime(so.createdAt)}</>}
        actions={<Badge tone={st.tone}>{st.label}</Badge>}
      />

      {justCreated && (
        <p role="status" className="mb-4 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-sm">
          <strong>OS aberta!</strong> Passe para o cliente o número <strong className="tabular-nums">{so.number}</strong>. Com ele e os 4 últimos dígitos do telefone, o cliente acompanha o conserto pelo site.
        </p>
      )}

      <StatusChanger key={`${so.id}-${so.status}`} so={so} next={next} />

      <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_20rem] [&>*]:min-w-0">
        <div className="space-y-4">
          <Card title="Aparelho e problema">
            <dl className="grid gap-4 p-4 text-sm sm:grid-cols-2 md:p-5">
              <Info label="Aparelho" value={`${so.device.type === "tablet" ? "Tablet" : "Celular"} ${so.device.brand} ${so.device.model}`} />
              <Info label="Acessórios deixados" value={so.accessories || "Nenhum"} />
              <Info label="Problema relatado" value={so.problem} wide />
            </dl>
          </Card>
          <ServiceEditor key={so.id} so={so} />
        </div>

        <div className="space-y-4">
          <Card title="Cliente">
            <div className="space-y-1 px-4 py-3 text-sm md:px-5">
              <p className="font-semibold">{so.customer.name}</p>
              <p className="text-muted">{so.customer.phone}</p>
              <a href={customerWhatsapp(so.customer.phone, waMessage)} target="_blank" rel="noopener noreferrer" className={`${btn.secondary} mt-3 w-full`}>
                <MessageCircle className="size-4" aria-hidden />
                {so.status === "pronto" ? "Avisar que está pronto" : so.status === "aguardando-aprovacao" ? "Enviar orçamento" : "Chamar no WhatsApp"}
              </a>
            </div>
          </Card>

          {warrantyEnd && (
            <Card title="Garantia">
              <p className="px-4 py-3 text-sm md:px-5">
                {store.repairWarrantyMonths} meses, até <strong>{formatDate(warrantyEnd)}</strong>.
              </p>
            </Card>
          )}

          <Card title="Linha do tempo">
            <ol className="space-y-3 px-4 py-4 text-sm md:px-5">
              {[...so.history].reverse().map((h, i) => (
                <li key={i} className="flex gap-3">
                  <span aria-hidden className={`mt-1.5 size-2 shrink-0 rounded-full ${i === 0 ? "bg-brand-orange" : "bg-line"}`} />
                  <span>
                    <span className="font-semibold">{serviceStatus[h.status].label}</span>
                    <span className="block text-muted">{formatDateTime(h.at)} · {h.by}</span>
                    {h.note && <span className="mt-0.5 block">{h.note}</span>}
                  </span>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>
    </>
  );
}

function Info({ label, value, wide }: { label: string; value: string; wide?: boolean }) {
  return (
    <div className={wide ? "sm:col-span-2" : ""}>
      <dt className="text-muted">{label}</dt>
      <dd className="mt-0.5 font-medium">{value}</dd>
    </div>
  );
}

function StatusChanger({ so, next }: { so: ServiceOrder; next?: ServiceStatus }) {
  const [choice, setChoice] = useState<ServiceStatus>(next ?? so.status);
  const [note, setNote] = useState("");
  const action = useAction();
  const needsPrice = choice === "entregue" && !so.price;

  return (
    <Card>
      <div className="p-4 md:p-5">
        {/* trilha do fluxo */}
        <ol aria-label="Etapas do conserto" className="scroller bleed-x mb-4 gap-1.5">
          {serviceFlow.map((s, i) => {
            const reached = serviceFlow.indexOf(so.status) >= i;
            return (
              <li key={s} aria-current={so.status === s ? "step" : undefined} className={`rounded-full px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${so.status === s ? "bg-brand-orange text-black" : reached ? "bg-brand-orange/15 text-accent" : "bg-text/6 text-muted"}`}>
                {i + 1}. {serviceStatus[s].label}
              </li>
            );
          })}
        </ol>

        <form
          className="grid gap-3 sm:grid-cols-[14rem_1fr_auto] sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            void action.run(() => adminActions.setServiceStatus(so.id, choice, note.trim() || undefined));
          }}
        >
          <Field label="Mudar status para">
            <select value={choice} onChange={(e) => setChoice(e.target.value as ServiceStatus)} className={inputClass}>
              {[...serviceFlow, "sem-conserto" as const].map((s) => (
                <option key={s} value={s}>{serviceStatus[s].label}</option>
              ))}
            </select>
          </Field>
          <Field label="Observação (opcional)">
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex.: trocado conector de carga" className={inputClass} />
          </Field>
          <button type="submit" disabled={choice === so.status || action.pending} className={btn.primary}>
            <ArrowRight className="size-4" aria-hidden /> {action.pending ? "Salvando…" : "Atualizar"}
          </button>
        </form>
        {action.error && <p role="alert" className="mt-2 text-sm font-medium text-red-700 dark:text-red-300">{action.error}</p>}
        <p className="mt-2 text-xs text-muted">
          {needsPrice
            ? "Atenção: esta OS está sem valor. Informe o valor abaixo para ela entrar no caixa ao ser entregue."
            : `O cliente verá: “${serviceStatus[choice].publicText}”`}
        </p>
      </div>
    </Card>
  );
}

function ServiceEditor({ so }: { so: ServiceOrder }) {
  const [saved, setSaved] = useState(false);
  const action = useAction();
  const money = (v?: number) => (v ? v.toFixed(2).replace(".", ",") : "");

  return (
    <Card title="Valores e anotações">
      <form
        className="grid gap-4 p-4 sm:grid-cols-2 md:p-5"
        onChange={() => setSaved(false)}
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const ok = await action.run(() =>
            adminActions.updateServiceOrder(so.id, {
              price: parseMoney(f.get("valor")),
              partsCost: parseMoney(f.get("custo")),
              publicNote: String(f.get("publica") ?? "").trim() || undefined,
              internalNote: String(f.get("interna") ?? "").trim() || undefined,
            }),
          );
          setSaved(ok);
        }}
      >
        <Field label="Valor do serviço (R$)">
          <input name="valor" inputMode="decimal" defaultValue={money(so.price)} placeholder="0,00" className={inputClass} />
        </Field>
        <Field label="Custo das peças (R$)" hint="Só para o controle da loja.">
          <input name="custo" inputMode="decimal" defaultValue={money(so.partsCost)} placeholder="0,00" className={inputClass} />
        </Field>
        <Field label="Recado para o cliente" hint="Aparece na consulta de OS do site." className="sm:col-span-2">
          <textarea name="publica" defaultValue={so.publicNote} className={textareaClass} />
        </Field>
        <Field label="Anotações internas" hint="Só a equipe vê." className="sm:col-span-2">
          <textarea name="interna" defaultValue={so.internalNote} className={textareaClass} />
        </Field>
        <div className="flex items-center gap-3 sm:col-span-2">
          <button type="submit" disabled={action.pending} className={btn.secondary}>
            {action.pending ? "Salvando…" : "Salvar"}
          </button>
          <span role="status" className={`text-sm ${action.error ? "text-red-700 dark:text-red-300" : "text-muted"}`}>
            {action.error || (saved ? "Salvo!" : "")}
          </span>
          {so.price && so.partsCost ? (
            <span className="ml-auto text-sm text-muted">
              Lucro estimado: <strong className="text-text tabular-nums">{formatPrice(so.price - so.partsCost)}</strong>
            </span>
          ) : null}
        </div>
      </form>
    </Card>
  );
}
