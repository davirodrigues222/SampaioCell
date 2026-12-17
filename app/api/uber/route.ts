import type { NextRequest } from "next/server";
import { syncDeliveryById } from "@/lib/order-delivery";

/**
 * Avisos da Uber Direct (webhook). Do aviso só se usa o número da entrega: a situação é sempre
 * conferida na API da Uber, então um aviso falso não consegue nada.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as { delivery_id?: unknown } | null;
  const id = String(body?.delivery_id ?? "");
  if (!/^del_[\w-]{1,100}$/.test(id)) return new Response(null, { status: 200 });
  try {
    await syncDeliveryById(id);
    return new Response(null, { status: 200 });
  } catch (e) {
    console.error("Aviso da Uber:", e);
    return new Response(null, { status: 500 }); // a Uber tenta de novo mais tarde
  }
}
