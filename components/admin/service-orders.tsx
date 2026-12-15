"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, MessageCircle, Pencil, Plus, Smartphone, Tablet, Wallet, Wrench } from "lucide-react";
import { formatPrice } from "@/lib/format";
import { warrantyEnd, warrantyLabel } from "@/lib/warranty";
import { paymentsToSave, resolvePayments, type PayLine } from "@/lib/admin/fees";
import { customerWhatsapp, formatDate, formatDateTime, formatDay, formatRelative } from "@/lib/admin/format";
import {
  approvalLabel,
  checkValue,
  checklistItems,
  closedServiceStatuses,
  openServiceStatuses,
  partType,
  publicStatusText,
  serviceFlow,
  serviceStatus,
} from "@/lib/admin/labels";
import { isInCash, paymentLinesOf } from "@/lib/admin/service-form";
import { adminActions, useAdminData } from "@/lib/admin/store";
import type { AdminData, CardMatch, ServiceOrder, ServiceStatus } from "@/lib/admin/types";
import { useAction } from "./use-action";
import { SearchBox } from "./orders";
import { CardCheck, serviceRows } from "./card-check";
import { PaymentLines } from "./payment-lines";
import { PointChargeDialog, canRegisterWithoutCharge, chargesOnTerminal, useTerminals } from "./point-charge";
import { Row, ServiceOrderNotFound } from "./service-order-form";
import { PhotoGallery } from "./service-order-photos";
import { PrintReceipt } from "./service-order-receipt";
import { confirmDialog } from "./dialogs";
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
    { value: "aguardando-peca", label: "Aguardando peça", count: count("aguardando-peca") },
    { value: "em-reparo", label: "Em reparo", count: count("em-reparo") },
    { value: "pronto", label: "Prontas", count: count("pronto") },
    { value: "entregue", label: "Entregues", count: count("entregue") },
    { value: "sem-conserto", label: "Sem conserto", count: count("sem-conserto") },
    { value: "cancelado", label: "Canceladas", count: count("cancelado") },
    { value: "todas", label: "Todas", count: count("todas") },
  ];

  return (
    <>
      <PageTitle
        title="Ordens de serviço"
        description="Aparelhos na assistência. O status aparece para o cliente na consulta do site."
        actions={
          <>
            <Link href="/admin/os/financeiro" className={btn.secondary}>
              <Wallet className="size-4" aria-hidden /> Caixa da assistência
            </Link>
            <Link href="/admin/os/nova" className={btn.blue}>
              <Plus className="size-4" aria-hidden /> Nova OS
            </Link>
          </>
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

/* ---------- Detalhe ---------- */

export function ServiceOrderDetail({ id }: { id: string }) {
  const data = useAdminData();
  if (!data) return <AdminLoading />;
  const so = data.serviceOrders.find((s) => s.id === id);
  if (!so) return <ServiceOrderNotFound />;

  const st = serviceStatus[so.status];
  const idx = serviceFlow.indexOf(so.status);
  const next = idx >= 0 && idx < serviceFlow.length - 1 ? serviceFlow[idx + 1] : undefined;
  const first = so.customer.name.split(" ")[0];
  const technician = data.staff.find((s) => s.id === so.technicianId)?.name;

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
        description={
          <>
            Aberta em {so.openedOn ? formatDay(so.openedOn) : formatDateTime(so.createdAt)}
            {so.dueDate && ` · previsão ${formatDay(so.dueDate)}`}
          </>
        }
        actions={<Badge tone={st.tone}>{st.label}</Badge>}
      />

      <div className="mb-4 flex flex-wrap gap-2">
        <Link href={`/admin/os/${so.id}/editar`} className={btn.secondary}>
          <Pencil className="size-4" aria-hidden /> Editar OS
        </Link>
        <PrintReceipt so={so} />
      </div>

      <StatusChanger key={`${so.id}-${so.status}`} so={so} next={next} data={data} />

      <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_20rem] [&>*]:min-w-0">
        <div className="space-y-4">
          <Card title="Aparelho e defeito">
            <dl className="grid gap-4 p-4 text-sm sm:grid-cols-2 md:p-5">
              <Info label="Aparelho" value={`${so.device.type === "tablet" ? "Tablet" : "Celular"} ${so.device.brand} ${so.device.model}`} />
              <Info label="IMEI / nº de série" value={so.device.imei || "Não informado"} />
              <Info label="Acessórios deixados" value={so.accessories || "Nenhum"} />
              <Info label="Técnico responsável" value={technician ?? "Não definido"} />
              {!closedServiceStatuses.includes(so.status) && <PasswordInfo password={so.device.password} />}
              <Info label="Defeito relatado" value={so.problem} wide />
              {so.diagnosis && <Info label="Diagnóstico / laudo (interno)" value={so.diagnosis} wide />}
            </dl>
          </Card>

          <ValuesCard so={so} matches={data.cardMatches.filter((m) => m.refKind === "os" && m.refId === so.id)} />

          {serviceRows(data, so).length > 0 && (
            <Card>
              <CardCheck rows={serviceRows(data, so)} data={data} className="space-y-4 p-4 md:px-5" />
            </Card>
          )}

          <Card title="Fotos do aparelho">
            <PhotoGallery serviceOrderId={so.id} />
          </Card>

          <ChecklistSummary so={so} />
          <NotesEditor key={so.id} so={so} />
        </div>

        <div className="space-y-4">
          <Card title="Cliente">
            <div className="space-y-1 px-4 py-3 text-sm md:px-5">
              <p className="font-semibold">{so.customer.name}</p>
              <p className="text-muted">{so.customer.phone}</p>
              {so.customer.doc && <p className="text-muted">CPF / CNPJ {so.customer.doc}</p>}
              <a href={customerWhatsapp(so.customer.phone, waMessage)} target="_blank" rel="noopener noreferrer" className={`${btn.secondary} mt-3 w-full`}>
                <MessageCircle className="size-4" aria-hidden />
                {so.status === "pronto" ? "Avisar que está pronto" : so.status === "aguardando-aprovacao" ? "Enviar orçamento" : "Chamar no WhatsApp"}
              </a>
            </div>
          </Card>

          <Card title="Garantia">
            <p className="px-4 py-3 text-sm md:px-5">
              {warrantyLabel(so.warrantyDays)}
              {so.warrantyType === "legal" && " (garantia legal)"}
              {so.deliveredAt ? (
                <>
                  , até <strong>{formatDate(warrantyEnd(so.deliveredAt, so.warrantyDays))}</strong>.
                </>
              ) : (
                ", contados da entrega."
              )}
            </p>
          </Card>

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
      <dd className="mt-0.5 font-medium whitespace-pre-line">{value}</dd>
    </div>
  );
}

