import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { CircleCheck, CircleX, Clock, MapPin } from "lucide-react";
import { ClearCart, WaitForPayment } from "@/components/cart/order-confirmation";
import { WhatsAppIcon } from "@/components/icons";
import { PageHeader } from "@/components/page-header";
import { isDeliveryActive, type DeliveryStatus } from "@/lib/delivery";
import { formatPrice } from "@/lib/format";
import { getOnlineOrder, type OnlineOrderStatus } from "@/lib/payments";
import { store } from "@/lib/store-info";
import { whatsappUrl } from "@/lib/whatsapp";

export const metadata: Metadata = {
  title: "Seu pedido",
  robots: { index: false, follow: false },
  referrer: "no-referrer", // o endereço desta página é só do cliente
};

const button =
  "pressable inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full px-6 font-semibold text-black";

const waiting = "A loja vai preparar o pacote e chamar o entregador no horário de funcionamento. Guarde esta página: o acompanhamento aparece aqui.";
const deliveryText: Record<DeliveryStatus, string> = {
  aguardando: waiting,
  pedindo: waiting,
  procurando: "Estamos chamando um entregador para o seu pedido.",
  buscando: "O entregador está indo buscar o seu pedido na loja.",
  coletado: "O entregador já está com o seu pedido.",
  "a-caminho": "O seu pedido está a caminho.",
  entregue: "Pedido entregue. Obrigado pela compra!",
  cancelada: waiting,
  devolvida: "O entregador não conseguiu entregar e o pacote voltou para a loja. Fale com a gente pelo WhatsApp.",
};

function confirmationMessage(order: OnlineOrderStatus) {
  return [
    `Olá, ${store.name}! Paguei o pedido nº ${order.number} pelo site. ✅`,
    "",
    ...order.items.map((i) => `• ${i.quantity}x ${i.name} — ${formatPrice(i.price * i.quantity)}`),
    order.shipping ? `• Entrega — ${formatPrice(order.shipping)}` : null,
    "",
    `*Total pago: ${formatPrice(order.total)}*`,
    order.paymentLabel ? `Pagamento: ${order.paymentLabel}` : null,
    order.paymentId ? `Nº do pagamento: ${order.paymentId}` : null,
    `Nome: ${order.name}`,
    "",
    order.delivery ? "Estou aguardando a entrega." : "Podemos combinar a retirada ou a entrega?",
  ]
    .filter((l) => l !== null)
    .join("\n");
}

async function OrderContent({ searchParams }: { searchParams: PageProps<"/pedido">["searchParams"] }) {
  await connection();
  const { codigo } = await searchParams;
  const order = typeof codigo === "string" ? await getOnlineOrder(codigo) : null;
  if (!order) notFound();

  const cancelled = order.status === "cancelado" || order.status === "devolvido";
  const state = cancelled ? "cancelado" : order.paid ? "pago" : "aguardando";

  return (
    <section className="mx-auto max-w-lg space-y-6 rounded-3xl border border-line bg-card p-5 md:p-8">
      <div className="text-center" role="status">
        {state === "pago" && <CircleCheck className="mx-auto size-14 text-emerald-600 dark:text-emerald-400" aria-hidden />}
        {state === "aguardando" && <Clock className="mx-auto size-14 text-accent" aria-hidden />}
        {state === "cancelado" && <CircleX className="mx-auto size-14 text-red-600 dark:text-red-400" aria-hidden />}
        <h2 className="mt-3 font-display text-2xl font-black">
          {state === "pago" && "Pagamento confirmado!"}
          {state === "aguardando" && "Aguardando o pagamento"}
          {state === "cancelado" && "Pedido cancelado"}
        </h2>
        <p className="mt-1 text-muted">
          Pedido nº <strong className="text-text tabular-nums">{order.number}</strong>
        </p>
      </div>

      <div className="rounded-2xl border border-line">
        <ul className="divide-y divide-line text-sm">
          {order.items.map((i, k) => (
            <li key={k} className="flex justify-between gap-3 px-4 py-3">
              <span className="min-w-0">
                {i.quantity}x {i.name}
              </span>
              <span className="shrink-0 font-semibold tabular-nums">{formatPrice(i.price * i.quantity)}</span>
            </li>
          ))}
          {!!order.shipping && (
            <li className="flex justify-between gap-3 px-4 py-3">
              <span>Entrega</span>
              <span className="shrink-0 font-semibold tabular-nums">{formatPrice(order.shipping)}</span>
            </li>
          )}
        </ul>
        <p className="flex justify-between border-t border-line px-4 py-3 font-bold">
          <span>Total</span>
          <span className="tabular-nums">{formatPrice(order.total)}</span>
        </p>
      </div>

      {state === "pago" && (
        <>
          <ClearCart order={order.number} />
          <div className="space-y-3">
            {order.delivery ? (
              <>
                <p className="text-center text-sm">
                  <strong>{deliveryText[order.delivery.status]}</strong>
                </p>
                {order.delivery.trackingUrl && isDeliveryActive(order.delivery.status) && (
                  <a
                    href={order.delivery.trackingUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`${button} bg-brand-orange hover:bg-brand-orange-strong`}
                  >
                    <MapPin className="size-5" aria-hidden />
                    Acompanhar o entregador
                  </a>
                )}
              </>
            ) : (
              <p className="text-center text-sm">
                <strong>Último passo:</strong> envie a confirmação para a loja e combine a retirada ou a entrega.
              </p>
            )}
            <a
              href={whatsappUrl(confirmationMessage(order))}
              target="_blank"
              rel="noopener noreferrer"
              className={`${button} bg-[#25D366] hover:brightness-110 active:brightness-95`}
            >
              <WhatsAppIcon className="size-5" />
              Enviar confirmação no WhatsApp
            </a>
          </div>
        </>
      )}

      {state === "aguardando" && (
        <div className="space-y-3 text-center text-sm">
          <WaitForPayment />
          <p className="text-muted">
            Já pagou? A confirmação costuma chegar em instantes e esta página se atualiza sozinha. Se o pagamento foi
            recusado, volte à sacola e tente de novo.
          </p>
          <a href="/sacola" className={`${button} bg-brand-orange hover:bg-brand-orange-strong`}>
            Voltar para a sacola
          </a>
        </div>
      )}

      {state !== "pago" && (
        <a
          href={whatsappUrl(`Olá! Preciso de ajuda com o pedido nº ${order.number}.`)}
          target="_blank"
          rel="noopener noreferrer"
          className="flex min-h-11 items-center justify-center gap-2 text-sm font-semibold text-accent underline"
        >
          Falar com a loja sobre este pedido
        </a>
      )}
    </section>
  );
}

export default function OrderPage(props: PageProps<"/pedido">) {
  return (
    <>
      <PageHeader title="Seu pedido" />
      <div className="container-page py-6 md:py-10">
        <Suspense fallback={<p className="py-16 text-center text-muted">Conferindo o pagamento…</p>}>
          <OrderContent searchParams={props.searchParams} />
        </Suspense>
      </div>
    </>
  );
}
