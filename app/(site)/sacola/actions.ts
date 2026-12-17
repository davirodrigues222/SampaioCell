"use server";

import { createCheckout, onlinePaymentEnabled, type OnlineOrder } from "@/lib/payments";
import { supabaseAdmin } from "@/lib/supabase/admin";

type Result = { url: string } | { error: string };

const GENERIC = "Não foi possível abrir o pagamento agora. Tente de novo ou finalize pelo WhatsApp.";

/** Grava o pedido e devolve o endereço da página de pagamento do Mercado Pago. */
export async function startOnlineCheckout(input: {
  name: string;
  phone: string;
  items: { productId: string; quantity: number }[];
}): Promise<Result> {
  if (!onlinePaymentEnabled()) return { error: GENERIC };
  try {
    const { data, error } = await supabaseAdmin().rpc("create_online_order", {
      p_name: input.name,
      p_phone: input.phone,
      p_items: input.items,
    });
    if (error) {
      // P0001 = aviso em português escrito nas funções do banco (falta de estoque, nome vazio…)
      if (error.code === "P0001") return { error: error.message.charAt(0).toUpperCase() + error.message.slice(1) + "." };
      throw error;
    }
    return { url: await createCheckout(data as OnlineOrder) };
  } catch (e) {
    console.error("Pagamento online:", e);
    return { error: GENERIC };
  }
}
