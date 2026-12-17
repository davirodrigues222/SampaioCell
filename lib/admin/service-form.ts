/** Regras do formulário da OS: valores iniciais, contas e validação (sem nada de tela). */
import { resolvePayments, emptyPayLine, paymentsToSave, type PayLine } from "./fees";
import { formatPrice } from "@/lib/format";
import { optionName } from "@/lib/quotes";
import { addBusinessDays, dayKey, moneyInput, parseMoney } from "./format";
import { checklistItems } from "./labels";
import type { ServiceQuote } from "./queries";
import type { ServiceOrderInput } from "./store";
import type { AdminData, AdminUser, Approval, CheckValue, PartLine, PartType, ServiceOrder, WarrantyType } from "./types";

export type Checklist = Record<string, CheckValue>;

export type FormState = {
  name: string;
  phone: string;
  doc: string;
  type: "celular" | "tablet";
  brand: string;
  model: string;
  imei: string;
  password: string;
  openedOn: string;
  dueDate: string;
  problem: string;
  diagnosis: string;
  technicianId: string;
  accessories: string;
  internalNote: string;
  /** Vazio só em OS antiga. */
  warrantyType: WarrantyType | "";
  warrantyDays: string;
  serviceId: string;
  amount: string;
  discountKind: "valor" | "pct";
  discount: string;
  partsCost: string;
  partsShipping: string;
  supplier: string;
  /** Peças do estoque; vazio = não deu para carregar, então não muda nada ao salvar. */
  parts?: PartLine[];
  partType: PartType | "";
  partAuthorized: boolean;
  approval: Approval | "";
  payments: PayLine[];
  checklist: Checklist;
  checklistNote: string;
};

export const fullChecklist = (value: CheckValue): Checklist => Object.fromEntries(checklistItems.map((c) => [c.id, value]));

export function newForm(user: AdminUser): FormState {
  const today = dayKey(new Date());
  return {
    name: "",
    phone: "",
    doc: "",
    type: "celular",
    brand: "Samsung",
    model: "",
    imei: "",
    password: "",
    openedOn: today,
    dueDate: addBusinessDays(today, 3),
    problem: "",
    diagnosis: "",
    technicianId: user.role === "tecnico" ? user.id : "",
    accessories: "",
    internalNote: "",
    warrantyType: "loja",
    warrantyDays: "90",
    serviceId: "",
    amount: "",
    discountKind: "valor",
    discount: "",
    partsCost: "",
    partsShipping: "",
    supplier: "",
    parts: [],
    partType: "sem-troca",
    partAuthorized: false,
    approval: "aguardando",
    payments: [emptyPayLine],
    checklist: fullChecklist("ok"),
    checklistNote: "",
  };
}

/** OS nova a partir do orçamento autorizado. */
export function formFromQuote(q: ServiceQuote): Partial<FormState> {
  const option = q.options[q.chosen ?? 0];
  const quality = (option.quality ?? "").toLowerCase();
  // palpite pelo nome da peça; quem atende confere (e marca a autorização da peça compatível ou usada)
  const partType: PartType = !quality ? "sem-troca" : /usad|retirad|recondic/.test(quality) ? "usada" : /^original/.test(quality) ? "original" : "compativel";
  const notes = [`Orçamento autorizado: ${optionName(q.options, q.chosen ?? 0)}, ${formatPrice(option.price)}${option.description ? ` (${option.description})` : ""}.`, q.gift && `Brinde: ${q.gift}.`, q.note && `Obs.: ${q.note}`];
  return {
    name: q.name,
    phone: q.phone,
    type: q.deviceType,
    brand: q.brand,
    model: q.model,
    problem: q.service,
    warrantyType: "loja",
    warrantyDays: String(q.warrantyDays),
    serviceId: q.serviceId ?? "",
    amount: moneyInput(option.price),
    partType,
    approval: "whatsapp",
    internalNote: notes.filter(Boolean).join("\n"),
  };
}

export function paymentLinesOf(so: ServiceOrder): PayLine[] {
  return so.payments.length
    ? so.payments.map((p) => ({ methodId: p.methodId, optionId: p.optionId, amount: moneyInput(p.amount), ...(p.passFee && { passFee: true }), ...(p.feeAdjusted && { fee: moneyInput(p.fee) }) }))
    : [emptyPayLine];
}

export function formFrom(so: ServiceOrder, parts?: PartLine[]): FormState {
  return {
    name: so.customer.name,
    phone: so.customer.phone,
    doc: so.customer.doc ?? "",
    type: so.device.type,
    brand: so.device.brand,
    model: so.device.model,
    imei: so.device.imei ?? "",
    password: so.device.password ?? "",
    openedOn: so.openedOn ?? dayKey(so.createdAt),
    dueDate: so.dueDate ?? "",
    problem: so.problem,
    diagnosis: so.diagnosis ?? "",
    technicianId: so.technicianId ?? "",
    accessories: so.accessories ?? "",
    internalNote: "",
    warrantyType: so.warrantyType ?? "",
    warrantyDays: String(so.warrantyDays ?? 90),
    serviceId: so.serviceId ?? "",
    amount: moneyInput(so.subtotal ?? so.price),
    discountKind: "valor",
    discount: so.discount ? moneyInput(so.discount) : "",
    partsCost: moneyInput(so.partsCost),
    partsShipping: moneyInput(so.partsShipping),
    supplier: so.supplier ?? "",
    parts,
    partType: so.partType ?? "",
    partAuthorized: so.partAuthorized,
    approval: so.approval ?? "",
    payments: paymentLinesOf(so),
    // item que a OS antiga não tem aparece como "Não testado"
    checklist: { ...fullChecklist("nao-testado"), ...so.checklist },
    checklistNote: so.checklistNote ?? "",
  };
}