/** A senha só aparece quando alguém pede (o cliente pode estar olhando a tela). */
function PasswordInfo({ password }: { password?: string }) {
  const [visible, setVisible] = useState(false);
  return (
    <div>
      <dt className="text-muted">Senha de desbloqueio</dt>
      <dd className="mt-0.5 flex items-center gap-2 font-medium">
        {password ? (visible ? password : "••••••") : "Não informada"}
        {password && (
          <button type="button" onClick={() => setVisible((x) => !x)} className="text-sm font-semibold text-accent-2 hover:underline">
            {visible ? "Esconder" : "Mostrar"}
          </button>
        )}
      </dd>
    </div>
  );
}

function ValuesCard({ so, matches }: { so: ServiceOrder; matches: CardMatch[] }) {
  const fees = so.payments.reduce((s, p) => s + p.fee, 0);
  const surcharge = so.payments.reduce((s, p) => s + p.surcharge, 0);
  const costs = (so.partsCost ?? 0) + (so.partsShipping ?? 0);
  const profit = (so.price ?? 0) + surcharge - fees - costs;
  return (
    <Card title="Valores e orçamento">
      <div className="divide-y divide-line text-sm [&>*]:p-4 md:[&>*]:px-5">
        <dl className="space-y-2">
          {so.serviceName && <Row label="Serviço" value={so.serviceName} />}
          {so.discount > 0 && so.subtotal !== undefined && (
            <>
              <Row label="Preço do serviço" value={formatPrice(so.subtotal)} />
              <Row label="Desconto" value={`− ${formatPrice(so.discount)}`} />
            </>
          )}
          <Row label="Total ao cliente" value={so.price !== undefined ? formatPrice(so.price) : "Sem valor"} strong />
          {surcharge > 0 && so.price !== undefined && (
            <>
              <Row label="Acréscimo (taxa repassada)" value={`+ ${formatPrice(surcharge)}`} />
              <Row label="Cliente pagou" value={formatPrice(so.price + surcharge)} strong />
            </>
          )}
          {so.payments.map((p, i) => (
            <Row
              key={i}
              label={p.label}
              value={`${formatPrice(p.charged)}${p.fee ? ` (taxa ${formatPrice(p.fee)}${p.surcharge > 0 ? ", repassada" : ""}${matches.some((m) => m.line === i) ? ", conferida" : ""})` : ""}`}
            />
          ))}
        </dl>
        {(so.partType || so.approval) && (
          <dl className="space-y-2">
            {so.partType && <Row label="Peça" value={`${partType[so.partType]}${so.partAuthorized ? " (autorizada pelo cliente)" : ""}`} />}
            {so.approval && (
              <Row
                label="Orçamento"
                value={so.approval === "aguardando" ? approvalLabel.aguardando : `Aprovado: ${approvalLabel[so.approval]}${so.approvedAt ? `, ${formatDateTime(so.approvedAt)}` : ""}`}
              />
            )}
          </dl>
        )}
        <dl className="space-y-2">
          <Row label="Custo da peça (interno)" value={formatPrice(so.partsCost ?? 0)} />
          {so.partsShipping !== undefined && <Row label="Frete da peça (interno)" value={formatPrice(so.partsShipping)} />}
          {so.supplier && <Row label="Fornecedor (interno)" value={so.supplier} />}
          {so.price !== undefined && <Row label="Lucro estimado" value={formatPrice(profit)} strong danger={profit < 0} />}
        </dl>
      </div>
    </Card>
  );
}

