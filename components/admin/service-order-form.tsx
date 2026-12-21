"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Check, CheckCheck, ChevronDown, CircleCheck, MessageCircle, Plus, Wrench } from "lucide-react";
import { formatPrice } from "@/lib/format";
import { warrantyLabel } from "@/lib/warranty";
import { brands, normalize, suggestModels } from "@/lib/admin/device-models";
import { customerWhatsapp, dayKey, formatDay, formatDuration, moneyInput } from "@/lib/admin/format";
import { approvalLabel, checkValue, checklistItems, closedServiceStatuses, partType } from "@/lib/admin/labels";
import {
  formFrom,
  formFromQuote,
  fullChecklist,
  isValueLocked,
  needsAuthorization,
  newForm,
  toInput,
  totals,
  validateStep,
  type Checklist,
  type FormState,
  type Problem,
} from "@/lib/admin/service-form";
import { fetchCustomer, fetchCustomers, fetchOrderStock, fetchQuote, useDebounced, useRemote, type ServiceQuote } from "@/lib/admin/queries";
import { uploadServicePhotos } from "@/lib/admin/service-photos";
import { useAdminUser } from "@/lib/admin/session";
import { adminActions, errorMessage, useAdminData, useServiceOrder } from "@/lib/admin/store";
import type { AdminData, AdminUser, Approval, CheckValue, PartLine, PartType, ServiceOrder } from "@/lib/admin/types";
import { Combobox } from "./combobox";
import { PartsPicker } from "./parts-picker";
import { PaymentLines } from "./payment-lines";
import { serviceListReturn } from "./service-order-list";
import { PhotoPicker, type PickedPhoto } from "./service-order-photos";
import { PrintReceipt } from "./service-order-receipt";
import { AdminLoading, Card, ChoiceGroup, EmptyState, Field, LoadFailed, PageTitle, btn, inputClass, textareaClass } from "./ui";

type OnSaved = (saved: { id: string; number: number }, failedPhotos: number) => void;

/* ---------- Nova OS ---------- */

type Created = { id: string; number: number; failedPhotos: number };

export function NewServiceOrder() {
  // o Next guarda o estado das telas visitadas: entrar de novo em "Nova OS" precisa abrir um formulário limpo
  const { bfcacheId } = useRouter();
  const params = useSearchParams();
  const customerId = params.get("cliente") ?? "";
  const quoteId = params.get("orcamento") ?? "";
  const key = `${bfcacheId}?${customerId}&${quoteId}`;
  return quoteId ? <QuoteOrderSession key={key} quoteId={quoteId} /> : <NewServiceOrderSession key={key} customerId={customerId} />;
}

type Prefill = Partial<FormState>;

/** OS aberta a partir de um orçamento autorizado. */
function QuoteOrderSession({ quoteId }: { quoteId: string }) {
  const router = useRouter();
  const [created, setCreated] = useState<Created | null>(null);
  const { value, error, loading } = useRemote(quoteId, () => fetchQuote(quoteId));
  // salvar recarrega o painel: o formulário segue com o orçamento de quando abriu (o banco garante uma OS só)
  const [q, setQ] = useState<ServiceQuote | null>(null);
  if (value && !loading && !q) setQ(value);
  if (created) return <CreatedScreen created={created} onAnother={() => router.replace("/admin/os/nova")} />;
  if (!q && loading) return <AdminLoading />;
  const back = { href: "/admin/assistencia/orcamentos", label: "Orçamentos" };
  if (!q || q.orderId || q.state !== "autorizado" || q.erased) {
    return (
      <>
        <PageTitle title="Abrir OS do orçamento" back={back} />
        {error ? (
          <LoadFailed message={error} />
        ) : (
          <Card>
            <EmptyState icon={Wrench} title={q?.orderId ? `Este orçamento já virou a OS #${q.orderNumber}` : "Este orçamento não pode abrir OS"} text={q?.orderId ? undefined : "Só orçamento autorizado pelo cliente abre OS."} />
            {q?.orderId && <p className="pb-8 text-center"><Link href={`/admin/os/${q.orderId}`} className={btn.primary}>Ver a OS</Link></p>}
          </Card>
        )}
      </>
    );
  }
  return (
    <>
      <PageTitle title="Nova ordem de serviço" back={back} description={`Do orçamento autorizado de ${q.name}. Confira os dados antes de salvar.`} />
      <ServiceOrderForm
        prefill={formFromQuote(q)}
        quoteId={q.id}
        onSaved={(saved, failedPhotos) => {
          setCreated({ id: saved.id, number: saved.number, failedPhotos });
          window.scrollTo({ top: 0 });
        }}
      />
    </>
  );
}

