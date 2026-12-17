import "server-only";
import { after } from "next/server";
import { deliveryEnabled, getDelivery, type CarrierDelivery } from "./uber-direct";
import { supabaseAdmin } from "./supabase/admin";

/** Liga a entrega da transportadora ao pedido no banco (supabase/migrations/0024_entrega.sql). */

export async function saveDelivery(order: string, attempt: string, d: CarrierDelivery) {
  await save(order, attempt, d);
  if (d.status !== "cancelada" || !d.cost) return;
  // logo depois de cancelar, a Uber ainda mostra o preço cheio; a taxa certa (ou zero) sai em uns 10 segundos
  after(async () => {
    for (const seconds of [20, 60]) {
      await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
      try {
        await save(order, attempt, await getDelivery(d.id));
      } catch (e) {
        console.error("Taxa do cancelamento:", e);
      }
    }
  });
}

async function save(order: string, attempt: string, d: CarrierDelivery) {
  const { error } = await supabaseAdmin().rpc("save_order_delivery", {
    p_order: order,
    p_attempt: attempt,
    p_provider_id: d.id,
    p_status: d.status,
    p_tracking: d.trackingUrl,
    p_courier: d.courier,
    p_cost: d.cost,
    p_live: d.live,
  });
  if (error) throw new Error(`A entrega ${d.id} não foi gravada: ${error.message}`);
}

/** Aviso da transportadora: confere a entrega com ela e grava. Número desconhecido é ignorado. */
export async function syncDeliveryById(id: string) {
  if (!deliveryEnabled()) return;
  const { data, error } = await supabaseAdmin().rpc("order_delivery_ref", { p_provider_id: id });
  if (error) throw new Error(error.message);
  const ref = data as { order: string; attempt: string } | null;
  if (ref) await saveDelivery(ref.order, ref.attempt, await getDelivery(id));
}