const cents = (v: number) => Math.round(v * 100) / 100;

/** Número digitado; vazio ou inválido vira 0 (quem reclama é o `validateStep`). */
const amountOf = (text: string) => {
  const n = parseMoney(text) ?? 0;
  return Number.isFinite(n) ? n : 0;
};

export function totals(v: FormState, data: AdminData) {
  const subtotal = amountOf(v.amount);
  const discount = v.discountKind === "pct" ? cents((subtotal * amountOf(v.discount)) / 100) : amountOf(v.discount);
  const total = Math.max(cents(subtotal - discount), 0);
  const pay = resolvePayments(v.payments, data.paymentMethods, total);
  const stock = cents((v.parts ?? []).reduce((sum, l) => sum + l.quantity * l.unitCost, 0));
  const costs = cents(amountOf(v.partsCost) + amountOf(v.partsShipping) + stock);
  // o cliente paga o total + a taxa repassada (se houver); a loja fica com o que sobra das taxas
  const charged = cents(total + pay.surcharge);
  const net = cents(charged - pay.fees);
  return { subtotal, discount, total, charged, pay, costs, net, profit: cents(net - costs) };
}

export const needsAuthorization = (t: PartType | "") => t === "compativel" || t === "usada";

/** OS entregue (ou que já entrou no caixa): valor e pagamento não mudam mais. */
export function isValueLocked(so: ServiceOrder, data: AdminData) {
  return so.status === "entregue" || isInCash(so, data);
}

export function isInCash(so: ServiceOrder, data: AdminData) {
  return data.finance.some((f) => f.ref?.kind === "os" && f.ref.id === so.id);
}

export type Problem = { step: number; field: string; message: string };

/** Primeiro problema de uma etapa (ou `undefined`). As mesmas regras são conferidas no banco. */
export function validateStep(step: number, v: FormState, data: AdminData, so?: ServiceOrder): Problem | undefined {
  const bad = (field: string, message: string) => ({ step, field, message });

  if (step === 1) {
    const days = Number(v.warrantyDays);
    if (v.warrantyType === "loja" && !(Number.isInteger(days) && days >= 90 && days <= 3650)) {
      return bad("os-garantia-dias", "A garantia precisa ter no mínimo 90 dias (CDC, art. 26).");
    }
    if (v.name.trim().length < 2) return bad("os-nome", "Informe o nome do cliente.");
    const digits = v.phone.replace(/\D/g, "").length;
    if (digits < 10 || digits > 13) return bad("os-telefone", "Informe o telefone com DDD.");
  }

  if (step === 2) {
    if (!v.model.trim()) return bad("os-modelo", "Informe o modelo do aparelho.");
    if (v.openedOn > dayKey(new Date())) return bad("os-abertura", "A data de abertura não pode ser no futuro.");
    if (v.dueDate && v.dueDate < v.openedOn) return bad("os-previsao", "A previsão de entrega não pode ser antes da abertura.");
    if (!v.problem.trim()) return bad("os-defeito", "Descreva o defeito relatado.");
  }

  if (step === 3) {
    const locked = !!so && isValueLocked(so, data);
    const t = totals(v, data);
    // só OS antiga pode continuar sem valor
    const withoutPrice = !!so && so.price === undefined && !v.amount.trim();
    if (!locked && !withoutPrice) {
      const amount = parseMoney(v.amount);
      if (!amount || !(amount > 0)) return bad("os-valor", "Informe o valor do serviço, maior que zero.");
      if (Number.isNaN(parseMoney(v.discount))) return bad("os-desconto", "Desconto inválido.");
      if (t.discount >= t.subtotal) return bad("os-desconto", "O desconto precisa ser menor que o valor do serviço.");
    }
    if (Number.isNaN(parseMoney(v.partsCost))) return bad("os-custo", "Custo da peça inválido.");
    if (Number.isNaN(parseMoney(v.partsShipping))) return bad("os-frete", "Frete da peça inválido.");
    if (needsAuthorization(v.partType) && !v.partAuthorized) {
      return bad("os-autorizou", "Marque que o cliente autorizou o uso desta peça (CDC, arts. 21 e 70).");
    }
    if (!locked && t.pay.error) return bad("os-pagamento", t.pay.error);
  }
  return undefined;
}

export function toInput(v: FormState, data: AdminData, isNew: boolean): ServiceOrderInput {
  const t = totals(v, data);
  return {
    customerName: v.name,
    customerPhone: v.phone,
    customerDoc: v.doc,
    deviceType: v.type,
    deviceBrand: v.brand,
    deviceModel: v.model,
    imei: v.imei,
    password: v.password,
    openedOn: v.openedOn || null,
    dueDate: v.dueDate || null,
    problem: v.problem,
    diagnosis: v.diagnosis,
    technicianId: v.technicianId || null,
    accessories: v.accessories,
    ...(isNew && { internalNote: v.internalNote }),
    warrantyType: v.warrantyType || null,
    warrantyDays: v.warrantyType === "loja" ? Number(v.warrantyDays) : null,
    serviceId: v.serviceId || null,
    subtotal: v.amount.trim() ? t.subtotal : null,
    discount: t.discount,
    payments: paymentsToSave(t.pay.items),
    partsCost: parseMoney(v.partsCost) ?? null,
    partsShipping: parseMoney(v.partsShipping) ?? null,
    supplier: v.supplier,
    ...(v.parts && { parts: v.parts.map((l) => ({ partId: l.partId, quantity: l.quantity })) }),
    partType: v.partType || null,
    partAuthorized: v.partAuthorized && needsAuthorization(v.partType),
    approval: v.approval || null,
    checklist: v.checklist,
    checklistNote: v.checklistNote,
  };
}
