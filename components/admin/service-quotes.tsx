"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { CircleCheck, Copy, Files, FileText, MessageCircle, Pencil, Plus, Trash2, Wrench } from "lucide-react";
import { formatPrice } from "@/lib/format";
import { optionName, quoteMessage, quotePath, type QuoteState } from "@/lib/quotes";
import { brands, suggestModels } from "@/lib/admin/device-models";
import { customerWhatsapp, formatDateTime, formatDay, formatRelative, moneyInput, parseMoney } from "@/lib/admin/format";
import type { Tone } from "@/lib/admin/labels";
import { fetchCustomers, fetchQuotes, useDebounced, useRemote, type QuoteFilter, type ServiceQuote } from "@/lib/admin/queries";
import { adminActions, useAdminData } from "@/lib/admin/store";
import { Combobox } from "./combobox";
import { confirmDialog } from "./dialogs";
import { SearchBox } from "./orders";
import { useAction } from "./use-action";
import { AdminLoading, Badge, Card, ChoiceGroup, EmptyState, Field, FilterPills, ListFooter, LoadFailed, PageTitle, btn, iconBtn, inputClass, textareaClass } from "./ui";

const PAGE = 30;
const filters: { value: QuoteFilter; label: string }[] = [
  { value: "todos", label: "Todos" },
  { value: "aguardando", label: "Aguardando" },
  { value: "autorizado", label: "Autorizados" },
  { value: "recusado", label: "Recusados" },
  { value: "vencido", label: "Vencidos" },
];
const states: Record<QuoteState, { label: string; tone: Tone }> = {
  aguardando: { label: "Aguardando", tone: "warning" },
  autorizado: { label: "Autorizado", tone: "success" },
  recusado: { label: "Recusado", tone: "danger" },
  vencido: { label: "Vencido", tone: "neutral" },
};

/** Orçamentos pelo WhatsApp, antes de o aparelho chegar. */
export function ServiceQuotesPage() {
  return <ServiceQuotes key={`${useRouter().bfcacheId}?${useSearchParams()}`} />;
}

type Editing = { from?: ServiceQuote; copy?: boolean };

