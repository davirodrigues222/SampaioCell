import "server-only";
import type { DeliveryStatus } from "./delivery";
import { SITE_URL } from "./site-url";
import { store } from "./store-info";
import { supabaseAdmin } from "./supabase/admin";

/**
 * Pagamento online pelo Mercado Pago (Checkout Pro, API de Orders). Banco: supabase/migrations/0006 e 0007.
 *
 * Caminho: sacola → pedido gravado → página do Mercado Pago → /pedido?codigo=… (confirmação).
 * O pedido só vira "pago" depois que o servidor pergunta ao próprio Mercado Pago; nada do que
 * chega pelo navegador ou pelo aviso (webhook) é aceito sem essa conferência.
 *
 * Liga sozinho quando as duas chaves existem (.env.local / Vercel):
 *   MERCADOPAGO_ACCESS_TOKEN e SUPABASE_SECRET_KEY
 * E os avisos de pagamento são ligados no painel do Mercado Pago (Webhooks → Order):
 *   https://<site>/api/mercadopago
 */
export function onlinePaymentEnabled() {
  return Boolean(process.env.MERCADOPAGO_ACCESS_TOKEN && process.env.SUPABASE_SECRET_KEY);
}

const API = "https://api.mercadopago.com";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function mercadoPago(path: string, init?: RequestInit) {
  return fetch(API + path, {
    ...init,
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
    headers: {
      ...init?.headers,
      Authorization: `Bearer ${process.env.MERCADOPAGO_ACCESS_TOKEN}`,
      "Content-Type": "application/json",
    },
  });
}

/** A cobrança no Mercado Pago ("order"), só com os campos que usamos. */
type MpOrder = {
  id: string;
  status: string;
  status_detail?: string;
  external_reference?: string | null;
  total_amount: string | number;
  checkout_url?: string;
  transactions?: {
    payments?: {
      status?: string;
      payment_method?: { id?: string; type?: string; installments?: number };
    }[];
    refunds?: { amount?: string | number; status?: string }[];
  };
};

/* ---------- Abrir o pagamento ---------- */

export type OnlineOrder = {
  number: number;
  token: string;
  items: { id: string; name: string; price: number; quantity: number }[];
  /** Frete, quando a loja entrega. */
  shipping?: number;
};

/** Cria a cobrança no Mercado Pago e devolve o endereço da página de pagamento. */
export async function createCheckout(order: OnlineOrder): Promise<string> {
  const back = `${SITE_URL}/pedido?codigo=${order.token}`;
  // no computador (localhost) o Mercado Pago não tem como voltar para o site
  const publicSite = SITE_URL.startsWith("https://");
  const lines = order.items.map((i) => ({ title: i.name.slice(0, 256), quantity: i.quantity, price: Number(i.price) }));
  if (order.shipping) lines.push({ title: "Entrega", quantity: 1, price: Number(order.shipping) });
  const cents = lines.reduce((sum, l) => sum + Math.round(l.price * 100) * l.quantity, 0);

  const res = await mercadoPago("/v1/orders", {
    method: "POST",
    headers: { "X-Idempotency-Key": order.token },
    body: JSON.stringify({
      type: "online",
      processing_mode: "manual",
      total_amount: (cents / 100).toFixed(2),
      external_reference: order.token,
      description: `${store.name} - pedido ${order.number}`,
      expiration_time: "P1D",
      items: lines.map(({ price, ...line }) => ({ ...line, unit_price: price.toFixed(2) })),
      config: {
        // boleto leva dias para compensar e o estoque não fica reservado
        payment_method: { not_allowed_types: ["ticket"] },
        ...(publicSite && {
          online: { success_url: back, pending_url: back, failure_url: back, auto_return: "approved" },
        }),
      },
    }),
  });
  if (!res.ok) throw new Error(`Mercado Pago recusou a cobrança (${res.status}): ${await res.text()}`);
  const created = (await res.json()) as MpOrder;
  if (!created.checkout_url?.startsWith("https://")) throw new Error("Mercado Pago não devolveu o endereço de pagamento");

  // sem esse número o site não teria como conferir o pagamento: melhor não deixar pagar
  const { error } = await supabaseAdmin().rpc("set_online_order_mp_id", { p_token: order.token, p_mp_order_id: created.id });
  if (error) throw new Error(`A cobrança ${created.id} não foi gravada: ${error.message}`);
  return created.checkout_url;
}

/* ---------- Conferir o pagamento ---------- */

function paymentLabel(o: MpOrder) {
  const payments = o.transactions?.payments ?? [];
  const method = (payments.find((p) => p.status === "processed") ?? payments.at(-1))?.payment_method;
  switch (method?.type) {
    case "credit_card":
      return method.installments && method.installments > 1 ? `Crédito ${method.installments}x` : "Crédito";
    case "debit_card":
      return "Débito";
    case "prepaid_card":
      return "Cartão pré-pago";
    case "account_money":
    case "wallet":
      return "Saldo";
    default:
      return method?.id === "pix" || method?.type === "bank_transfer" ? "Pix" : "Online";
  }
}