/** `customerId`: aberta pela ficha do cliente, já com os dados dele. */
function NewServiceOrderSession({ customerId }: { customerId: string }) {
  const [created, setCreated] = useState<Created | null>(null);
  const [prefillId, setPrefillId] = useState(customerId);
  const { value: customer, error, loading } = useRemote(prefillId, async () => (prefillId ? fetchCustomer(prefillId) : null));
  if (created) {
    return (
      <CreatedScreen
        created={created}
        onAnother={() => {
          setPrefillId(""); // a próxima OS pode ser de outra pessoa
          setCreated(null);
        }}
      />
    );
  }
  if (prefillId && loading) return <AdminLoading />;
  const known = prefillId && customer && !customer.anonymizedAt ? customer : undefined;
  return (
    <>
      <PageTitle title="Nova ordem de serviço" back={known ? { href: `/admin/assistencia/clientes/${known.id}`, label: known.name } : { href: "/admin/os", label: "Ordens de serviço" }} />
      {prefillId && !known && (
        <p role="alert" className="mb-4 rounded-xl bg-amber-500/15 p-3 text-sm font-medium text-amber-800 dark:text-amber-300">
          Não deu para trazer os dados do cliente. {error ?? "O cadastro não existe mais."} Preencha abaixo.
        </p>
      )}
      <ServiceOrderForm
        prefill={known && { name: known.name, phone: known.phone, doc: known.doc ?? "" }}
        onSaved={(saved, failedPhotos) => {
          setCreated({ id: saved.id, number: saved.number, failedPhotos });
          window.scrollTo({ top: 0 });
        }}
      />
    </>
  );
}

function CreatedScreen({ created, onAnother }: { created: Created; onAnother: () => void }) {
  const so = useAdminData()?.serviceOrders.find((s) => s.id === created.id);
  const message =
    so &&
    `Olá ${so.customer.name.split(" ")[0]}, recebemos seu ${so.device.brand} ${so.device.model} na Sampaio Cell. Número da ordem de serviço: ${so.number}. Acompanhe pelo site com esse número e os 4 últimos dígitos do seu telefone: ${window.location.origin}/assistencia#consultar-os`;

  return (
    <Card className="mx-auto max-w-lg">
      <div className="space-y-5 p-6 text-center">
        <div role="status">
          <CircleCheck className="mx-auto size-14 text-emerald-600 dark:text-emerald-400" aria-hidden />
          <h1 className="mt-3 font-display text-2xl font-extrabold">
            OS nº <span className="tabular-nums">{created.number}</span> criada!
          </h1>
          <p className="mt-1 text-sm text-muted">Passe esse número para o cliente acompanhar o conserto pelo site.</p>
        </div>
        {created.failedPhotos > 0 && (
          <p role="alert" className="rounded-xl bg-amber-500/15 p-3 text-sm font-medium text-amber-800 dark:text-amber-300">
            {created.failedPhotos === 1 ? "1 foto não foi enviada." : `${created.failedPhotos} fotos não foram enviadas.`} A OS foi criada: abra a OS e envie de novo.
          </p>
        )}
        <div className="grid gap-2">
          {so && <PrintReceipt so={so} className={btn.primary} />}
          {so && (
            <a href={customerWhatsapp(so.customer.phone, message)} target="_blank" rel="noopener noreferrer" className={btn.secondary}>
              <MessageCircle className="size-4" aria-hidden /> Avisar no WhatsApp
            </a>
          )}
          <button type="button" onClick={onAnother} className={btn.secondary}>
            <Plus className="size-4" aria-hidden /> Cadastrar outra OS
          </button>
          <Link href={`/admin/os/${created.id}`} className={btn.ghost}>Ver a OS</Link>
        </div>
      </div>
    </Card>
  );
}

/* ---------- Editar OS ---------- */

export function EditServiceOrder({ id }: { id: string }) {
  // formulário novo a cada entrada: as peças do estoque precisam ser as de agora
  return <EditServiceOrderSession key={`${useRouter().bfcacheId}-${id}`} id={id} />;
}

