/** Orçamento rápido: o que o painel e a página do cliente têm em comum. */
import { formatPrice } from "./format";
import { store } from "./store-info";
import { warrantyLabel } from "./warranty";

export type QuoteOption = { quality: string | null; price: number; description: string | null };
export type QuoteState = "aguardando" | "autorizado" | "recusado" | "vencido";

/** O que o cliente vê pelo link. Nunca inclui nome completo, telefone ou dados internos. */
export type PublicQuote = {
  firstName: string;
  device: string;
  service: string;
  warrantyDays: number;
  gift: string | null;
  payment: string | null;
  note: string | null;
  options: QuoteOption[];
  /** "2026-12-16"; vazio = sem validade. */
  validUntil: string | null;
  state: QuoteState;
  chosen: number | null;
  /** Muda a cada edição: a resposta vale só para o que o cliente está vendo. */
  revision: number;
};

/** "Original" ou, sem qualidade informada, "Opção 2" (só uma opção: "Valor"). */
export const optionName = (options: QuoteOption[], i: number) => options[i].quality ?? (options.length > 1 ? `Opção ${i + 1}` : "Valor");

const dayLabel = (day: string) => day.split("-").reverse().join("/");

export const quotePath = (token: string) => `/orcamento/${token}`;

/** Mensagem pronta do WhatsApp, com as opções e o link para responder. */
export function quoteMessage(
  q: Pick<PublicQuote, "warrantyDays" | "gift" | "payment" | "note" | "options" | "service" | "validUntil"> & { name: string; brand: string; model: string },
  link: string,
) {
  const many = q.options.length > 1;
  return [
    `Olá, ${q.name.trim().split(/\s+/)[0]}! Aqui é da ${store.name}. Segue o seu orçamento:`,
    "",
    `*${q.service}* – ${q.brand} ${q.model}`,
    "",
    ...q.options.map((o, i) => `${many ? `${i + 1}) ` : ""}${optionName(q.options, i)}: *${formatPrice(o.price)}*${o.description ? ` (${o.description})` : ""}`),
    "",
    `Garantia: ${warrantyLabel(q.warrantyDays)}`,
    q.gift && `Brinde: ${q.gift}`,
    q.payment && `Pagamento: ${q.payment}`,
    q.note && `Obs.: ${q.note}`,
    q.validUntil && `Válido até ${dayLabel(q.validUntil)}`,
    "",
    `${many ? "Escolha a opção e autorize" : "Autorize"} por aqui:`,
    link,
  ]
    .filter((l) => typeof l === "string")
    .join("\n");
}
