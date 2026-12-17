"use server";

import { isDeliveryActive, type Address, type DeliveryStatus } from "@/lib/delivery";
import { saveDelivery } from "@/lib/order-delivery";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServer } from "@/lib/supabase/server";
import { cancelDelivery, createDelivery, deliveryEnabled, DeliveryError, findDelivery, getDelivery, quoteDelivery } from "@/lib/uber-direct";

/** Entregador dos pedidos do site: o painel pede, o servidor fala com a transportadora e grava. */

type Result = { ok: true } | { error: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function staffClient() {
  const supabase = await supabaseServer();
  const { data } = await supabase.rpc("is_staff");
  if (data !== true) throw new Error("Sem permissão.");
  return supabase;
}

const message = (e: unknown) => {
  const text = e instanceof Error || (e && typeof e === "object" && "message" in e) ? String((e as { message: unknown }).message) : "";
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "Algo deu errado. Tente de novo.";
};

type Row = { address: Address; status: DeliveryStatus; attempt: string | null; provider_id: string | null; requested_at: string | null };

async function loadDelivery(order: string) {
  const supabase = await staffClient();
  if (!UUID.test(order)) throw new Error("Pedido não encontrado.");
  if (!deliveryEnabled()) throw new Error("A entrega não está configurada neste site.");
  const { data, error } = await supabase.from("order_deliveries").select("address, status, attempt, provider_id, requested_at").eq("order_id", order).maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Este pedido não tem entrega.");
  return { supabase, delivery: data as Row };
}

/** Quanto a transportadora cobra agora. */
export async function courierPrice(order: string): Promise<{ fee: number; minutes: number } | { error: string }> {
  try {
    const { delivery } = await loadDelivery(order);
    const { fee, minutes } = await quoteDelivery(delivery.address);
    return { fee, minutes };
  } catch (e) {
    return { error: message(e) };
  }
}

/**
 * Chama o entregador pelo preço que a pessoa confirmou. Repetir não chama dois: o banco guarda o
 * código da chamada, e a transportadora devolve a mesma entrega para o mesmo código.
 */
export async function callCourier(order: string, confirmedFee: number): Promise<Result> {
  let attempt: string | null = null;
  try {
    const { supabase, delivery } = await loadDelivery(order);
    if (!["aguardando", "cancelada", "devolvida"].includes(delivery.status)) throw new Error("O entregador já foi chamado.");
    const { data: o, error } = await supabase.from("orders").select("number, customer_name, customer_phone, order_items(*)").eq("id", order).single();
    if (error) throw error;
    const quote = await quoteDelivery(delivery.address);
    if (!(quote.fee <= confirmedFee)) return { error: "O preço da Uber mudou. Toque em chamar de novo para ver o novo valor." };

    const { data: by } = await supabase.rpc("staff_name");
    const claim = await supabaseAdmin().rpc("claim_order_delivery", { p_order: order, p_by: by ?? "Equipe" });
    if (claim.error) throw claim.error;
    attempt = claim.data as string;

    const created = await createDelivery({
      key: attempt,
      quoteId: quote.id,
      orderNumber: o.number,
      name: o.customer_name,
      phone: o.customer_phone,
      to: delivery.address,
      items: o.order_items.map((i) => ({ name: i.name, price: Number(i.price), quantity: i.quantity })),
    });
    await saveDelivery(order, attempt, created);
    return { ok: true };
  } catch (e) {
    if (!attempt) return { error: message(e) };
    if (e instanceof DeliveryError && e.refused) {
      await supabaseAdmin().rpc("release_order_delivery", { p_order: order, p_attempt: attempt });
      return { error: message(e) };
    }
    console.error("Chamar entregador:", e);
    return { error: "Não deu para confirmar se o entregador foi chamado. Espere um minuto e toque em conferir a chamada." };
  }
}

/** A chamada ficou sem resposta: pergunta à transportadora se ela chegou. Não chama outro. */
export async function checkCourier(order: string): Promise<Result> {
  try {
    const { supabase, delivery: d } = await loadDelivery(order);
    if (d.status !== "pedindo" || !d.attempt) return { ok: true };
    // a chamada pode estar acontecendo agora, em outra tela
    if (Date.now() - Date.parse(d.requested_at ?? "") < 60_000) throw new Error("A chamada é de agora há pouco. Espere um minuto e confira de novo.");
    const { data: o, error } = await supabase.from("orders").select("number").eq("id", order).single();
    if (error) throw error;
    const found = await findDelivery(o.number, d.attempt);
    if (found) {
      await saveDelivery(order, d.attempt, found);
      return { ok: true };
    }
    await supabaseAdmin().rpc("release_order_delivery", { p_order: order, p_attempt: d.attempt });
    throw new Error("A Uber não recebeu a chamada. Pode chamar o entregador de novo.");
  } catch (e) {
    return { error: message(e) };
  }
}

/** Pergunta à transportadora como está a entrega e grava. */
export async function refreshDelivery(order: string): Promise<Result> {
  try {
    const { delivery: d } = await loadDelivery(order);
    if (d.provider_id && d.attempt && isDeliveryActive(d.status)) await saveDelivery(order, d.attempt, await getDelivery(d.provider_id));
    return { ok: true };
  } catch (e) {
    return { error: message(e) };
  }
}

export async function cancelCourier(order: string): Promise<Result> {
  try {
    const { delivery: d } = await loadDelivery(order);
    if (!d.provider_id || !d.attempt || !isDeliveryActive(d.status)) throw new Error("Não há entregador a caminho para cancelar.");
    await saveDelivery(order, d.attempt, await cancelDelivery(d.provider_id));
    return { ok: true };
  } catch (e) {
    return { error: message(e) };
  }
}
