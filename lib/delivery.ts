/** Entrega em Fortaleza: o que a sacola, o painel e o servidor têm em comum (nada da transportadora aqui). */
import { formatPrice } from "./format";

/** Alcance da entrega a partir da loja, em linha reta. */
export const DELIVERY_RADIUS_KM = 5;

export type Address = { street: string; number: string; complement: string; district: string; city: string; zip: string };
export const emptyAddress: Address = { street: "", number: "", complement: "", district: "", city: "Fortaleza", zip: "" };

/** Arruma o endereço digitado. Devolve o que falta, em português, se não estiver completo. */
export function cleanAddress(raw: Address): { address: Address } | { error: string } {
  const text = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  const address = {
    street: text(raw?.street, 120),
    number: text(raw?.number, 15),
    complement: text(raw?.complement, 120),
    district: text(raw?.district, 80),
    city: text(raw?.city, 60),
    zip: String(raw?.zip ?? "").replace(/\D/g, ""),
  };
  if (address.zip.length !== 8) return { error: "Informe o CEP com 8 números." };
  if (address.street.length < 3) return { error: "Informe a rua." };
  if (!address.number) return { error: "Informe o número (ou S/N)." };
  if (!address.district) return { error: "Informe o bairro." };
  if (!address.city) return { error: "Informe a cidade." };
  return { address };
}

export const addressText = (a: Address) =>
  `${a.street}, ${a.number}${a.complement ? ` (${a.complement})` : ""} – ${a.district}, ${a.city}, CEP ${a.zip.replace(/^(\d{5})(\d{3})$/, "$1-$2")}`;

export type DeliveryStatus = "aguardando" | "pedindo" | "procurando" | "buscando" | "coletado" | "a-caminho" | "entregue" | "cancelada" | "devolvida";

/** O entregador já foi chamado e a entrega não acabou. */
export const isDeliveryActive = (s: DeliveryStatus) => ["procurando", "buscando", "coletado", "a-caminho"].includes(s);

export type ShippingQuote = { fee: number; minutes: number };

/** Mensagem quando o preço mudou entre a cotação e o pagamento. */
export const feeChanged = (fee: number) => `O frete mudou para ${formatPrice(fee)}. Confira o total e toque em pagar de novo.`;