/** Leva para o banco o que o Mercado Pago respondeu. Repetir não tem efeito. Diz se pode ter mudado algo. */
async function applyOrder(o: MpOrder): Promise<boolean> {
  const token = o.external_reference ?? "";
  // a conta da loja também recebe pela maquininha: o que não é do site é ignorado
  if (!UUID.test(token)) return false;
  const total = Number(o.total_amount);
  const refunded = (o.transactions?.refunds ?? [])
    .filter((r) => r.status === "processed")
    .reduce((sum, r) => sum + Number(r.amount ?? 0), 0);

  let result;
  if (o.status === "refunded" || o.status === "charged_back") {
    result = await supabaseAdmin().rpc("refund_online_payment", {
      p_token: token, p_payment_id: o.id, p_amount: refunded || total, p_full: true,
    });
  } else if (o.status === "processed" && o.status_detail === "partially_refunded") {
    result = await supabaseAdmin().rpc("refund_online_payment", {
      p_token: token, p_payment_id: o.id, p_amount: refunded, p_full: false,
    });
  } else if (o.status === "processed" && o.status_detail === "accredited") {
    result = await supabaseAdmin().rpc("confirm_online_payment", {
      p_token: token,
      p_payment_id: o.id,
      p_amount: total,
      p_fee: 0, // a taxa entra logo depois, em saveFee
      p_label: paymentLabel(o),
    });
  } else {
    return false; // ainda não pagou, recusado, expirado…
  }
  if (result.error) throw new Error(`Pagamento ${o.id} não foi gravado: ${result.error.message}`);
  return true;
}

/**
 * Grava a taxa que o Mercado Pago descontou (a API de Orders não informa; a de pagamentos, sim).
 * Estorno devolve a taxa. Falha aqui não desfaz o pagamento: diz `false` para tentar de novo depois.
 */
async function saveFee(o: MpOrder): Promise<boolean> {
  const token = o.external_reference ?? "";
  if (!UUID.test(token) || !["processed", "refunded", "charged_back"].includes(o.status)) return true;
  try {
    const res = await mercadoPago(`/v1/payments/search?external_reference=${token}`);
    if (!res.ok) throw new Error(`Mercado Pago não respondeu (${res.status})`);
    type Charge = { type?: string; accounts?: { from?: string }; amounts?: { original?: number; refunded?: number } };
    const { results = [] } = (await res.json()) as { results?: { status: string; charges_details?: Charge[] }[] };
    const paid = results.find((p) => ["approved", "refunded", "charged_back"].includes(p.status));
    if (!paid) return false; // acabou de pagar: a busca ainda não mostra
    const fee = (paid.charges_details ?? [])
      .filter((c) => c.type === "fee" && c.accounts?.from === "collector")
      .reduce((sum, c) => sum + Number(c.amounts?.original ?? 0) - Number(c.amounts?.refunded ?? 0), 0);
    const { error } = await supabaseAdmin().rpc("set_online_payment_fee", { p_token: token, p_payment_id: o.id, p_fee: Math.max(0, Math.round(fee * 100) / 100) });
    if (error) throw new Error(error.message);
    return true;
  } catch (e) {
    console.error(`Taxa da cobrança ${o.id}:`, e);
    return false;
  }
}

/** Busca a cobrança no Mercado Pago e grava a situação dela. `feeSaved`: a taxa também foi gravada. */
export async function syncPayment(mpOrderId: string): Promise<{ changed: boolean; feeSaved: boolean }> {
  const res = await mercadoPago(`/v1/orders/${encodeURIComponent(mpOrderId)}`);
  if (res.status === 404) return { changed: false, feeSaved: true }; // aviso de teste ou número inventado
  if (!res.ok) throw new Error(`Mercado Pago não respondeu (${res.status})`);
  const order = (await res.json()) as MpOrder;
  const changed = await applyOrder(order);
  return { changed, feeSaved: await saveFee(order) };
}

/* ---------- Página de confirmação ---------- */

export type OnlineOrderStatus = {
  number: number;
  name: string;
  paid: boolean;
  status: string;
  paymentId: string | null;
  paymentLabel: string | null;
  mpOrderId: string | null;
  total: number;
  /** Os dois campos abaixo nascem na migração 0024. */
  shipping?: number;
  delivery?: { status: DeliveryStatus; trackingUrl: string | null } | null;
  items: { name: string; price: number; quantity: number }[];
};

async function readOrder(token: string): Promise<OnlineOrderStatus | null> {
  const { data, error } = await supabaseAdmin().rpc("online_order", { p_token: token });
  if (error) throw new Error(`Não foi possível carregar o pedido: ${error.message}`);
  return data as OnlineOrderStatus | null;
}

/** Pedido do cliente. Se ainda não consta como pago, confere no Mercado Pago (sem depender do aviso). */
export async function getOnlineOrder(token: string): Promise<OnlineOrderStatus | null> {
  if (!onlinePaymentEnabled() || !UUID.test(token)) return null;
  const order = await readOrder(token);
  if (!order || order.paid || order.status === "cancelado" || !order.mpOrderId) return order;
  try {
    await syncPayment(order.mpOrderId);
  } catch (e) {
    console.error(e); // Mercado Pago fora do ar: mostra "aguardando" e a página tenta de novo
    return order;
  }
  return readOrder(token);
}