function ChecklistSummary({ so }: { so: ServiceOrder }) {
  const filled = Object.keys(so.checklist).length > 0;
  const notOk = checklistItems.filter((c) => so.checklist[c.id] !== "ok");
  return (
    <Card title="Checklist de entrada">
      <div className="space-y-3 p-4 text-sm md:px-5">
        {!filled ? (
          <p className="text-muted">Não preenchido.</p>
        ) : notOk.length === 0 ? (
          <p>Todos os {checklistItems.length} itens OK.</p>
        ) : (
          <>
            <ul className="space-y-2">
              {notOk.map((c) => {
                const value = checkValue[so.checklist[c.id] ?? "nao-testado"];
                return (
                  <li key={c.id} className="flex items-center justify-between gap-3">
                    <span className="font-medium">{c.label}</span>
                    <Badge tone={value.tone}>{value.label}</Badge>
                  </li>
                );
              })}
            </ul>
            {notOk.length < checklistItems.length && <p className="text-muted">Os outros {checklistItems.length - notOk.length} itens estão OK.</p>}
          </>
        )}
        {so.checklistNote && <p>Observações: {so.checklistNote}</p>}
      </div>
    </Card>
  );
}

/** Status em que o serviço só deveria estar com o orçamento aprovado. */
const needsApproval: ServiceStatus[] = ["aguardando-peca", "em-reparo", "pronto", "entregue"];

type PayItem = ReturnType<typeof resolvePayments>["items"][number];
type Confirmed = ReturnType<typeof paymentsToSave>;
type MachinePaid = { account: string; paymentId: string; methodId: string; amount: number };

