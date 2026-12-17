import "server-only";
import { DELIVERY_RADIUS_KM, type Address, type DeliveryStatus, type ShippingQuote } from "./delivery";
import { store } from "./store-info";

/**
 * Entregas pela Uber Direct. Tudo o que é da transportadora fica neste arquivo: para trocar por
 * outra, basta outro arquivo com as mesmas funções.
 *
 * Liga sozinho quando as três chaves existem (.env.local / Vercel):
 *   UBER_DIRECT_CUSTOMER_ID, UBER_DIRECT_CLIENT_ID, UBER_DIRECT_CLIENT_SECRET
 * UBER_DIRECT_MODE=teste simula o entregador; nesse modo nunca liga no site publicado.
 * Avisos (painel da Uber → Desenvolvedor → Webhooks): https://<site>/api/uber
 */
const testMode = () => process.env.UBER_DIRECT_MODE === "teste";

export function deliveryEnabled() {
  const { UBER_DIRECT_CUSTOMER_ID: customer, UBER_DIRECT_CLIENT_ID: id, UBER_DIRECT_CLIENT_SECRET: secret } = process.env;
  return Boolean(customer && id && secret) && !(testMode() && process.env.VERCEL_ENV === "production");
}

/** `refused`: a Uber respondeu que não; sem isso, não dá para saber se a chamada foi feita. */
export class DeliveryError extends Error {
  constructor(message: string, public refused: boolean, public outOfArea = false) {
    super(message);
  }
}

const OFFLINE = "A Uber não respondeu. Tente de novo em instantes.";

let token: { value: string; until: number } | null = null;
async function accessToken() {
  if (token && token.until > Date.now()) return token.value;
  const res = await fetch("https://auth.uber.com/oauth/v2/token", {
    method: "POST",
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
    body: new URLSearchParams({
      client_id: process.env.UBER_DIRECT_CLIENT_ID!,
      client_secret: process.env.UBER_DIRECT_CLIENT_SECRET!,
      grant_type: "client_credentials",
      scope: "eats.deliveries",
    }),
  });
  if (!res.ok) throw new Error(`A Uber recusou as chaves (${res.status})`);
  const body = (await res.json()) as { access_token: string; expires_in: number };
  token = { value: body.access_token, until: Date.now() + (body.expires_in - 3600) * 1000 };
  return token.value;
}

type UberError = { code?: string; message?: string; metadata?: { delivery_id?: string } };

