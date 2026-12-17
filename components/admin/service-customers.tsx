"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarCheck, ClipboardList, Eraser, MessageCircle, Pencil, Plus, ShieldCheck, Smartphone, Trash2, UserRound, Wallet, Wrench } from "lucide-react";
import { formatPrice } from "@/lib/format";
import { warrantyEnd } from "@/lib/warranty";
import { normalize } from "@/lib/admin/device-models";
import { customerWhatsapp, dayKey, formatDate, formatDay } from "@/lib/admin/format";
import { closedServiceStatuses } from "@/lib/admin/labels";
import {
  fetchCustomer,
  fetchCustomers,
  useDebounced,
  useRemote,
  type CustomerFilter,
  type CustomerOrder,
  type CustomerRecord,
  type CustomerSort,
  type CustomerSummary,
} from "@/lib/admin/queries";
import { adminActions, useAdminData } from "@/lib/admin/store";
import { confirmDialog } from "./dialogs";
import { SearchBox } from "./orders";
import { ServiceOrderRow } from "./service-order-list";
import { useAction } from "./use-action";
import { AdminLoading, Badge, Card, EmptyState, Field, FilterPills, ListFooter, LoadFailed, PageTitle, StatTile, btn, inputClass, textareaClass } from "./ui";

const PAGE = 40;
const recordHref = (id: string) => `/admin/assistencia/clientes/${id}`;
const ordersLabel = (n: number) => `${n} OS`;

/* ---------- Lista ---------- */

const filters: { value: CustomerFilter; label: string }[] = [
  { value: "todos", label: "Todos" },
  { value: "abertas", label: "Com OS aberta" },
  { value: "sem-os", label: "Sem OS" },
];

export function CustomersPage() {
  // entrar pelo menu abre a tela limpa; "voltar" mantém como estava
  return <CustomersList key={useRouter().bfcacheId} />;
}