function StatusChanger({ so, next, data }: { so: ServiceOrder; next?: ServiceStatus; data: AdminData }) {
  const [choice, setChoice] = useState<ServiceStatus>(next ?? so.status);
  const [note, setNote] = useState("");
  const [payments, setPayments] = useState<PayLine[]>(() => paymentLinesOf(so));
  const action = useAction();
  const { terminals } = useTerminals();
  /** Conferindo o modo da maquininha antes de entregar. */
  const [checking, setChecking] = useState(false);
  /** Formas já pagas na maquininha nesta entrega (posição da forma → pagamento). */
  const [paidOnMachine, setPaidOnMachine] = useState<Record<number, MachinePaid>>({});
  /** Cobrando na maquininha: as formas que faltam cobrar, uma de cada vez. */
  const [charging, setCharging] = useState<{ lines: number[]; pos: number; items: PayItem[]; confirmed: Confirmed } | null>(null);
  const needsPrice = choice === "entregue" && !so.price;
  // entregar lança o valor no caixa: antes, confirma como o cliente pagou
  const paying = choice === "entregue" && so.status !== "entregue" && so.price !== undefined && !isInCash(so, data);

  // alguma forma vai ser cobrada na maquininha ligada ao sistema
  const usesMachine = paying && payments.some((l) => chargesOnTerminal(data.paymentMethods.find((m) => m.id === l.methodId), terminals));

  /** Grava a entrega e liga as formas pagas na maquininha aos pagamentos (conferidas, com a taxa real). */
  const deliver = async (confirmed: Confirmed | undefined, paid: Record<number, MachinePaid>) => {
    await adminActions.setServiceStatus(so.id, choice, note.trim() || undefined, confirmed);
    for (const [line, p] of Object.entries(paid)) {
      // se a conferência falhar, a forma fica "a conferir" e dá para conferir na tela da OS
      await adminActions.confirmCardMatch({ refKind: "os", refId: so.id, line: Number(line), account: p.account, paymentId: p.paymentId }).catch(() => undefined);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (checking) return;
    let confirmed: Confirmed | undefined;
    let items: PayItem[] = [];
    if (paying) {
      const pay = resolvePayments(payments, data.paymentMethods, so.price!);
      if (pay.error) return action.setError(pay.error);
      if (!pay.items.length) return action.setError("Confirme a forma de pagamento.");
      confirmed = paymentsToSave(pay.items);
      items = pay.items;
    }
    if (
      so.approval === "aguardando" &&
      needsApproval.includes(choice) &&
      !(await confirmDialog({
        title: "Orçamento não aprovado",
        message: `O cliente ainda não aprovou o orçamento desta OS. Mudar para "${serviceStatus[choice].label}" mesmo assim?`,
        confirmLabel: "Mudar mesmo assim",
      }))
    ) {
      return;
    }
    // só vale o que foi pago para a mesma forma e o mesmo valor (se mudou a forma depois, cobra de novo)
    const paid = Object.fromEntries(
      Object.entries(paidOnMachine).filter(([i, p]) => items[Number(i)]?.methodId === p.methodId && items[Number(i)]?.charged === p.amount),
    );
    const toCharge = items
      .map((it, i) => i)
      .filter((i) => !paid[i] && chargesOnTerminal(data.paymentMethods.find((m) => m.id === items[i].methodId), terminals));
    if (toCharge.length) {
      action.setError("");
      setPaidOnMachine(paid);
      setCharging({ lines: toCharge, pos: 0, items, confirmed: confirmed! });
      return;
    }
    // as formas que ainda não foram pagas na maquininha vão ser só registradas
    setChecking(true);
    const check = await canRegisterWithoutCharge(
      items.filter((_, i) => !paid[i]).map((it) => data.paymentMethods.find((m) => m.id === it.methodId)),
    );
    setChecking(false);
    if (!check.ok) return action.setError(check.message ?? "");
    void action.run(() => deliver(confirmed, paid));
  };

  /** Uma forma foi paga na maquininha: vai para a próxima, ou grava a entrega se era a última. */
  const chargedLine = async (payment: { account: string; paymentId: string }) => {
    if (!charging) return;
    const line = charging.lines[charging.pos];
    const it = charging.items[line];
    const paid = { ...paidOnMachine, [line]: { ...payment, methodId: it.methodId, amount: it.charged } };
    setPaidOnMachine(paid);
    if (charging.pos + 1 < charging.lines.length) {
      setCharging({ ...charging, pos: charging.pos + 1 });
      return;
    }
    await deliver(charging.confirmed, paid);
    setCharging(null);
  };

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

        <form className="grid gap-3 sm:grid-cols-[14rem_1fr_auto] sm:items-end" onSubmit={submit}>
          <Field label="Mudar status para">
            <select id="os-status" value={choice} onChange={(e) => setChoice(e.target.value as ServiceStatus)} className={inputClass}>
              {[...serviceFlow, "sem-conserto" as const, "cancelado" as const].map((s) => (
                <option key={s} value={s}>{serviceStatus[s].label}</option>
              ))}
            </select>
          </Field>
          <Field label="Observação (opcional)">
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex.: trocado conector de carga" className={inputClass} />
          </Field>
          <button type="submit" disabled={choice === so.status || action.pending || checking} className={btn.primary}>
            <ArrowRight className="size-4" aria-hidden /> {action.pending || checking ? "Salvando…" : usesMachine ? "Cobrar e entregar" : "Atualizar"}
          </button>
          {paying && (
            <div className="rounded-xl border border-line p-4 max-sm:order-first sm:col-span-3 sm:row-start-1">
              <p className="mb-3 font-semibold">Como o cliente pagou {formatPrice(so.price!)}?</p>
              <PaymentLines lines={payments} onChange={setPayments} methods={data.paymentMethods} total={so.price!} />
              {Object.keys(paidOnMachine).length > 0 && (
                <p className="mt-3 rounded-xl bg-emerald-500/10 px-3 py-2 text-sm">
                  Já pago na maquininha: {Object.values(paidOnMachine).map((p) => formatPrice(p.amount)).join(" + ")}. Clique em Atualizar para concluir a entrega.
                </p>
              )}
            </div>
          )}
        </form>
        {charging && (() => {
          const line = charging.lines[charging.pos];
          const it = charging.items[line];
          return (
            <PointChargeDialog
              key={`${line}-${charging.pos}`}
              methodId={it.methodId}
              optionId={it.optionId}
              optionLabel={it.label.split(" · ").slice(1).join(" · ") || it.label}
              amount={it.charged}
              description={`Sampaio Cell · OS #${so.number}`}
              onPaid={chargedLine}
              onClose={() => setCharging(null)}
            />
          );
        })()}
        {action.error && <p role="alert" className="mt-2 text-sm font-medium text-red-700 dark:text-red-300">{action.error}</p>}
        <p className="mt-2 text-xs text-muted">
          {needsPrice
            ? "Atenção: esta OS está sem valor. Informe o valor em Editar OS para ela entrar no caixa ao ser entregue."
            : `O cliente verá: “${publicStatusText(choice, so.warrantyDays)}”`}
        </p>
      </div>
    </Card>
  );
}