async function uber<T>(path: string, body?: unknown): Promise<{ ok: true; data: T } | { ok: false; status: number; error: UberError }> {
  let res: Response;
  try {
    res = await fetch(`https://api.uber.com/v1/customers/${process.env.UBER_DIRECT_CUSTOMER_ID}${path}`, {
      method: body ? "POST" : "GET",
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
      headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    console.error("Uber Direct:", e);
    throw new DeliveryError(OFFLINE, false);
  }
  if (res.status === 401) token = null;
  const data = await res.json().catch(() => null);
  if (res.ok && data) return { ok: true, data: data as T };
  console.error("Uber Direct:", res.status, data?.code, data?.message);
  // 401, 408, 429: não dá para dizer que a entrega foi recusada
  if (res.ok || res.status >= 500 || [401, 408, 429].includes(res.status)) throw new DeliveryError(OFFLINE, false);
  return { ok: false, status: res.status, error: (data ?? {}) as UberError };
}

const uberAddress = (street: string[], city: string, zip: string) =>
  JSON.stringify({ street_address: street.filter(Boolean), city, state: store.address.state, zip_code: zip, country: "BR" });
const pickup = () => uberAddress([store.address.street], store.address.city, store.address.zip);
// o complemento vai nas instruções: junto do endereço ele atrapalha o mapa
const dropoff = (a: Address) => uberAddress([`${a.street}, ${a.number}`], a.city, a.zip.replace(/^(\d{5})(\d{3})$/, "$1-$2"));

function refusal(e: UberError) {
  if (e.code === "address_undeliverable") return new DeliveryError(`Esse endereço fica fora da área de entrega (até ${DELIVERY_RADIUS_KM} km da loja).`, true, true);
  if (e.code === "invalid_params" || e.code === "unknown_location") return new DeliveryError("Não encontramos esse endereço no mapa. Confira a rua, o número e o CEP.", true);
  return new DeliveryError("A entrega não está disponível agora.", true);
}

/** Preço de agora (a Uber segura por 15 minutos). */
export async function quoteDelivery(to: Address): Promise<ShippingQuote & { id: string }> {
  const res = await uber<{ id: string; fee: number; currency: string; duration: number }>("/delivery_quotes", { pickup_address: pickup(), dropoff_address: dropoff(to) });
  if (!res.ok) throw refusal(res.error);
  const { id, fee, currency, duration } = res.data;
  if (currency !== "brl" || !(fee > 0)) throw new DeliveryError("A entrega não está disponível agora.", true);
  return { id, fee: fee / 100, minutes: duration };
}

export type CarrierDelivery = { id: string; status: DeliveryStatus; trackingUrl: string | null; courier: string | null; cost: number; live: boolean };

const STATUS: Record<string, DeliveryStatus> = {
  pending: "procurando",
  pickup: "buscando",
  pickup_complete: "coletado",
  dropoff: "a-caminho",
  delivered: "entregue",
  canceled: "cancelada",
  returned: "devolvida",
};

type UberDelivery = { id: string; status: string; tracking_url?: string; fee?: number; live_mode?: boolean; courier?: { name?: string } | null };

function toDelivery(d: UberDelivery): CarrierDelivery {
  return {
    id: d.id,
    status: STATUS[d.status] ?? "procurando",
    trackingUrl: d.tracking_url?.startsWith("https://") ? d.tracking_url : null,
    courier: d.courier?.name ?? null,
    cost: (d.fee ?? 0) / 100,
    live: d.live_mode === true,
  };
}

export async function getDelivery(id: string): Promise<CarrierDelivery> {
  const res = await uber<UberDelivery>(`/deliveries/${encodeURIComponent(id)}`);
  if (!res.ok) throw new DeliveryError("A Uber não encontrou esta entrega.", true);
  return toDelivery(res.data);
}

const externalId = (orderNumber: number, key: string) => `pedido-${orderNumber}-${key}`;

/** Procura uma chamada que ficou sem resposta. `null` = a Uber não recebeu. */
export async function findDelivery(orderNumber: number, key: string): Promise<CarrierDelivery | null> {
  const res = await uber<{ data?: (UberDelivery & { external_id?: string })[] }>("/deliveries?limit=50");
  if (!res.ok || !Array.isArray(res.data.data)) throw new DeliveryError(OFFLINE, false);
  const found = res.data.data.find((d) => d.external_id === externalId(orderNumber, key));
  return found ? toDelivery(found) : null;
}

/** Chama o entregador. `key` repetida devolve a mesma entrega, sem chamar outro. */
export async function createDelivery(input: {
  key: string;
  quoteId: string;
  orderNumber: number;
  name: string;
  phone: string;
  to: Address;
  items: { name: string; quantity: number; price: number }[];
}): Promise<CarrierDelivery> {
  const digits = input.phone.replace(/\D/g, "");
  const cents = (v: number) => Math.round(v * 100);
  const res = await uber<UberDelivery>("/deliveries", {
    quote_id: input.quoteId,
    idempotency_key: input.key,
    external_id: externalId(input.orderNumber, input.key),
    pickup_name: store.name,
    pickup_address: pickup(),
    pickup_phone_number: `+${store.whatsappNumber}`,
    pickup_notes: `Loja ${store.name}, nº 604A. Pedido ${input.orderNumber}.`,
    dropoff_name: input.name,
    dropoff_address: dropoff(input.to),
    dropoff_phone_number: `+${digits.length > 11 ? digits : `55${digits}`}`,
    dropoff_notes: [input.to.complement, `Bairro ${input.to.district}`].filter(Boolean).join(". ").slice(0, 280),
    manifest_items: input.items.map((i) => ({ name: i.name.slice(0, 120), quantity: i.quantity, size: "small", price: cents(i.price) })),
    manifest_total_value: input.items.reduce((s, i) => s + cents(i.price) * i.quantity, 0),
    undeliverable_action: "return",
    ...(testMode() && { test_specifications: { robo_courier_specification: { mode: "auto" } } }),
  });
  let d: CarrierDelivery;
  if (res.ok) d = toDelivery(res.data);
  else if (res.error.code === "duplicate_delivery" && res.error.metadata?.delivery_id) d = await getDelivery(res.error.metadata.delivery_id);
  else throw refusal(res.error);

  // chave de teste no site de verdade (ou o contrário): desfaz na hora
  if (d.live === testMode()) {
    await cancelDelivery(d.id).catch(() => {
      throw new DeliveryError(OFFLINE, false);
    });
    throw new DeliveryError(d.live ? "O modo de teste está com as chaves de produção da Uber. Nada foi chamado." : "As chaves da Uber são de teste: nenhum entregador foi chamado.", true);
  }
  return d;
}

export async function cancelDelivery(id: string): Promise<CarrierDelivery> {
  const res = await uber<UberDelivery>(`/deliveries/${encodeURIComponent(id)}/cancel`, {});
  if (!res.ok) throw new DeliveryError("A Uber não deixa mais cancelar esta entrega.", true);
  // a resposta do cancelamento ainda traz o preço cheio: busca de novo para saber o que foi cobrado
  return getDelivery(id);
}