function CustomersList() {
  const router = useRouter();
  const ready = !!useAdminData();
  const [filter, setFilter] = useState<CustomerFilter>("todos");
  const [sort, setSort] = useState<CustomerSort>("recentes");
  const [text, setText] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const [adding, setAdding] = useState(false);
  const search = useDebounced(text);
  const query = { filter, search, sort, limit };
  const { value: result, error, loading } = useRemote(JSON.stringify(query), () => fetchCustomers(query));
  if (!ready) return <AdminLoading />;

  return (
    <>
      <PageTitle
        title="Clientes"
        description="Quem já deixou aparelho na assistência. Cliente novo também entra aqui sozinho ao abrir uma OS."
        actions={
          <button type="button" onClick={() => setAdding(true)} className={btn.primary}>
            <Plus className="size-4" aria-hidden /> Novo cliente
          </button>
        }
      />

      {adding && (
        <Card title="Novo cliente" className="mb-4">
          <CustomerEditor
            onClose={() => setAdding(false)}
            onSaved={(id) => {
              setAdding(false);
              router.push(recordHref(id));
            }}
          />
        </Card>
      )}

      <div className="mb-4 space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="min-w-0 flex-1">
            <SearchBox value={text} onChange={(t) => { setText(t); setLimit(PAGE); }} placeholder="Buscar por nome, telefone ou CPF" />
          </div>
          <select aria-label="Ordem da lista" value={sort} onChange={(e) => { setSort(e.target.value as CustomerSort); setLimit(PAGE); }} className={`${inputClass} sm:w-52!`}>
            <option value="recentes">Última visita</option>
            <option value="nome">Nome (A a Z)</option>
            <option value="gasto">Maior gasto</option>
          </select>
        </div>
        <FilterPills
          label="Filtrar clientes"
          options={filters.map((f) => ({ ...f, count: result?.counts[f.value] }))}
          value={filter}
          onChange={(f) => { setFilter(f); setLimit(PAGE); }}
        />
      </div>

      {error && <LoadFailed message={error} className="mb-4" />}
      {(result || !error) && (
        <Card>
          {!result ? (
            <p className="px-4 py-10 text-center text-sm text-muted" aria-busy="true">Buscando os clientes…</p>
          ) : result.items.length ? (
            <>
              <ul className={`divide-y divide-line ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
                {result.items.map((c) => (
                  <CustomerRow key={c.id} customer={c} />
                ))}
              </ul>
              <ListFooter shown={result.items.length} total={result.total} loading={loading} onMore={() => setLimit((l) => l + PAGE)} />
            </>
          ) : search || filter !== "todos" ? (
            <EmptyState icon={UserRound} title="Nenhum cliente aqui" text="Mude o filtro ou a busca." />
          ) : (
            <EmptyState icon={UserRound} title="Nenhum cliente cadastrado" text="Abra uma OS e o cliente aparece aqui." />
          )}
        </Card>
      )}
    </>
  );
}

function CustomerRow({ customer: c }: { customer: CustomerSummary }) {
  return (
    <li>
      <Link href={recordHref(c.id)} className="flex min-h-18 items-center gap-3 px-4 py-3 hover:bg-text/3 md:px-5">
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{c.name}</p>
          <p className="truncate text-sm text-muted">{c.phone}</p>
          <p className="text-xs text-muted">
            {ordersLabel(c.orders)}
            {c.lastVisit && ` · última visita ${formatDay(c.lastVisit)}`}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1 text-right">
          <span className="font-semibold tabular-nums">
            <span className="sr-only">Total gasto: </span>
            {formatPrice(c.spent)}
          </span>
          {c.open > 0 && <Badge tone="info">{c.open === 1 ? "1 aberta" : `${c.open} abertas`}</Badge>}
        </div>
      </Link>
    </li>
  );
}

/* ---------- Cadastro ---------- */

type Editable = Pick<CustomerRecord, "id" | "name" | "phone" | "doc" | "email" | "notes">;

function CustomerEditor({ customer, onClose, onSaved }: { customer?: Editable; onClose: () => void; onSaved: (id: string) => void }) {
  const [v, setV] = useState({
    name: customer?.name ?? "",
    phone: customer?.phone ?? "",
    doc: customer?.doc ?? "",
    email: customer?.email ?? "",
    notes: customer?.notes ?? "",
  });
  const action = useAction();
  const set = (key: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV((p) => ({ ...p, [key]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const digits = v.phone.replace(/\D/g, "").length;
    if (v.name.trim().length < 2) return action.setError("Informe o nome do cliente.");
    if (digits < 10 || digits > 13) return action.setError("Informe o telefone com DDD.");
    if (v.email.trim() && !/^\S+@\S+\.\S+$/.test(v.email.trim())) return action.setError("Confira o e-mail.");
    let id = "";
    if (await action.run(async () => (id = await adminActions.saveServiceCustomer({ id: customer?.id, ...v })))) onSaved(id);
  };

  return (
    <form onSubmit={submit} noValidate className="grid gap-4 p-4 sm:grid-cols-2 md:p-5">
      <Field label="Nome *">
        <input value={v.name} onChange={set("name")} autoFocus autoComplete="off" autoCapitalize="words" className={inputClass} />
      </Field>
      <Field label="Telefone / WhatsApp *" hint="Com DDD.">
        <input value={v.phone} onChange={set("phone")} type="tel" inputMode="tel" placeholder="(85) 9 0000-0000" autoComplete="off" className={inputClass} />
      </Field>
      <Field label="CPF / CNPJ">
        <input value={v.doc} onChange={set("doc")} inputMode="numeric" autoComplete="off" className={inputClass} />
      </Field>
      <Field label="E-mail">
        <input value={v.email} onChange={set("email")} type="email" inputMode="email" autoComplete="off" className={inputClass} />
      </Field>
      <Field label="Observações internas" hint="Só a equipe vê." className="sm:col-span-2">
        <textarea value={v.notes} onChange={set("notes")} className={textareaClass} />
      </Field>
      {customer && <p className="text-sm text-muted sm:col-span-2">As OS já abertas continuam com o nome e o telefone de quando foram feitas.</p>}
      {action.error && <p role="alert" className="text-sm font-medium text-red-700 sm:col-span-2 dark:text-red-300">{action.error}</p>}
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <button type="submit" disabled={action.pending} className={btn.primary}>{action.pending ? "Salvando…" : "Salvar"}</button>
        <button type="button" onClick={onClose} className={btn.ghost}>Cancelar</button>
      </div>
    </form>
  );
}

/* ---------- Ficha ---------- */

const back = { href: "/admin/assistencia/clientes", label: "Clientes" };

export function CustomerDetail({ id }: { id: string }) {
  const { bfcacheId } = useRouter();
  const ready = !!useAdminData();
  const { value: customer, error, loading } = useRemote(id, () => fetchCustomer(id));
  if (!ready || loading) return <AdminLoading />;
  if (customer) return <CustomerView key={`${bfcacheId}-${customer.id}`} c={customer} />;
  return (
    <>
      <PageTitle title="Cliente não encontrado" back={back} />
      {error ? (
        <LoadFailed message={error} />
      ) : (
        <Card>
          <EmptyState icon={UserRound} title="Este cliente não existe" text="Ele pode ter sido excluído. Volte para a lista de clientes." />
        </Card>
      )}
    </>
  );
}

/** Aparelhos diferentes já atendidos, do mais recente para o mais antigo. */
function devicesOf(orders: CustomerOrder[]) {
  const devices = new Map<string, { name: string; imei: string | null; count: number }>();
  for (const o of orders) {
    const key = `${normalize(o.device)}|${(o.imei ?? "").toLowerCase().replace(/\W/g, "")}`;
    const known = devices.get(key);
    if (known) known.count++;
    else devices.set(key, { name: o.device, imei: o.imei, count: 1 });
  }
  return [...devices.entries()];
}

function CustomerView({ c }: { c: CustomerRecord }) {
  const [editing, setEditing] = useState(false);
  const erased = !!c.anonymizedAt;
  const open = c.orders.filter((o) => !closedServiceStatuses.includes(o.status)).length;
  const today = dayKey(new Date());
  const warranties = c.orders
    .flatMap((o) => (o.status === "entregue" && o.deliveredAt ? [{ o, end: warrantyEnd(o.deliveredAt, o.warrantyDays) }] : []))
    .filter((w) => dayKey(w.end) >= today);
  const devices = devicesOf(c.orders);
  const lastVisit = c.orders.reduce((last, o) => [last, o.openedOn, o.deliveredAt ? dayKey(o.deliveredAt) : ""].sort().at(-1) ?? "", "");

  return (
    <>
      <PageTitle
        title={c.name}
        back={back}
        description={erased ? `Dados pessoais apagados em ${formatDate(c.anonymizedAt ?? "")}. Os valores das OS foram mantidos.` : `Cliente desde ${formatDate(c.createdAt)}`}
        actions={
          !erased && (
            <>
              <a href={customerWhatsapp(c.phone, `Olá, ${c.name.split(" ")[0]}! Aqui é da Sampaio Cell.`)} target="_blank" rel="noopener noreferrer" className={btn.secondary}>
                <MessageCircle className="size-4" aria-hidden /> WhatsApp
              </a>
              <Link href={`/admin/os/nova?cliente=${c.id}`} className={btn.primary}>
                <Plus className="size-4" aria-hidden /> Nova OS para este cliente
              </Link>
            </>
          )
        }
      />

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Total gasto" value={formatPrice(c.spent)} hint="Pago nas OS, menos estornos" icon={Wallet} />
        <StatTile label="Ordens de serviço" value={String(c.orders.length)} icon={ClipboardList} />
        <StatTile label="Em aberto" value={String(open)} icon={Wrench} />
        <StatTile label="Última visita" value={lastVisit ? formatDay(lastVisit) : "Nenhuma"} icon={CalendarCheck} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_20rem] lg:items-start [&>*]:min-w-0">
        <div className="space-y-4">
          {editing && (
            <Card title="Editar cliente">
              <CustomerEditor customer={c} onClose={() => setEditing(false)} onSaved={() => setEditing(false)} />
            </Card>
          )}
          <Card title="Ordens de serviço">
            {c.orders.length ? (
              <ul className="divide-y divide-line">
                {c.orders.map((o) => (
                  <ServiceOrderRow key={o.id} so={o} />
                ))}
              </ul>
            ) : (
              <EmptyState icon={Wrench} title="Nenhuma OS ainda" text="Use o botão Nova OS para este cliente." />
            )}
          </Card>
        </div>

        <div className="space-y-4">
          {!erased && (
            <Card
              title="Dados"
              action={
                <button type="button" onClick={() => { setEditing(true); window.scrollTo({ top: 0 }); }} className={`${btn.ghost} -mr-3 px-3!`}>
                  <Pencil className="size-4" aria-hidden /> Editar
                </button>
              }
            >
              <dl className="space-y-3 px-4 py-4 text-sm md:px-5">
                <Info label="Telefone / WhatsApp" value={c.phone} />
                <Info label="CPF / CNPJ" value={c.doc} />
                <Info label="E-mail" value={c.email} />
                <Info label="Observações internas" value={c.notes} />
              </dl>
            </Card>
          )}

          <Card title="Garantias vigentes">
            {warranties.length ? (
              <ul className="divide-y divide-line">
                {warranties.map(({ o, end }) => (
                  <li key={o.id}>
                    <Link href={`/admin/os/${o.id}`} className="flex min-h-14 items-center gap-3 px-4 py-2 text-sm hover:bg-text/3 md:px-5">
                      <ShieldCheck className="size-5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">OS #{o.number} · {o.device}</span>
                        <span className="block text-muted">Até {formatDate(end)}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-4 py-4 text-sm text-muted md:px-5">Nenhuma no momento.</p>
            )}
          </Card>

          <Card title="Aparelhos já atendidos">
            {devices.length ? (
              <ul className="divide-y divide-line">
                {devices.map(([key, d]) => (
                  <li key={key} className="flex min-h-14 items-center gap-3 px-4 py-2 text-sm md:px-5">
                    <Smartphone className="size-5 shrink-0 text-muted" aria-hidden />
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{d.name}</span>
                      <span className="block text-muted">
                        {ordersLabel(d.count)}
                        {d.imei && ` · IMEI / série ${d.imei}`}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-4 py-4 text-sm text-muted md:px-5">Nenhum ainda.</p>
            )}
          </Card>

          {!erased && <RemoveCustomer c={c} open={open} warranties={warranties.length} />}
        </div>
      </div>
    </>
  );
}

function Info({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <dt className="text-muted">{label}</dt>
      <dd className="mt-0.5 font-medium break-words whitespace-pre-line">{value || "Não informado"}</dd>
    </div>
  );
}

/** Sem OS: exclui. Com OS: só apaga os dados pessoais (LGPD), porque os valores precisam ficar. */
function RemoveCustomer({ c, open, warranties }: { c: CustomerRecord; open: number; warranties: number }) {
  const router = useRouter();
  const action = useAction();

  const remove = async () => {
    if (!(await confirmDialog({ title: `Excluir "${c.name}"?`, message: "O cadastro some da lista. Não dá para desfazer.", confirmLabel: "Excluir", danger: true }))) return;
    if (await action.run(() => adminActions.deleteServiceCustomer(c.id))) router.replace(back.href);
  };

  const erase = async () => {
    const sure = await confirmDialog({
      title: "Apagar os dados pessoais?",
      message:
        `Some o nome, o telefone, o CPF, o e-mail, o IMEI, as anotações e as fotos do cadastro, dos orçamentos com este telefone e de ${c.orders.length === 1 ? "1 OS" : `${c.orders.length} OS`}. ` +
        "Ficam o aparelho, o defeito, o laudo, as datas e os valores." +
        (warranties ? `\n\nAtenção: ${warranties === 1 ? "1 OS ainda está" : `${warranties} OS ainda estão`} na garantia, e o cliente não vai mais conseguir consultar pelo site.` : "") +
        "\n\nNão dá para desfazer.",
      confirmLabel: "Apagar dados",
      danger: true,
    });
    if (sure) await action.run(() => adminActions.anonymizeServiceCustomer(c.id, c.orders.map((o) => o.id)));
  };

  return (
    <Card title={c.orders.length ? "Privacidade (LGPD)" : "Excluir cadastro"}>
      <div className="space-y-3 px-4 py-4 text-sm md:px-5">
        {c.orders.length ? (
          <>
            <p className="text-muted">
              {open
                ? "Cliente com OS não pode ser excluído. Para apagar os dados pessoais, encerre antes as OS em aberto."
                : "Cliente com OS não pode ser excluído. Se ele pedir, apague os dados pessoais: os valores continuam nas contas."}
            </p>
            <button type="button" onClick={erase} disabled={open > 0 || action.pending} className={`${btn.danger} w-full`}>
              <Eraser className="size-4" aria-hidden /> {action.pending ? "Apagando…" : "Apagar dados pessoais"}
            </button>
          </>
        ) : (
          <button type="button" onClick={remove} disabled={action.pending} className={`${btn.danger} w-full`}>
            <Trash2 className="size-4" aria-hidden /> {action.pending ? "Excluindo…" : "Excluir cliente"}
          </button>
        )}
        {action.error && <p role="alert" className="font-medium text-red-700 dark:text-red-300">{action.error}</p>}
      </div>
    </Card>
  );
}
