"use server";

import { cleanAddress, feeChanged, type Address, type ShippingQuote } from "@/lib/delivery";
import { createCheckout, onlinePaymentEnabled, type OnlineOrder } from "@/lib/payments";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { deliveryEnabled, DeliveryError, quoteDelivery } from "@/lib/uber-direct";

/** `fee`: o frete mudou; a pessoa confere o novo total antes de pagar. */
type Result = { url: string } | { error: string; fee?: number };

const shippingEnabled = () => onlinePaymentEnabled() && deliveryEnabled();

const DELIVERY_GENERIC = "Não foi possível calcular o frete agora. Tente de novo ou finalize pelo WhatsApp.";

/** Preço da entrega até o endereço. */
export async function quoteShipping(input: Address): Promise<ShippingQuote | { error: string }> {
  const clean = cleanAddress(input);
  if ("error" in clean) return clean;
  if (!shippingEnabled()) return { error: DELIVERY_GENERIC };
  try {
    const { fee, minutes } = await quoteDelivery(clean.address);
    return { fee, minutes };
  } catch (e) {
    if (e instanceof DeliveryError && e.refused) return { error: `${e.message} Se preferir, combine a entrega pelo WhatsApp.` };
    console.error("Frete:", e);
    return { error: DELIVERY_GENERIC };
  }
}

const GENERIC = "Não foi possível abrir o pagamento agora. Tente de novo ou finalize pelo WhatsApp.";

/** Grava o pedido e devolve o endereço da página de pagamento do Mercado Pago. */
export async function startOnlineCheckout(input: {
  name: string;
  phone: string;
  items: { productId: string; quantity: number }[];
  /** Receber em casa: o endereço e o frete que a pessoa viu na tela. */
  delivery?: { address: Address; fee: number };
}): Promise<Result> {
  if (!onlinePaymentEnabled()) return { error: GENERIC };
  try {
    const base = { p_name: input.name, p_phone: input.phone, p_items: input.items };
    let order;
    if (input.delivery) {
      const clean = cleanAddress(input.delivery.address);
      if ("error" in clean) return clean;
      // o preço que vale é o da transportadora, nunca o que veio do navegador
      const quote = await quoteShipping(clean.address);
      if ("error" in quote) return quote;
      if (quote.fee !== input.delivery.fee) return { error: feeChanged(quote.fee), fee: quote.fee };
      order = supabaseAdmin().rpc("create_delivery_order", { ...base, p_address: clean.address, p_fee: quote.fee });
    } else {
      order = supabaseAdmin().rpc("create_online_order", base);
    }
    const { data, error } = await order;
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