function NotesEditor({ so }: { so: ServiceOrder }) {
  const [saved, setSaved] = useState(false);
  const action = useAction();

  return (
    <Card title="Recado e anotações">
      <form
        className="grid gap-4 p-4 md:p-5"
        onChange={() => setSaved(false)}
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const ok = await action.run(() =>
            adminActions.updateServiceNotes(so.id, {
              publicNote: String(f.get("publica") ?? "").trim() || undefined,
              internalNote: String(f.get("interna") ?? "").trim() || undefined,
            }),
          );
          setSaved(ok);
        }}
      >
        <Field label="Recado para o cliente" hint="Aparece na consulta de OS do site.">
          <textarea name="publica" defaultValue={so.publicNote} className={textareaClass} />
        </Field>
        <Field label="Anotações internas" hint="Só a equipe vê.">
          <textarea name="interna" defaultValue={so.internalNote} className={textareaClass} />
        </Field>
        <div className="flex items-center gap-3">
          <button type="submit" disabled={action.pending} className={btn.secondary}>
            {action.pending ? "Salvando…" : "Salvar"}
          </button>
          <span role="status" className={`text-sm ${action.error ? "text-red-700 dark:text-red-300" : "text-muted"}`}>
            {action.error || (saved ? "Salvo!" : "")}
          </span>
        </div>
      </form>
    </Card>
  );
}