function ServiceQuotes() {
  const params = useSearchParams();
  const ready = !!useAdminData();
  const [filter, setFilter] = useState<QuoteFilter>(() => filters.find((f) => f.value === params.get("filtro"))?.value ?? "todos");
  const [text, setText] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const [editing, setEditing] = useState<Editing | null>(null);
  /** Recém-salvo: mostra os botões de enviar em destaque. */
  const [saved, setSaved] = useState<ServiceQuote | null>(null);
  const search = useDebounced(text);
  const query = { filter, search, limit };
  const { value: result, error, loading } = useRemote(JSON.stringify(query), () => fetchQuotes(query));
  if (!ready) return <AdminLoading />;

  const edit = (e: Editing | null) => {
    setSaved(null);
    setEditing(e);
    if (e) window.scrollTo({ top: 0 });
  };

  return (
    <>
      <PageTitle
        title="Orçamentos"
        description="Passe o preço pelo WhatsApp antes de o aparelho chegar. O cliente autoriza pelo link."
        actions={
          <button type="button" onClick={() => edit({})} className={btn.primary}>
            <Plus className="size-4" aria-hidden /> Novo orçamento
          </button>
        }
      />

      {editing && (
        <Card title={editing.from && !editing.copy ? "Editar orçamento" : "Novo orçamento"} className="mb-4">
          <QuoteEditor
            key={`${editing.from?.id}-${editing.copy}`}
            from={editing.from}
            copy={editing.copy}
            onClose={() => edit(null)}
            onSaved={(q) => {
              setEditing(null);
              setSaved(q);
              window.scrollTo({ top: 0 });
            }}
          />
        </Card>
      )}

      {saved && (
        <Card className="mb-4">
          <div role="status" className="space-y-3 p-4 md:p-5">
            <p className="flex items-center gap-2 font-semibold">
              <CircleCheck className="size-5 text-emerald-600 dark:text-emerald-400" aria-hidden /> Orçamento de {saved.name} salvo. Agora envie para o cliente.
            </p>
            <div className="flex flex-wrap gap-2">
              <SendButtons q={saved} primary />
              <button type="button" onClick={() => setSaved(null)} className={btn.ghost}>Fechar</button>
            </div>
          </div>
        </Card>
      )}

      <div className="mb-4 space-y-3">
        <SearchBox value={text} onChange={(t) => { setText(t); setLimit(PAGE); }} placeholder="Buscar por cliente, telefone, aparelho ou serviço" />
        <FilterPills label="Filtrar orçamentos" options={filters.map((f) => ({ ...f, count: result?.counts[f.value] }))} value={filter} onChange={(f) => { setFilter(f); setLimit(PAGE); }} />
      </div>

      {error && <LoadFailed message={error} className="mb-4" />}
      {(result || !error) && (
        <Card>
          {!result ? (
            <p className="px-4 py-10 text-center text-sm text-muted" aria-busy="true">Buscando os orçamentos…</p>
          ) : result.items.length ? (
            <>
              <ul className={`divide-y divide-line ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
                {result.items.map((q) => (
                  <QuoteRow key={`${q.id}-${q.state}`} q={q} onEdit={edit} />
                ))}
              </ul>
              <ListFooter shown={result.items.length} total={result.total} loading={loading} onMore={() => setLimit((l) => l + PAGE)} />
            </>
          ) : search || filter !== "todos" ? (
            <EmptyState icon={FileText} title="Nenhum orçamento aqui" text="Mude o filtro ou a busca." />
          ) : (
            <EmptyState icon={FileText} title="Nenhum orçamento ainda" text="Faça o primeiro em “Novo orçamento” e envie pelo WhatsApp." />
          )}
        </Card>
      )}
    </>
  );
}

/* ---------- Enviar ---------- */

function SendButtons({ q, primary = false }: { q: ServiceQuote; primary?: boolean }) {
  const [copied, setCopied] = useState<"" | "ok" | "falhou">("");
  const link = `${window.location.origin}${quotePath(q.token)}`;
  const cls = primary ? "" : " px-3!";
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied("ok");
      setTimeout(() => setCopied(""), 2500);
    } catch {
      setCopied("falhou"); // navegador sem permissão: mostra o link para copiar à mão
    }
  };
  return (
    <>
      <a href={customerWhatsapp(q.phone, quoteMessage(q, link))} target="_blank" rel="noopener noreferrer" className={`${primary ? btn.primary : btn.ghost}${cls}`}>
        <MessageCircle className="size-4" aria-hidden /> Enviar no WhatsApp
      </a>
      <button type="button" onClick={copy} className={`${primary ? btn.secondary : btn.ghost}${cls}`}>
        <Copy className="size-4" aria-hidden /> <span aria-live="polite">{copied === "ok" ? "Link copiado" : "Copiar link"}</span>
      </button>
      {copied === "falhou" && <input readOnly value={link} aria-label="Link do orçamento" autoFocus onFocus={(e) => e.target.select()} className={inputClass} />}
    </>
  );
}

/* ---------- Linha ---------- */

function QuoteRow({ q, onEdit }: { q: ServiceQuote; onEdit: (e: Editing) => void }) {
  const [answering, setAnswering] = useState(false);
  const action = useAction();
  const prices = q.options.map((o) => o.price);
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  const small = `${btn.ghost} px-3!`;

  const remove = async () => {
    const sure = await confirmDialog({
      title: "Apagar este orçamento?",
      message: `${q.name}, ${q.service}.${q.state === "aguardando" ? " O link enviado para de funcionar." : ""} Não dá para desfazer.`,
      confirmLabel: "Apagar",
      danger: true,
    });
    if (sure) await action.run(() => adminActions.deleteQuote(q.id));
  };

  return (
    <li className="px-4 py-3 md:px-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold wrap-anywhere">{q.name}</p>
          <p className="text-sm text-muted wrap-anywhere">{q.service} · {q.brand} {q.model}</p>
          <p className="text-sm text-muted">
            {q.state === "autorizado" && q.answeredAt && `${q.answeredBy === "cliente" ? "Autorizado pelo link" : `Registrado por ${q.answeredBy}`} em ${formatDateTime(q.answeredAt)}`}
            {q.state === "recusado" && q.answeredAt && `${q.answeredBy === "cliente" ? "Recusado pelo link" : `Registrado por ${q.answeredBy}`} em ${formatDateTime(q.answeredAt)}`}
            {q.state === "aguardando" && `Criado ${formatRelative(q.createdAt)} · ${q.validUntil ? `válido até ${formatDay(q.validUntil)}` : "sem validade"}`}
            {q.state === "vencido" && (q.validUntil ? `Venceu em ${formatDay(q.validUntil)}` : "Link expirado")}
          </p>
          {q.refuseReason && <p className="mt-1 text-sm whitespace-pre-line wrap-anywhere">Motivo: {q.refuseReason}</p>}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1 text-right">
          <Badge tone={states[q.state].tone}>{states[q.state].label}</Badge>
          <span className="text-sm font-semibold tabular-nums">
            {q.chosen !== null ? formatPrice(q.options[q.chosen].price) : low === high ? formatPrice(low) : <>{formatPrice(low)}<br />a {formatPrice(high)}</>}
          </span>
          {q.chosen !== null && q.options[q.chosen].quality && <span className="max-w-32 text-xs text-muted wrap-anywhere">{q.options[q.chosen].quality}</span>}
        </div>
      </div>

      {answering ? (
        <AnswerForm q={q} onClose={() => setAnswering(false)} />
      ) : (
        <div className="mt-1 -ml-3 flex flex-wrap gap-1">
          {q.state === "aguardando" && (
            <>
              <SendButtons q={q} />
              <button type="button" onClick={() => setAnswering(true)} className={small}><CircleCheck className="size-4" aria-hidden /> Registrar resposta</button>
              <button type="button" onClick={() => onEdit({ from: q })} className={small}><Pencil className="size-4" aria-hidden /> Editar</button>
            </>
          )}
          {q.orderId ? (
            <Link href={`/admin/os/${q.orderId}`} className={small}><Wrench className="size-4" aria-hidden /> Ver OS #{q.orderNumber}</Link>
          ) : (
            q.state === "autorizado" && !q.erased && <Link href={`/admin/os/nova?orcamento=${q.id}`} className={`${btn.primary} ml-3`}><Wrench className="size-4" aria-hidden /> Abrir OS</Link>
          )}
          {(q.state === "recusado" || q.state === "vencido") && !q.erased && (
            <button type="button" onClick={() => onEdit({ from: q, copy: true })} className={small}><Files className="size-4" aria-hidden /> Novo com os mesmos dados</button>
          )}
          {!q.orderId && (
            <button type="button" onClick={remove} disabled={action.pending} className={small}><Trash2 className="size-4" aria-hidden /> Apagar</button>
          )}
        </div>
      )}
      {action.error && <p role="alert" className="text-sm font-medium text-red-700 dark:text-red-300">{action.error}</p>}
    </li>
  );
}

/** O cliente respondeu por mensagem ou no balcão. */
function AnswerForm({ q, onClose }: { q: ServiceQuote; onClose: () => void }) {
  const [choice, setChoice] = useState("");
  const [reason, setReason] = useState("");
  const action = useAction();
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!choice) return action.setError("Escolha o que o cliente respondeu.");
    const option = choice === "recusou" ? null : Number(choice);
    // ao salvar, a linha muda de situação e este formulário some
    await action.run(() => adminActions.registerQuoteAnswer(q.id, option, reason));
  };
  return (
    <form onSubmit={submit} noValidate className="mt-3 space-y-4 rounded-xl border border-line p-4">
      <ChoiceGroup
        label="O que o cliente respondeu?"
        options={[...q.options.map((o, i) => ({ value: String(i), label: `${optionName(q.options, i)}: ${formatPrice(o.price)}` })), { value: "recusou", label: "Recusou" }]}
        value={choice}
        onChange={(c) => { setChoice(c); action.setError(""); }}
        hint="Depois de registrada, a resposta não muda mais."
      />
      {choice === "recusou" && (
        <Field label="Motivo (opcional)">
          <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} autoComplete="off" className={inputClass} />
        </Field>
      )}
      {action.error && <p role="alert" className="text-sm font-medium text-red-700 dark:text-red-300">{action.error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={action.pending} className={btn.primary}>{action.pending ? "Salvando…" : "Salvar resposta"}</button>
        <button type="button" onClick={onClose} className={btn.ghost}>Cancelar</button>
      </div>
    </form>
  );
}

/* ---------- Formulário ---------- */

type OptionState = { key: number; quality: string; price: string; description: string };
const validities = [
  { value: "3", label: "3 dias" },
  { value: "7", label: "7 dias" },
  { value: "15", label: "15 dias" },
  { value: "30", label: "30 dias" },
  { value: "sem", label: "Sem validade" },
];

/** `copy`: começa com os dados de `from`, mas cria um orçamento novo. */
function QuoteEditor({ from, copy = false, onClose, onSaved }: { from?: ServiceQuote; copy?: boolean; onClose: () => void; onSaved: (q: ServiceQuote) => void }) {
  const data = useAdminData();
  const isNew = !from || copy;
  const [newId] = useState(() => (isNew ? globalThis.crypto?.randomUUID?.() : undefined));
  const [v, setV] = useState({
    name: from?.name ?? "",
    phone: from?.phone ?? "",
    deviceType: from?.deviceType ?? ("celular" as const),
    brand: from?.brand ?? "Samsung",
    model: from?.model ?? "",
    serviceId: from?.serviceId ?? "",
    service: from?.service ?? "",
    warrantyDays: String(from?.warrantyDays ?? 90),
    gift: from?.gift ?? "",
    payment: from ? (from.payment ?? "") : "Pix, dinheiro ou cartão",
    note: from?.note ?? "",
    valid: from ? String(from.validDays ?? "sem") : "7",
  });
  const [options, setOptions] = useState<OptionState[]>(() =>
    from
      ? from.options.map((o, key) => ({ key, quality: o.quality ?? "", price: moneyInput(o.price), description: o.description ?? "" }))
      : [{ key: 0, quality: "", price: "", description: "" }],
  );
  const [clientSearch, setClientSearch] = useState("");
  const action = useAction();
  const set = (patch: Partial<typeof v>) => {
    setV((p) => ({ ...p, ...patch }));
    action.setError("");
  };
  const setOption = (key: number, patch: Partial<OptionState>) => setOptions((all) => all.map((o) => (o.key === key ? { ...o, ...patch } : o)));

  const search = useDebounced(clientSearch);
  const clients = useRemote(search, async () => (search.length < 2 ? [] : (await fetchCustomers({ filter: "todos", search, sort: "recentes", limit: 8 })).items));
  const clientOptions = clientSearch.trim().length < 2 ? [] : (clients.value ?? []).map((c) => ({ key: c.id, label: c.name, detail: c.phone }));
  if (!data) return null;
  const services = data.repairServices.filter((s) => s.active || s.id === v.serviceId);

  const pickService = (id: string) => {
    const s = services.find((x) => x.id === id);
    if (!s) return set({ serviceId: "" });
    set({ serviceId: id, service: s.name, warrantyDays: String(s.warrantyDays) });
    // o preço do catálogo só preenche a primeira opção se ela estiver vazia
    setOptions((all) => all.map((o, i) => (i === 0 && !o.price.trim() ? { ...o, price: moneyInput(s.price) } : o)));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const digits = v.phone.replace(/\D/g, "").length;
    const warrantyDays = Number(v.warrantyDays);
    const parsed = options.map((o) => ({ quality: o.quality, price: parseMoney(o.price) ?? 0, description: o.description }));
    if (!v.name.trim()) return action.setError("Informe o nome do cliente.");
    if (digits < 10 || digits > 13) return action.setError("Informe o WhatsApp com DDD.");
    if (!v.model.trim()) return action.setError("Informe o modelo do aparelho.");
    if (!v.service.trim()) return action.setError("Informe o serviço.");
    if (!(warrantyDays >= 90 && warrantyDays <= 3650)) return action.setError("A garantia precisa ter no mínimo 90 dias (CDC, art. 26).");
    if (parsed.some((o) => !(o.price > 0))) return action.setError("Cada opção precisa de um valor maior que zero.");
    let quote: ServiceQuote | undefined;
    const ok = await action.run(async () => {
      quote = await adminActions.saveQuote(isNew ? null : from.id, {
        newId, name: v.name, phone: v.phone, deviceType: v.deviceType, brand: v.brand, model: v.model, serviceId: v.serviceId || null, service: v.service,
        warrantyDays, gift: v.gift, payment: v.payment, note: v.note, validDays: v.valid === "sem" ? null : Number(v.valid), options: parsed,
      });
    });
    if (ok && quote) onSaved(quote);
  };

  return (
    <form onSubmit={submit} noValidate className="grid gap-4 p-4 sm:grid-cols-2 md:p-5">
      <Combobox
        id="orc-buscar"
        label="Buscar cliente"
        hint="Cliente novo? Preencha abaixo."
        value={clientSearch}
        onChange={setClientSearch}
        options={clientOptions}
        onPick={(id) => {
          const c = clients.value?.find((x) => x.id === id);
          if (c) set({ name: c.name, phone: c.phone });
          setClientSearch("");
        }}
        placeholder="Nome, telefone ou CPF"
        className="sm:col-span-2"
      />
      <Field label="Cliente *">
        <input value={v.name} onChange={(e) => set({ name: e.target.value })} autoComplete="off" autoCapitalize="words" className={inputClass} />
      </Field>
      <Field label="WhatsApp *">
        <input value={v.phone} onChange={(e) => set({ phone: e.target.value })} type="tel" inputMode="tel" placeholder="(85) 9 0000-0000" autoComplete="off" className={inputClass} />
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Tipo">
          <select value={v.deviceType} onChange={(e) => set({ deviceType: e.target.value as "celular" | "tablet" })} className={inputClass}>
            <option value="celular">Celular</option>
            <option value="tablet">Tablet</option>
          </select>
        </Field>
        <Field label="Marca *">
          <select value={v.brand} onChange={(e) => set({ brand: e.target.value })} className={inputClass}>
            {[...new Set([...brands, v.brand])].map((b) => (
              <option key={b}>{b}</option>
            ))}
          </select>
        </Field>
      </div>
      <Combobox
        id="orc-modelo"
        label="Modelo *"
        value={v.model}
        onChange={(model) => set({ model })}
        options={suggestModels(v.model, data.serviceOrders.map((s) => s.device)).map((m) => ({ key: `${m.brand}|${m.model}`, label: m.model, detail: m.brand }))}
        onPick={(key) => {
          const [brand, model] = key.split("|");
          set({ brand, model });
        }}
        placeholder="Ex.: Galaxy A15"
      />
      <Field label="Serviço do catálogo">
        <select value={v.serviceId} onChange={(e) => pickService(e.target.value)} className={inputClass}>
          <option value="">Nenhum</option>
          {services.map((s) => (
            <option key={s.id} value={s.id}>{s.name} ({formatPrice(s.price)})</option>
          ))}
        </select>
      </Field>
      <Field label="Serviço *" hint="É o nome que o cliente vê.">
        <input value={v.service} onChange={(e) => set({ service: e.target.value })} placeholder="Ex.: troca de tela" autoComplete="off" className={inputClass} />
      </Field>

      <fieldset className="space-y-3 sm:col-span-2">
        <legend className="mb-1.5 text-sm font-semibold">Opções de preço * <span className="font-normal text-muted">(de 1 a 6)</span></legend>
        {options.map((o, i) => (
          <div key={o.key} className="grid grid-cols-2 gap-3 rounded-xl border border-line p-3 sm:grid-cols-[1fr_9rem_2fr_auto] sm:items-end">
            <Field label="Peça">
              <input value={o.quality} onChange={(e) => setOption(o.key, { quality: e.target.value })} list="orc-qualidades" maxLength={60} placeholder="Ex.: Original" autoComplete="off" className={inputClass} />
            </Field>
            <Field label="Valor (R$)">
              <input value={o.price} onChange={(e) => setOption(o.key, { price: e.target.value })} inputMode="decimal" placeholder="0,00" autoComplete="off" className={`${inputClass} tabular-nums`} />
            </Field>
            <Field label="Descrição" className="max-sm:col-span-2">
              <input value={o.description} onChange={(e) => setOption(o.key, { description: e.target.value })} maxLength={300} placeholder="Opcional. Ex.: mesma qualidade de fábrica" autoComplete="off" className={inputClass} />
            </Field>
            {options.length > 1 && (
              <button type="button" onClick={() => setOptions((all) => all.filter((x) => x.key !== o.key))} className={iconBtn} aria-label={`Tirar a opção ${i + 1}`}>
                <Trash2 className="size-4" aria-hidden />
              </button>
            )}
          </div>
        ))}
        <datalist id="orc-qualidades">
          {["Original", "Original retirada", "Incell", "OLED", "Compatível premium", "Compatível"].map((x) => (
            <option key={x} value={x} />
          ))}
        </datalist>
        {options.length < 6 && (
          <button type="button" onClick={() => setOptions((all) => [...all, { key: Math.max(...all.map((x) => x.key)) + 1, quality: "", price: "", description: "" }])} className={btn.secondary}>
            <Plus className="size-4" aria-hidden /> Outra opção
          </button>
        )}
      </fieldset>

      <Field label="Garantia (dias) *" hint="Mínimo de 90 dias.">
        <input value={v.warrantyDays} onChange={(e) => set({ warrantyDays: e.target.value.replace(/\D/g, "") })} inputMode="numeric" autoComplete="off" className={`${inputClass} tabular-nums`} />
      </Field>
      <Field label="Brinde">
        <input value={v.gift} onChange={(e) => set({ gift: e.target.value })} placeholder="Ex.: película grátis" autoComplete="off" className={inputClass} />
      </Field>
      <Field label="Formas de pagamento" className="sm:col-span-2">
        <input value={v.payment} onChange={(e) => set({ payment: e.target.value })} autoComplete="off" className={inputClass} />
      </Field>
      <Field label="Observação" hint="O cliente vê." className="sm:col-span-2">
        <textarea value={v.note} onChange={(e) => set({ note: e.target.value })} className={textareaClass} />
      </Field>
      <ChoiceGroup
        label="Validade"
        options={validities}
        value={v.valid}
        onChange={(valid) => set({ valid })}
        className="sm:col-span-2"
        hint={isNew ? "O link para de funcionar em 90 dias." : "Conta de novo a partir de hoje. O link continua o mesmo."}
      />
      {action.error && <p role="alert" className="text-sm font-medium text-red-700 sm:col-span-2 dark:text-red-300">{action.error}</p>}
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <button type="submit" disabled={action.pending} className={btn.primary}>{action.pending ? "Salvando…" : "Salvar orçamento"}</button>
        <button type="button" onClick={onClose} className={btn.ghost}>Cancelar</button>
      </div>
    </form>
  );
}
