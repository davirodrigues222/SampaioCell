"use client";

/** Cartões da tela da OS. */
import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Camera, ChevronRight, MessageCircle, Pencil, Phone, Plus, Smartphone, Tablet, X } from "lucide-react";
import { formatPrice } from "@/lib/format";
import { warrantyEnd, warrantyLabel } from "@/lib/warranty";
import { customerWhatsapp, formatDate, formatDateTime, formatDay } from "@/lib/admin/format";
import { approvalLabel, checkValue, checklistItems, closedServiceStatuses, partType, serviceStatus } from "@/lib/admin/labels";
import type { OrderStock } from "@/lib/admin/queries";
import type { ServicePhoto } from "@/lib/admin/service-photos";
import { adminActions } from "@/lib/admin/store";
import type { AdminData, CheckValue, ServiceOrder, ServiceReturn } from "@/lib/admin/types";
import { CardCheck, serviceRows } from "./card-check";
import { Row } from "./service-order-form";
import { returnsCost } from "./service-warranties";
import { useAction } from "./use-action";
import { Badge, Card, Field, btn, iconBtn, textareaClass } from "./ui";

/* ---------- Peças comuns ---------- */

/** Dados pessoais apagados (LGPD): o banco também não deixa editar. */
export const isErased = (so: ServiceOrder) => !so.customer.phone && so.customer.name === "Dados apagados";

/** Falta um dado: leva para a edição. Sem edição (dados apagados), só diz que não foi informado. */
function AddLink({ so, children = "Adicionar" }: { so: ServiceOrder; children?: React.ReactNode }) {
  if (isErased(so)) return <span className="font-normal text-muted">Não informado</span>;
  return (
    <Link
      href={`/admin/os/${so.id}/editar`}
      className="pressable relative inline-flex min-h-8 items-center gap-1 rounded-lg border border-dashed border-muted/60 px-2.5 text-xs font-semibold text-text after:absolute after:inset-x-0 after:-inset-y-1.5 hover:bg-text/5"
    >
      <Plus className="size-3.5" aria-hidden /> {children}
    </Link>
  );
}

/** Linha "nome ........ valor". */
function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-8 items-center justify-between gap-4">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className="min-w-0 text-right font-semibold break-words">{children}</dd>
    </div>
  );
}

function Avatar({ name, small }: { name: string; small?: boolean }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("");
  return (
    <span aria-hidden className={`inline-flex shrink-0 items-center justify-center rounded-full bg-brand-blue/12 font-bold text-accent-2 ${small ? "size-7 text-xs" : "size-11"}`}>
      {initials || "?"}
    </span>
  );
}

const pad = "p-4 text-sm md:p-5";
const section = "mt-4 space-y-2 border-t border-line pt-3";

/* ---------- Valor ---------- */