function EditServiceOrderSession({ id }: { id: string }) {
  const router = useRouter();
  const { data, so, loading, error } = useServiceOrder(id);
  const stock = useRemote(id, () => fetchOrderStock(id));
  if (!data || loading || stock.loading) return <AdminLoading />;
  if (!so) return <ServiceOrderNotFound error={error} />;
  return (
    <>
      <PageTitle title={`Editar OS #${so.number}`} back={{ href: `/admin/os/${id}`, label: `OS #${so.number}` }} />
      <ServiceOrderForm so={so} parts={stock.value?.parts.filter((l) => !l.returnId)} onSaved={() => router.replace(`/admin/os/${id}`)} />
    </>
  );
}

export function ServiceOrderNotFound({ error }: { error?: string }) {
  return (
    <>
      <PageTitle title="OS não encontrada" back={{ href: serviceListReturn, label: "Ordens de serviço" }} />
      <Card>
        {error ? (
          <EmptyState icon={Wrench} title="Não deu para abrir a OS" text={error} />
        ) : (
          <EmptyState icon={Wrench} title="Esta OS não existe" text="Confira o número ou volte para a lista de OS." />
        )}
      </Card>
    </>
  );
}

/* ---------- Formulário ---------- */

const steps = ["Cliente e garantia", "Aparelho, defeito e prazos", "Valores e pagamento", "Fotos, checklist e conferência"];
const warrantyShortcuts = ["90", "180", "365"];

const isPhone = () => window.matchMedia("(max-width: 767.98px)").matches;

function ServiceOrderForm({ so, parts, prefill, quoteId, onSaved }: { so?: ServiceOrder; parts?: PartLine[]; prefill?: Prefill; quoteId?: string; onSaved: OnSaved }) {
  const data = useAdminData();
  const user = useAdminUser();
  if (!data || !user) return <AdminLoading />;
  return <FormBody data={data} user={user} so={so} parts={parts} prefill={prefill} quoteId={quoteId} onSaved={onSaved} />;
}

