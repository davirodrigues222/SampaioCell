import type { NextRequest } from "next/server";
import { revalidateTag } from "next/cache";
import { CATALOG_TAG } from "@/lib/catalog-server";
import { onlinePaymentEnabled, syncPayment } from "@/lib/payments";

/**
 * Avisos do Mercado Pago (webhook). O aviso só traz o número da cobrança: o valor e a situação
 * são sempre conferidos na API do Mercado Pago, então um aviso falso não consegue nada.
 */
export async function POST(request: NextRequest) {
  if (!onlinePaymentEnabled()) return new Response(null, { status: 503 });

  const query = request.nextUrl.searchParams;
  const body = (await request.json().catch(() => null)) as { type?: string; data?: { id?: string | number } } | null;
  const type = query.get("type") ?? body?.type;
  const id = String(query.get("data.id") ?? body?.data?.id ?? "");
  // outros assuntos não interessam: responde "ok" para não repetirem
  if ((type !== "order" && type !== "orders") || !/^\w{1,64}$/.test(id)) return new Response(null, { status: 200 });

  try {
    // pagou ou devolveu → o estoque mudou, a loja precisa mostrar
    const { changed, feeSaved } = await syncPayment(id);
    if (changed) revalidateTag(CATALOG_TAG, { expire: 0 });
    // sem a taxa, pede para o Mercado Pago avisar de novo mais tarde (repetir não duplica nada)
    return new Response(null, { status: feeSaved ? 200 : 500 });
  } catch (e) {
    console.error("Aviso do Mercado Pago:", e);
    return new Response(null, { status: 500 }); // o Mercado Pago tenta de novo mais tarde
  }
}