export function ValuesCard({ so, data, returns, stock }: { so: ServiceOrder; data: AdminData; returns: ServiceReturn[]; stock?: OrderStock }) {
  const matches = data.cardMatches.filter((m) => m.refKind === "os" && m.refId === so.id);
  const rows = serviceRows(data, so);
  const fees = so.payments.reduce((s, p) => s + p.fee, 0);
  const surcharge = so.payments.reduce((s, p) => s + p.surcharge, 0);
  const costs = (so.partsCost ?? 0) + (so.partsShipping ?? 0) + so.stockCost;
  const lines = stock?.parts.filter((l) => !l.returnId) ?? [];
  const warranty = returnsCost(returns);
  const profit = (so.price ?? 0) + surcharge - fees - costs - warranty;
  // uma forma só, sem taxa: o selo já diz tudo
  const listPayments = so.payments.length > 1 || fees > 0 || surcharge > 0 || matches.length > 0;

  return (
    <Card>
      <div className={pad}>
        <p className="text-muted">Total ao cliente</p>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          {so.price !== undefined ? (
            <p className="font-display text-3xl font-extrabold tracking-tight tabular-nums">{formatPrice(so.price)}</p>
          ) : (
            <>
              <p className="text-xl font-bold text-muted">Sem valor</p>
              <AddLink so={so}>Informar valor</AddLink>
            </>
          )}
          {so.payments.length > 0 && (
            <span className="rounded-lg bg-text/8 px-2.5 py-1 text-xs font-semibold">{so.payments.length === 1 ? so.payments[0].label : `${so.payments.length} formas`}</span>
          )}
        </div>

        {(so.discount > 0 || listPayments) && (
          <dl className={section}>
            {so.discount > 0 && so.subtotal !== undefined && (
              <>
                <Row label="Preço do serviço" value={formatPrice(so.subtotal)} />
                <Row label="Desconto" value={`− ${formatPrice(so.discount)}`} />
              </>
            )}
            {surcharge > 0 && so.price !== undefined && (
              <>
                <Row label="Acréscimo (taxa repassada)" value={`+ ${formatPrice(surcharge)}`} />
                <Row label="Cliente pagou" value={formatPrice(so.price + surcharge)} strong />
              </>
            )}
            {listPayments &&
              so.payments.map((p, i) => (
                <Row
                  key={i}
                  label={p.label}
                  value={`${formatPrice(p.charged)}${p.fee ? ` (taxa ${formatPrice(p.fee)}${p.surcharge > 0 ? ", repassada" : ""}${matches.some((m) => m.line === i) ? ", conferida" : ""})` : ""}`}
                />
              ))}
          </dl>
        )}

        <div className={section}>
          <p className="text-xs font-semibold text-muted">Custos · só a equipe vê</p>
          <dl className="space-y-2">
            {so.stockCost > 0 && !lines.length && <Row label="Peças do estoque" value={formatPrice(so.stockCost)} />}
            {lines.map((l) => (
              <Row key={l.partId} label={`${l.quantity} × ${l.name} (estoque)`} value={formatPrice(l.quantity * l.unitCost)} />
            ))}
            <Row label={so.stockCost > 0 || lines.length ? "Outras peças" : "Peças"} value={formatPrice(so.partsCost ?? 0)} />
            {so.partsShipping !== undefined && <Row label="Frete" value={formatPrice(so.partsShipping)} />}
            {so.supplier && <Row label="Fornecedor" value={so.supplier} />}
            {warranty > 0 && <Row label="Retornos em garantia" value={formatPrice(warranty)} />}
          </dl>
        </div>

        {(so.partType || so.approval) && (
          <dl className={section}>
            {so.partType && <Row label="Peça" value={`${partType[so.partType]}${so.partAuthorized ? " (autorizada pelo cliente)" : ""}`} />}
            {so.approval && (
              <Row
                label="Orçamento"
                value={so.approval === "aguardando" ? approvalLabel.aguardando : `Aprovado: ${approvalLabel[so.approval]}${so.approvedAt ? `, ${formatDateTime(so.approvedAt)}` : ""}`}
              />
            )}
          </dl>
        )}

        {so.partsLostOn ? (
          <dl className={section}>
            <Row label={`Perda em peças e frete (${formatDay(so.partsLostOn)})`} value={formatPrice(costs)} strong danger />
          </dl>
        ) : (
          so.price !== undefined &&
          so.status !== "cancelado" &&
          so.status !== "sem-conserto" && (
            <dl className={section}>
              <Row label="Lucro estimado" value={formatPrice(profit)} strong danger={profit < 0} />
            </dl>
          )
        )}

        {rows.length > 0 && <CardCheck rows={rows} data={data} className="mt-4 space-y-4 border-t border-line pt-3" />}
      </div>
    </Card>
  );
}

/* ---------- Problema e serviço ---------- */

export function ProblemCard({ so, technician }: { so: ServiceOrder; technician?: string }) {
  const item = (label: string, value: React.ReactNode) => (
    <div className="min-w-0">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-1 text-base break-words whitespace-pre-line">{value}</dd>
    </div>
  );
  return (
    <Card>
      <div className={pad}>
        <h2 className="text-base font-semibold">Problema e serviço</h2>
        <dl className="mt-4 grid gap-4 sm:grid-cols-2 sm:gap-x-8">
          {item("Defeito relatado", so.problem)}
          {item("Diagnóstico / laudo (interno)", so.diagnosis || <AddLink so={so}>Adicionar diagnóstico</AddLink>)}
          {item(
            "Técnico responsável",
            technician ? (
              <span className="flex items-center gap-2">
                <Avatar name={technician} small /> {technician}
              </span>
            ) : (
              <AddLink so={so}>Definir técnico</AddLink>
            ),
          )}
          {item("Serviço", so.serviceName || <AddLink so={so}>Adicionar serviço</AddLink>)}
          {item("Acessórios deixados", so.accessories || "Nenhum")}
        </dl>
      </div>
    </Card>
  );
}

/* ---------- Checklist ---------- */