function FormBody({ data, user, so, parts, prefill, quoteId, onSaved }: { data: AdminData; user: AdminUser; so?: ServiceOrder; parts?: PartLine[]; prefill?: Prefill; quoteId?: string; onSaved: OnSaved }) {
  const [v, setV] = useState<FormState>(() => (so ? formFrom(so, parts) : { ...newForm(user), ...prefill }));
  const [clientSearch, setClientSearch] = useState("");
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const [step, setStep] = useState(1);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const busy = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);

  const set = (patch: Partial<FormState>) => {
    setV((prev) => ({ ...prev, ...patch }));
    setError("");
  };
  const locked = !!so && isValueLocked(so, data);
  const wizard = !so; // as etapas do celular são só na abertura
  const t = totals(v, data);
  /** No celular, só a etapa atual aparece. */
  const only = (n: number) => (wizard && step !== n ? "max-md:hidden" : "");

  /* Sugestões */
  const search = useDebounced(clientSearch);
  const clients = useRemote(search, async () => (search.length < 2 ? [] : (await fetchCustomers({ filter: "todos", search, sort: "recentes", limit: 8 })).items));
  // apagou a busca: some na hora, sem esperar o banco
  const clientOptions = clientSearch.trim().length < 2 ? [] : (clients.value ?? []).map((c) => ({ key: c.id, label: c.name, detail: c.phone }));
  const modelOptions = suggestModels(v.model, data.serviceOrders.map((s) => s.device)).map((m) => ({
    key: `${m.brand}|${m.model}`,
    label: m.model,
    detail: m.fromShop ? `${m.brand} · já atendido` : m.brand,
  }));
  const supplierText = normalize(v.supplier);
  const supplierOptions = data.serviceSuppliers
    .filter((s) => normalize(s.name).includes(supplierText) && normalize(s.name) !== supplierText)
    .slice(0, 8)
    .map((s) => ({ key: s.name, label: s.name, detail: s.category }));
  const newSupplier =
    !!supplierText && supplierText !== normalize(so?.supplier ?? "") && !data.serviceSuppliers.some((s) => normalize(s.name) === supplierText);
  const services = data.repairServices.filter((s) => s.active || s.id === v.serviceId);
  const service = services.find((s) => s.id === v.serviceId);
  const serviceInfo = [service?.estimatedMinutes && `Tempo estimado: ${formatDuration(service.estimatedMinutes)}.`, service?.description].filter(Boolean).join(" ");

  const pickClient = (id: string) => {
    const c = clients.value?.find((x) => x.id === id);
    if (c) set({ name: c.name, phone: c.phone, doc: c.doc ?? "" });
    setClientSearch("");
  };
  const pickModel = (key: string) => {
    const [brand, model] = key.split("|");
    set({ brand, model });
  };
  const pickService = (id: string) => {
    const s = data.repairServices.find((x) => x.id === id);
    if (!s) return set({ serviceId: "" });
    set({
      serviceId: id,
      amount: moneyInput(s.price),
      warrantyType: "loja",
      warrantyDays: String(s.warrantyDays),
      problem: v.problem.trim() ? v.problem : s.name,
    });
  };

  /* Etapas */
  const goTo = (n: number) => {
    setError("");
    setStep(n);
    formRef.current?.scrollIntoView({ block: "start" });
  };
  const showProblem = (p: Problem) => {
    setError(p.message);
    setStep(p.step);
    // depois que a etapa aparecer na tela
    setTimeout(() => {
      const el = document.getElementById(p.field);
      el?.scrollIntoView({ block: "center" });
      el?.focus({ preventScroll: true });
    });
  };
  const advance = () => {
    const problem = validateStep(step, v, data, so);
    if (problem) showProblem(problem);
    else goTo(Math.min(step + 1, 4));
  };

  const save = async () => {
    if (busy.current) return;
    for (const n of [1, 2, 3]) {
      const problem = validateStep(n, v, data, so);
      if (problem) return showProblem(problem);
    }
    busy.current = true;
    setError("");
    setStatus(so ? "Salvando…" : "Registrando ordem...");
    try {
      const saved = await adminActions.saveServiceOrder(so?.id ?? null, toInput(v, data, !so), quoteId);
      const failed = await uploadServicePhotos(saved.id, photos.map((p) => p.file), (n) => setStatus(`Enviando ${n} de ${photos.length}`));
      onSaved(saved, failed.length);
    } catch (e) {
      const message = errorMessage(e);
      setError(message.charAt(0).toUpperCase() + message.slice(1));
    } finally {
      busy.current = false;
      setStatus("");
    }
  };

  const saveLabel = status || (so ? "Salvar alterações" : "Finalizar e gerar OS");
  const errorBox = error && (
    <p role="alert" className="text-sm font-medium text-red-700 dark:text-red-300">{error}</p>
  );

  return (
    <form
      ref={formRef}
      noValidate
      className="scroll-mt-20"
      // Enter no celular avança a etapa; a OS só é salva pelo botão
      onSubmit={(e) => {
        e.preventDefault();
        if (wizard && step < 4 && isPhone()) advance();
      }}
    >
      {wizard && (
        <div className="mb-4 md:hidden">
          <p className="text-sm font-semibold" aria-live="polite">
            <span className="text-muted">Etapa {step} de 4 ·</span> {steps[step - 1]}
          </p>
          <div className="mt-2 flex gap-1" aria-hidden>
            {steps.map((s, i) => (
              <span key={s} className={`h-1.5 flex-1 rounded-full ${i < step ? "bg-brand-orange" : "bg-text/15"}`} />
            ))}
          </div>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_20rem] lg:items-start [&>*]:min-w-0">
        <div className="space-y-4">
          <Card title="Garantia" className={only(1)}>
            <div className="space-y-4 p-4 md:p-5">
              <ChoiceGroup
                label="Tipo de garantia"
                options={[
                  { value: "loja", label: "Garantia da loja" },
                  { value: "legal", label: "Só garantia legal" },
                ]}
                value={v.warrantyType}
                onChange={(warrantyType) => set({ warrantyType })}
                hint={
                  v.warrantyType === ""
                    ? "OS antiga: garantia de 3 meses. Escolha só se quiser mudar."
                    : v.warrantyType === "legal"
                      ? "90 dias, pelo Código de Defesa do Consumidor (art. 26)."
                      : undefined
                }
              />
              {v.warrantyType === "loja" && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <ChoiceGroup
                    label="Prazo"
                    options={warrantyShortcuts.map((d) => ({ value: d, label: `${d} dias` }))}
                    value={v.warrantyDays}
                    onChange={(warrantyDays) => set({ warrantyDays })}
                  />
                  <Field label="Outro prazo (dias)" hint="Mínimo de 90 dias (CDC, art. 26).">
                    <input id="os-garantia-dias" value={v.warrantyDays} onChange={(e) => set({ warrantyDays: e.target.value.replace(/\D/g, "") })} inputMode="numeric" autoComplete="off" className={inputClass} />
                  </Field>
                </div>
              )}
            </div>
          </Card>

          <Card title="01. Dados do cliente" className={only(1)}>
            <div className="grid gap-4 p-4 sm:grid-cols-2 md:p-5">
              {wizard && (
                <Combobox
                  id="os-buscar"
                  label="Buscar cliente"
                  hint={clients.error ?? (search.length >= 2 && clients.value?.length === 0 ? "Ninguém encontrado. Preencha os dados abaixo: o cliente é cadastrado ao salvar a OS." : "Cliente novo? Preencha os dados abaixo: ele é cadastrado ao salvar a OS.")}
                  value={clientSearch}
                  onChange={setClientSearch}
                  options={clientOptions}
                  onPick={pickClient}
                  placeholder="Nome, telefone ou CPF"
                  className="sm:col-span-2"
                />
              )}
              <Field label="Nome completo *">
                <input id="os-nome" value={v.name} onChange={(e) => set({ name: e.target.value })} required autoComplete="off" autoCapitalize="words" className={inputClass} />
              </Field>
              <Field label="WhatsApp / telefone *" hint="Com DDD. Os 4 últimos dígitos servem para a consulta no site.">
                <input id="os-telefone" value={v.phone} onChange={(e) => set({ phone: e.target.value })} required type="tel" inputMode="tel" placeholder="(85) 9 0000-0000" autoComplete="off" className={inputClass} />
              </Field>
              <Field label="CPF / CNPJ">
                <input id="os-cpf" value={v.doc} onChange={(e) => set({ doc: e.target.value })} inputMode="numeric" autoComplete="off" className={inputClass} />
              </Field>
            </div>
          </Card>

          <Card title="02. Aparelho, defeito e prazos" className={only(2)}>
            <div className="grid gap-4 p-4 sm:grid-cols-2 md:p-5">
              <Field label="Tipo *">
                <select value={v.type} onChange={(e) => set({ type: e.target.value as FormState["type"] })} className={inputClass}>
                  <option value="celular">Celular</option>
                  <option value="tablet">Tablet</option>
                </select>
              </Field>
              <Field label="Marca *">
                <select id="os-marca" value={v.brand} onChange={(e) => set({ brand: e.target.value })} className={inputClass}>
                  {(brands.includes(v.brand) ? brands : [...brands, v.brand]).map((b) => (
                    <option key={b}>{b}</option>
                  ))}
                </select>
              </Field>
              <Combobox id="os-modelo" label="Modelo *" value={v.model} onChange={(model) => set({ model })} options={modelOptions} onPick={pickModel} placeholder="Ex.: Galaxy A15" />
              <Field label="IMEI / nº de série">
                <input value={v.imei} onChange={(e) => set({ imei: e.target.value })} autoComplete="off" className={inputClass} />
              </Field>
              {!(so && closedServiceStatuses.includes(so.status)) && (
                <Field label="Senha de desbloqueio" hint="Senha ou padrão, para os testes. É apagada quando a OS é encerrada.">
                  <input id="os-senha" value={v.password} onChange={(e) => set({ password: e.target.value })} autoComplete="off" autoCapitalize="none" spellCheck={false} className={inputClass} />
                </Field>
              )}
              <Field label="Técnico responsável">
                <select id="os-tecnico" value={v.technicianId} onChange={(e) => set({ technicianId: e.target.value })} className={inputClass}>
                  <option value="">Não definido</option>
                  {data.staff.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </Field>
              <Field label="Data de abertura">
                <input id="os-abertura" type="date" value={v.openedOn} max={dayKey(new Date())} onChange={(e) => set({ openedOn: e.target.value })} className={inputClass} />
              </Field>
              <Field label="Previsão de entrega" hint={wizard ? "Sugestão: 3 dias úteis." : undefined}>
                <input id="os-previsao" type="date" value={v.dueDate} min={v.openedOn} onChange={(e) => set({ dueDate: e.target.value })} className={inputClass} />
              </Field>
              <Field label="Defeito relatado *" hint="O que o cliente contou." className="sm:col-span-2">
                <textarea id="os-defeito" value={v.problem} onChange={(e) => set({ problem: e.target.value })} required className={textareaClass} />
              </Field>
              <Field label="Diagnóstico inicial / laudo" hint="O que o técnico viu na bancada. Só a equipe vê." className="sm:col-span-2">
                <textarea value={v.diagnosis} onChange={(e) => set({ diagnosis: e.target.value })} className={textareaClass} />
              </Field>
              <Field label="Acessórios deixados" hint="Capinha, chip, cartão de memória, carregador…" className="sm:col-span-2">
                <input value={v.accessories} onChange={(e) => set({ accessories: e.target.value })} autoComplete="off" className={inputClass} />
              </Field>
              {wizard && (
                <Field label="Observações internas" hint="Só a equipe vê." className="sm:col-span-2">
                  <textarea value={v.internalNote} onChange={(e) => set({ internalNote: e.target.value })} className={textareaClass} />
                </Field>
              )}
            </div>
          </Card>

          <Card title="03. Valores, custos e pagamento" className={only(3)}>
            <div className="divide-y divide-line [&>*]:p-4 md:[&>*]:p-5">
              <fieldset disabled={locked} className="grid gap-4 disabled:opacity-60 sm:grid-cols-2">
                <SectionTitle title="Valor ao cliente" note={locked ? "OS já entregue: o valor não muda mais, para bater com o caixa." : undefined} />
                <Field label="Serviço do catálogo" hint={serviceInfo || "Preenche o valor e a garantia. Cadastre na tela Serviços."} className="sm:col-span-2">
                  <select id="os-servico" value={v.serviceId} onChange={(e) => pickService(e.target.value)} className={inputClass}>
                    <option value="">Nenhum</option>
                    {services.map((s) => (
                      <option key={s.id} value={s.id}>{s.name} ({formatPrice(s.price)})</option>
                    ))}
                  </select>
                </Field>
                <Field label="Valor do serviço (R$) *">
                  <input id="os-valor" value={v.amount} onChange={(e) => set({ amount: e.target.value })} inputMode="decimal" placeholder="0,00" autoComplete="off" className={`${inputClass} tabular-nums`} />
                </Field>
                <div className="flex items-end gap-2">
                  <Field label="Desconto" className="min-w-0 flex-1">
                    <input id="os-desconto" value={v.discount} onChange={(e) => set({ discount: e.target.value })} inputMode="decimal" placeholder="0" autoComplete="off" className={`${inputClass} tabular-nums`} />
                  </Field>
                  <select id="os-desconto-tipo" aria-label="Desconto em reais ou porcentagem" value={v.discountKind} onChange={(e) => set({ discountKind: e.target.value as FormState["discountKind"] })} className={`${inputClass} w-20! px-3!`}>
                    <option value="valor">R$</option>
                    <option value="pct">%</option>
                  </select>
                </div>
              </fieldset>

              <div className="grid gap-4 sm:grid-cols-2">
                <SectionTitle title="Custos internos" note="O cliente não vê." />
                <div className="sm:col-span-2">
                  {v.parts ? (
                    <PartsPicker id="os-pecas" lines={v.parts} onChange={(lines) => set({ parts: lines })} locked={locked || (!!so && closedServiceStatuses.includes(so.status))} />
                  ) : (
                    <p className="text-sm text-muted">Não deu para carregar as peças do estoque. Elas ficam como estão ao salvar.</p>
                  )}
                </div>
                <Field label="Outras peças (fora do estoque)" hint="Custo em R$ da peça pedida só para esta OS.">
                  <input id="os-custo" value={v.partsCost} onChange={(e) => set({ partsCost: e.target.value })} inputMode="decimal" placeholder="0,00" autoComplete="off" className={`${inputClass} tabular-nums`} />
                </Field>
                <Field label="Frete (R$)">
                  <input id="os-frete" value={v.partsShipping} onChange={(e) => set({ partsShipping: e.target.value })} inputMode="decimal" placeholder="0,00" autoComplete="off" className={`${inputClass} tabular-nums`} />
                </Field>
                <Combobox
                  id="os-fornecedor"
                  label="Fornecedor (outras peças)"
                  hint={newSupplier ? "Fornecedor novo: vai ser cadastrado ao salvar a OS." : "Escolha um cadastrado ou digite o nome de um novo."}
                  value={v.supplier}
                  onChange={(supplier) => set({ supplier })}
                  options={supplierOptions}
                  onPick={(supplier) => set({ supplier })}
                  className="sm:col-span-2"
                />
              </div>

              <div className="space-y-4">
                <SectionTitle title="Orçamento e peças" />
                <ChoiceGroup
                  label="Tipo de peça"
                  options={(Object.keys(partType) as PartType[]).map((k) => ({ value: k, label: partType[k] }))}
                  value={v.partType}
                  onChange={(k) => set({ partType: k, partAuthorized: false })}
                />
                {needsAuthorization(v.partType) && (
                  <label className="flex min-h-11 items-start gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm font-semibold">
                    <input id="os-autorizou" type="checkbox" checked={v.partAuthorized} onChange={(e) => set({ partAuthorized: e.target.checked })} className="mt-0.5 size-5 shrink-0 accent-brand-orange" />
                    O cliente autorizou o uso desta peça (CDC, arts. 21 e 70)
                  </label>
                )}
                <Field label="Aprovação do orçamento" hint="O orçamento vale por 10 dias.">
                  <select id="os-aprovacao" value={v.approval} onChange={(e) => set({ approval: e.target.value as Approval })} className={inputClass}>
                    {v.approval === "" && <option value="">Não informado (OS antiga)</option>}
                    {(Object.keys(approvalLabel) as Approval[]).map((k) => (
                      <option key={k} value={k}>{k === "aguardando" ? approvalLabel[k] : `Aprovado: ${approvalLabel[k]}`}</option>
                    ))}
                  </select>
                </Field>
              </div>

              <div id="os-pagamento" tabIndex={-1} className="space-y-4 outline-none!">
                <SectionTitle title="Pagamento previsto" note={locked ? undefined : "Opcional. É confirmado na entrega."} />
                {locked ? (
                  <p className="text-sm text-muted">{so?.payments.map((p) => `${p.label} (${formatPrice(p.charged)}${p.surcharge > 0 ? ", taxa repassada" : ""})`).join(" + ") || "Não informado."}</p>
                ) : (
                  <PaymentLines lines={v.payments} onChange={(payments) => set({ payments })} methods={data.paymentMethods} total={t.total} />
                )}
              </div>
            </div>
          </Card>

          {wizard && (
            <Card title="04. Fotos do aparelho" className={only(4)}>
              <div className="p-4 md:p-5">
                <PhotoPicker photos={photos} onChange={setPhotos} />
              </div>
            </Card>
          )}

          <ChecklistCard
            value={v.checklist}
            note={v.checklistNote}
            onChange={(checklist) => set({ checklist })}
            onNote={(checklistNote) => set({ checklistNote })}
            className={only(4)}
          />

          {wizard && (
            <Card title="Conferência" className={`${only(4)} md:hidden`}>
              <dl className="space-y-2 p-4 text-sm">
                <Row label="Cliente" value={`${v.name} · ${v.phone}`} />
                <Row label="Aparelho" value={`${v.brand} ${v.model}`} />
                <Row label="Garantia" value={v.warrantyType === "loja" ? warrantyLabel(Number(v.warrantyDays)) : "90 dias (legal)"} />
                {v.dueDate && <Row label="Previsão" value={formatDay(v.dueDate)} />}
                <Row label="Total" value={formatPrice(t.total)} strong />
              </dl>
            </Card>
          )}
        </div>

        <aside className="space-y-4 lg:sticky lg:top-6">
          <Card title="Resumo" className={only(3)}>
            <dl className="space-y-2 p-4 text-sm md:px-5">
              <Row label="Preço do serviço" value={formatPrice(t.subtotal)} />
              {t.discount > 0 && <Row label="Desconto" value={`− ${formatPrice(t.discount)}`} />}
              <Row label="Total ao cliente" value={formatPrice(t.total)} strong />
              {t.pay.surcharge > 0 && (
                <>
                  <Row label="Acréscimo (taxa repassada)" value={`+ ${formatPrice(t.pay.surcharge)}`} />
                  <Row label="Cliente paga" value={formatPrice(t.charged)} strong />
                </>
              )}
              <Row label="Taxas" value={`− ${formatPrice(t.pay.fees)}`} />
              <Row label="Líquido" value={formatPrice(t.net)} />
              <Row label="Custos (peças + frete)" value={`− ${formatPrice(t.costs)}`} />
              <Row
                label="Lucro estimado"
                value={`${formatPrice(t.profit)}${t.charged > 0 ? ` (${Math.round((t.profit / t.charged) * 100)}%)` : ""}`}
                strong
                danger={t.profit < 0}
              />
            </dl>
          </Card>

          <div className={`space-y-3 ${wizard ? "max-md:hidden" : ""}`}>
            {errorBox}
            <button type="button" onClick={() => void save()} disabled={!!status} className={`${btn.primary} w-full`}>
              <Check className="size-4" aria-hidden /> {saveLabel}
            </button>
            <Link href={so ? `/admin/os/${so.id}` : "/admin/os"} className={`${btn.ghost} w-full`}>Cancelar</Link>
          </div>
        </aside>
      </div>

      {wizard && (
        <div className="mt-4 space-y-3 md:hidden">
          {errorBox}
          <div className="flex gap-2">
            {step > 1 && (
              <button type="button" onClick={() => goTo(step - 1)} disabled={!!status} className={btn.secondary}>Voltar</button>
            )}
            {step < 4 ? (
              // chaves diferentes: sem isto, o React reaproveitaria o botão e um toque duplo em "Continuar" criaria a OS
              <button key="continuar" type="submit" className={`${btn.primary} flex-1`}>Continuar</button>
            ) : (
              <button key="finalizar" type="button" onClick={() => void save()} disabled={!!status} className={`${btn.primary} flex-1`}>
                <Check className="size-4" aria-hidden /> {saveLabel}
              </button>
            )}
          </div>
        </div>
      )}
    </form>
  );
}

function SectionTitle({ title, note }: { title: string; note?: string }) {
  return (
    <div className="sm:col-span-full">
      <h3 className="font-semibold">{title}</h3>
      {note && <p className="text-sm text-muted">{note}</p>}
    </div>
  );
}

/** Linha "nome: valor" dos resumos. */
export function Row({ label, value, strong, danger }: { label: string; value: string; strong?: boolean; danger?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 ${strong ? "text-base font-bold" : ""} ${danger ? "text-red-700 dark:text-red-300" : ""}`}>
      <dt className={strong ? "" : "text-muted"}>{label}</dt>
      <dd className="text-right tabular-nums">{value}</dd>
    </div>
  );
}

/* ---------- Checklist ---------- */

const checkOrder: CheckValue[] = ["ok", "defeito", "obs", "nao-testado"];
const checkClass: Record<CheckValue, string> = {
  ok: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300",
  defeito: "bg-red-500/12 text-red-700 dark:text-red-300",
  obs: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  "nao-testado": "bg-text/8 text-text",
};

function ChecklistCard({
  value,
  note,
  onChange,
  onNote,
  className,
}: {
  value: Checklist;
  note: string;
  onChange: (v: Checklist) => void;
  onNote: (v: string) => void;
  className: string;
}) {
  const [open, setOpen] = useState(false);
  const notOk = checklistItems.filter((c) => value[c.id] !== "ok").length;

  return (
    <Card
      title="05. Checklist de entrada"
      className={className}
      action={
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className={`${btn.ghost} -mr-3 px-3! max-md:hidden`}>
          {open ? "Recolher" : "Abrir"} <ChevronDown className={`size-4 ${open ? "rotate-180" : ""}`} aria-hidden />
        </button>
      }
    >
      <p className={`px-4 py-3 text-sm text-muted md:px-5 ${open ? "hidden" : "max-md:hidden"}`}>
        {notOk ? `${notOk} de ${checklistItems.length} itens fora do OK.` : "Todos os itens OK."}
      </p>
      <div className={`space-y-3 p-4 md:p-5 ${open ? "" : "md:hidden"}`}>
        <button type="button" onClick={() => onChange(fullChecklist("ok"))} className={btn.secondary}>
          <CheckCheck className="size-4" aria-hidden /> Marcar todos OK
        </button>
        <p className="text-xs text-muted">Toque no item para trocar: OK, Defeito, Com observação ou Não testado.</p>
        <ul className="grid gap-2 sm:grid-cols-2">
          {checklistItems.map((c) => {
            const current = value[c.id] ?? "nao-testado";
            return (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => onChange({ ...value, [c.id]: checkOrder[(checkOrder.indexOf(current) + 1) % checkOrder.length] })}
                  className={`pressable flex min-h-12 w-full items-center justify-between gap-3 rounded-xl px-4 text-left text-sm font-semibold ${checkClass[current]}`}
                >
                  <span>{c.label}</span>
                  <span className="text-xs">{checkValue[current].label}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <Field label="Observações do checklist">
          <input value={note} onChange={(e) => onNote(e.target.value)} autoComplete="off" placeholder="Ex.: tela trincada no canto" className={inputClass} />
        </Field>
      </div>
    </Card>
  );
}