const checkOf = (so: ServiceOrder, id: string): CheckValue => so.checklist[id] ?? "nao-testado";
const hasChecklist = (so: ServiceOrder) => Object.keys(so.checklist).length > 0;
export const checklistDefects = (so: ServiceOrder) => checklistItems.filter((c) => so.checklist[c.id] === "defeito");

/** Resumo do checklist; tocar abre a aba dele. */
export function ChecklistSummary({ so, photos, onOpen }: { so: ServiceOrder; photos: ServicePhoto[] | null; onOpen: () => void }) {
  const count = (v: CheckValue) => checklistItems.filter((c) => checkOf(so, c.id) === v).length;
  const [ok, obs, untested] = [count("ok"), count("obs"), count("nao-testado")];
  const defects = checklistDefects(so);
  const details = [
    ...(hasChecklist(so)
      ? [`${ok} ${ok === 1 ? "item OK" : "itens OK"}`, obs && `${obs} com observação`, untested && `${untested} ${untested === 1 ? "não testado" : "não testados"}`]
      : ["Não preenchido"]),
    photos?.length && `${photos.length} ${photos.length === 1 ? "foto" : "fotos"}`,
  ];

  return (
    <Card>
      <button type="button" onClick={onOpen} className="pressable flex w-full items-center gap-4 rounded-2xl p-4 text-left hover:bg-text/3 md:px-5">
        <span className="relative inline-flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-line bg-text/5 text-muted">
          {photos?.length ? (
            <>
              {/* endereço temporário: o otimizador de imagens do Next não se aplica */}
              <Image src={photos[0].url} alt="" fill unoptimized className="object-cover" />
              {photos.length > 1 && <span aria-hidden className="absolute right-1 bottom-1 rounded-md bg-black/70 px-1.5 text-xs font-bold text-white">+{photos.length - 1}</span>}
            </>
          ) : (
            <Camera className="size-5" aria-hidden />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">Checklist de entrada</span>
          {defects.length > 0 && (
            <span className="mt-1.5 flex flex-wrap gap-1.5">
              {defects.map((c) => (
                <span key={c.id} className="inline-flex items-center gap-1 rounded-full bg-red-500/12 px-2 py-0.5 text-xs font-semibold text-red-700 dark:text-red-300">
                  <X className="size-3" aria-hidden /> {c.label}
                </span>
              ))}
            </span>
          )}
          <span className="mt-1 block text-sm text-muted">{details.filter(Boolean).join(" · ")}</span>
        </span>
        <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden />
      </button>
    </Card>
  );
}

const checkOrder: CheckValue[] = ["defeito", "obs", "nao-testado", "ok"];

/** Todos os itens, com os defeitos primeiro. */
export function ChecklistCard({ so }: { so: ServiceOrder }) {
  const items = [...checklistItems].sort((a, b) => checkOrder.indexOf(checkOf(so, a.id)) - checkOrder.indexOf(checkOf(so, b.id)));
  return (
    <Card
      title="Checklist de entrada"
      action={
        hasChecklist(so) && !isErased(so) ? (
          <Link href={`/admin/os/${so.id}/editar`} className={`${btn.ghost} -mr-3 px-3!`}>
            <Pencil className="size-4" aria-hidden /> Editar
          </Link>
        ) : undefined
      }
    >
      <div className={`${pad} space-y-3`}>
        {hasChecklist(so) ? (
          <ul className="grid gap-2 sm:grid-cols-2">
            {items.map((c) => {
              const value = checkValue[checkOf(so, c.id)];
              return (
                <li key={c.id} className="flex min-h-12 items-center justify-between gap-3 rounded-xl border border-line px-3.5 py-2">
                  <span className="font-medium">{c.label}</span>
                  <Badge tone={value.tone}>{value.label}</Badge>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="flex items-center justify-between gap-3">
            <p className="text-muted">Não preenchido.</p>
            {!isErased(so) && <AddLink so={so}>Preencher</AddLink>}
          </div>
        )}
        {so.checklistNote && <p className="whitespace-pre-line">Observações: {so.checklistNote}</p>}
      </div>
    </Card>
  );
}

/* ---------- Cliente, aparelho e prazos ---------- */

export function CustomerCard({ so, message }: { so: ServiceOrder; message: string }) {
  const { name, phone, doc } = so.customer;
  return (
    <Card>
      <div className={pad}>
        <div className="flex items-center gap-3">
          <Avatar name={name} />
          <div className="min-w-0 flex-1">
            <h2 className="text-xs text-muted">Cliente</h2>
            <p className="text-base font-bold break-words">{name}</p>
          </div>
          {phone && (
            <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} className={`${iconBtn} border border-line`} aria-label={`Ligar para ${name}`}>
              <Phone className="size-5" aria-hidden />
            </a>
          )}
        </div>
        <dl className="mt-3 space-y-1.5">
          <Line label="WhatsApp">{phone || <AddLink so={so} />}</Line>
          <Line label="CPF / CNPJ">{doc || <AddLink so={so} />}</Line>
        </dl>
        {phone && (
          <a href={customerWhatsapp(phone, message)} target="_blank" rel="noopener noreferrer" className={`${btn.secondary} mt-3 w-full`}>
            <MessageCircle className="size-4" aria-hidden />
            {so.status === "pronto" ? "Avisar que está pronto" : so.status === "aguardando-aprovacao" ? "Enviar orçamento" : "Chamar no WhatsApp"}
          </a>
        )}
      </div>
    </Card>
  );
}

export function DeviceCard({ so }: { so: ServiceOrder }) {
  const { type, brand, model, imei, password } = so.device;
  // a senha só aparece quando alguém pede (o cliente pode estar olhando a tela)
  const [visible, setVisible] = useState(false);
  const Icon = type === "tablet" ? Tablet : Smartphone;
  return (
    <Card>
      <div className={pad}>
        <div className="flex items-center gap-3">
          <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-text/8 text-muted">
            <Icon className="size-5" aria-hidden />
          </span>
          <div className="min-w-0">
            <h2 className="text-xs text-muted">Aparelho · {type === "tablet" ? "Tablet" : "Celular"}</h2>
            <p className="text-base font-bold break-words">{brand} {model}</p>
          </div>
        </div>
        <dl className="mt-3 space-y-1.5">
          <Line label="IMEI / nº de série">{imei || <AddLink so={so} />}</Line>
          <Line label="Senha de desbloqueio">
            {closedServiceStatuses.includes(so.status) ? (
              <span className="font-normal text-muted">{so.status === "entregue" ? "Apagada na entrega" : "Apagada ao encerrar"}</span>
            ) : password ? (
              <span className="flex items-center justify-end gap-3">
                {visible ? password : "••••••"}
                <button type="button" onClick={() => setVisible((x) => !x)} className="relative text-accent-2 after:absolute after:-inset-3 hover:underline">
                  {visible ? "Esconder" : "Mostrar"}
                </button>
              </span>
            ) : (
              <AddLink so={so} />
            )}
          </Line>
        </dl>
      </div>
    </Card>
  );
}

export function DatesCard({ so }: { so: ServiceOrder }) {
  const closed = closedServiceStatuses.includes(so.status);
  return (
    <Card>
      <div className={pad}>
        <h2 className="text-base font-semibold">Prazos</h2>
        <dl className="mt-2 space-y-1.5">
          <Line label="Abertura">{so.openedOn ? formatDay(so.openedOn) : formatDateTime(so.createdAt)}</Line>
          {(so.dueDate || !closed) && <Line label="Previsão">{so.dueDate ? formatDay(so.dueDate) : <AddLink so={so} />}</Line>}
          {(so.deliveredAt || !closed) && (
            <Line label="Entrega">{so.deliveredAt ? formatDate(so.deliveredAt) : <span className="font-normal text-muted">Em andamento</span>}</Line>
          )}
          <Line label="Garantia">
            {warrantyLabel(so.warrantyDays)}
            {so.warrantyType === "legal" && " (garantia legal)"}
            {!so.deliveredAt && <span className="block font-normal text-muted">contados da entrega</span>}
          </Line>
          {so.deliveredAt && (
            <Line label="Garantia até">
              <span className="text-emerald-800 dark:text-emerald-300">{formatDate(warrantyEnd(so.deliveredAt, so.warrantyDays))}</span>
            </Line>
          )}
        </dl>
      </div>
    </Card>
  );
}

/* ---------- Histórico e anotações ---------- */

export function TimelineCard({ so }: { so: ServiceOrder }) {
  return (
    <Card title="Linha do tempo">
      <ol className="space-y-4 px-4 py-4 text-sm md:px-5">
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
  );
}

export function NotesEditor({ so }: { so: ServiceOrder }) {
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
