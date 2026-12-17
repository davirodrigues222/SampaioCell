"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Bike, CreditCard, MapPin, Minus, Plus, ShoppingBag, Trash2, Truck } from "lucide-react";
import { quoteShipping, startOnlineCheckout } from "@/app/(site)/sacola/actions";
import { addressText, cleanAddress, DELIVERY_RADIUS_KM, emptyAddress, type Address, type ShippingQuote } from "@/lib/delivery";
import { formatPrice } from "@/lib/format";
import { store } from "@/lib/store-info";
import { supabaseBrowser } from "@/lib/supabase/client";
import { whatsappUrl } from "@/lib/whatsapp";
import { WhatsAppIcon } from "../icons";
import { CartSkeleton } from "../skeletons";
import { cart, cartCount, cartTotal, useCart, type CartItem } from "./cart-store";
import { DeliveryAddress } from "./delivery-address";
import { StickyBar, useOffscreen } from "./sticky-buy-bar";

type Delivery = "local" | "casa" | "nacional";

function buildOrderMessage(items: CartItem[], name: string, delivery: Delivery, address: Address, orderNumber?: number) {
  const home = cleanAddress(address);
  const lines = items.map((i) => `• ${i.quantity}x ${i.name} — ${formatPrice(i.price * i.quantity)}`);
  return [
    orderNumber
      ? `Olá, ${store.name}! Fiz o pedido nº ${orderNumber} pelo site:`
      : `Olá, ${store.name}! Gostaria de fazer este pedido pelo site:`,
    "",
    ...lines,
    "",
    `*Total: ${formatPrice(cartTotal(items))}*`,
    "",
    delivery === "local"
      ? "Entrega: retirada na loja / Uber Flash (Fortaleza e RMF)"
      : delivery === "casa"
      ? `Entrega em casa (frete a combinar)${"address" in home ? `: ${addressText(home.address)}` : ""}`
      : "Entrega: envio para fora de Fortaleza",
    name.trim() ? `Nome: ${name.trim()}` : null,
    "",
    "Podemos combinar o pagamento?",
  ]
    .filter((l) => l !== null)
    .join("\n");
}

const noopSubscribe = () => () => {};

const stepButton =
  "pressable flex size-11 items-center justify-center rounded-full hover:bg-text/5 active:bg-text/10 disabled:opacity-40";

/** Erros de validação que vêm do banco e o cliente consegue corrigir. */
const fixableErrors = ["informe seu nome", "telefone inválido", "nenhum produto disponível"];

export function CartView({ onlinePayment, homeDelivery }: { onlinePayment: boolean; homeDelivery: boolean }) {
  const items = useCart();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [city, setCity] = useState("");
  const [delivery, setDelivery] = useState<Delivery>("local");
  const [address, setAddress] = useState(emptyAddress);
  // frete do endereço digitado; mudou o endereço, calcula de novo
  const [quote, setQuote] = useState<ShippingQuote | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  // a sacola fica no navegador: até a página "acordar" no cliente, mostra o esqueleto em vez de "vazia"
  const hydrated = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const finalizeOffscreen = useOffscreen("finalizar", hydrated && items.length > 0);

  if (!hydrated) return <CartSkeleton />;

  if (items.length === 0) {
    return (
      <div className="mx-auto max-w-md rounded-3xl border border-dashed border-line p-8 text-center md:p-10">
        <ShoppingBag className="mx-auto size-10 text-muted" aria-hidden />
        <p className="mt-4 text-lg font-semibold">Sua sacola está vazia</p>
        <p className="mt-1 text-sm text-muted">Explore a loja e adicione os produtos que quiser.</p>
        <Link
          href="/loja"
          className="pressable mt-6 inline-flex min-h-12 items-center rounded-full bg-brand-orange px-6 font-semibold text-black hover:bg-brand-orange-strong active:bg-brand-orange-strong"
        >
          Ir para a loja
        </Link>
      </div>
    );
  }

  const needsQuote = delivery === "casa" && !quote;
  const shipping = delivery === "casa" && quote ? quote.fee : 0;
  const total = cartTotal(items) + shipping;
  // fora de Fortaleza o frete ainda é combinado antes: o pagamento online fica só para a região
  const canPayOnline = onlinePayment && delivery !== "nacional";
  const count = cartCount(items);

  /** Confere nome e telefone; se faltar, avisa e leva o cliente até o formulário. */
  function contactOk() {
    if (name.trim().length >= 2 && phone.replace(/\D/g, "").length >= 10) return true;
    setError("Informe seu nome e WhatsApp com DDD para a loja confirmar o pedido.");
    document.getElementById("finalizar")?.scrollIntoView({ block: "center" });
    return false;
  }

  async function calculateShipping() {
    if (sending) return;
    const clean = cleanAddress(address);
    if ("error" in clean) {
      setError(clean.error);
      document.getElementById("finalizar")?.scrollIntoView({ block: "center" });
      return;
    }
    setSending(true);
    setError("");
    try {
      const result = await quoteShipping(clean.address);
      if ("fee" in result) setQuote(result);
      else setError(result.error);
    } catch {
      setError("Não foi possível calcular o frete agora. Tente de novo ou finalize pelo WhatsApp.");
    }
    setSending(false);
  }

  /** Grava o pedido e abre a página de pagamento do Mercado Pago. A sacola só esvazia depois de pago. */
  async function payOnline() {
    if (sending || !contactOk()) return;
    setSending(true);
    setError("");
    try {
      const result = await startOnlineCheckout({
        name: name.trim(),
        phone: phone.trim(),
        items: items.map((i) => ({ productId: i.id, quantity: i.quantity })),
        delivery: delivery === "casa" && quote ? { address, fee: quote.fee } : undefined,
      });
      if ("url" in result) {
        window.location.href = result.url;
        return;
      }
      const { error: message, fee } = result;
      if (fee) setQuote((q) => q && { ...q, fee });
      setError(message);
    } catch {
      setError("Não foi possível abrir o pagamento agora. Tente de novo ou finalize pelo WhatsApp.");
    }
    setSending(false);
  }

  /** Grava o pedido no painel da loja e abre o WhatsApp com o número dele. */
  async function finalize() {
    if (sending || !contactOk()) return;
    setSending(true);
    setError("");
    const { data, error: rpcError } = await supabaseBrowser().rpc("create_site_order", {
      p_name: name.trim(),
      p_phone: phone.trim(),
      p_city: delivery === "nacional" ? city.trim() : "Fortaleza/RMF",
      p_channel: delivery === "nacional" ? "online" : "whatsapp",
      p_items: items.map((i) => ({ productId: i.id, quantity: i.quantity })),
    });
    if (rpcError && fixableErrors.some((m) => rpcError.message.includes(m))) {
      setSending(false);
      setError(rpcError.message.charAt(0).toUpperCase() + rpcError.message.slice(1) + ".");
      return;
    }
    // mesmo se a gravação falhar (sem internet, etc.), o cliente segue para o WhatsApp: a venda não se perde
    const message = buildOrderMessage(items, name, delivery, address, rpcError ? undefined : (data as number));
    if (!rpcError) cart.clear();
    window.location.href = whatsappUrl(message);
  }

  return (
    <div className="grid gap-6 md:gap-8 lg:grid-cols-[1fr_380px]">
      {/* Itens */}
      <section aria-label="Itens da sacola">
        <ul className="divide-y divide-line rounded-3xl border border-line bg-card">
          {items.map((item) => (
            <li key={item.id} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-2 p-4 sm:flex sm:gap-4 sm:p-5">
              <div className="min-w-0 sm:flex-1">
                <Link href={`/produto/${item.slug}`} className="font-semibold hover:text-accent active:text-accent">
                  {item.name}
                </Link>
                <p className="text-sm text-muted">{formatPrice(item.price)} cada</p>
              </div>
              {/* no celular a lixeira fica no canto, ao lado do nome */}
              <button
                type="button"
                onClick={() => cart.remove(item.id)}
                className="pressable -mr-2 flex size-11 items-center justify-center self-start rounded-full text-muted hover:bg-red-500/10 hover:text-red-600 active:bg-red-500/10 active:text-red-600 sm:order-last sm:mr-0 sm:self-auto dark:hover:text-red-300"
                aria-label={`Remover ${item.name}`}
              >
                <Trash2 className="size-5" />
              </button>
              <div className="col-span-2 flex items-center justify-between gap-4 sm:justify-end">
                <div className="inline-flex items-center rounded-full border border-line">
                  <button
                    type="button"
                    onClick={() => cart.setQuantity(item.id, item.quantity - 1)}
                    className={stepButton}
                    aria-label={`Diminuir quantidade de ${item.name}`}
                  >
                    <Minus className="size-4" />
                  </button>
                  <span className="w-8 text-center font-semibold tabular-nums" aria-live="polite">
                    {item.quantity}
                  </span>
                  <button
                    type="button"
                    onClick={() => cart.setQuantity(item.id, item.quantity + 1)}
                    disabled={item.quantity >= item.maxQuantity}
                    className={stepButton}
                    aria-label={`Aumentar quantidade de ${item.name}`}
                  >
                    <Plus className="size-4" />
                  </button>
                </div>
                <p className="text-right text-lg font-bold tabular-nums sm:w-24 sm:text-base">
                  {formatPrice(item.price * item.quantity)}
                </p>
              </div>
            </li>
          ))}
        </ul>
        <button
          type="button"
          onClick={() => cart.clear()}
          className="mt-2 inline-flex min-h-11 items-center text-sm text-muted hover:text-red-600 active:text-red-600 dark:hover:text-red-300"
        >
          Esvaziar sacola
        </button>
      </section>

      {/* Resumo */}
      <aside className="h-fit space-y-5 rounded-3xl border border-line bg-card p-5 md:space-y-6 md:p-6 lg:sticky lg:top-32">
        <div className="flex items-baseline justify-between">
          <span className="text-muted">
            {count} {count === 1 ? "item" : "itens"}
          </span>
          <span className="font-display text-3xl font-black tabular-nums">{formatPrice(total)}</span>
        </div>

        <fieldset className="space-y-2">
          <legend className="mb-2 text-sm font-semibold">{homeDelivery ? "Como você quer receber?" : "Onde você está?"}</legend>
          <DeliveryOption
            checked={delivery === "local"}
            onChange={() => setDelivery("local")}
            icon={<MapPin className="size-5 text-accent" aria-hidden />}
            title={homeDelivery ? "Retirar na loja" : "Fortaleza e Região Metropolitana"}
            text={homeDelivery ? "Grátis. Você também pode mandar um Uber Flash buscar." : "Retire na loja ou peça um Uber Flash para buscar."}
          />
          {homeDelivery && (
            <DeliveryOption
              checked={delivery === "casa"}
              onChange={() => setDelivery("casa")}
              icon={<Bike className="size-5 text-accent" aria-hidden />}
              title="Receber em casa"
              text={`Para endereços até ${DELIVERY_RADIUS_KM} km da loja. O frete é calculado na hora.`}
            />
          )}
          <DeliveryOption
            checked={delivery === "nacional"}
            onChange={() => setDelivery("nacional")}
            icon={<Truck className="size-5 text-accent-2" aria-hidden />}
            title="Outras cidades e estados"
            text="Frete e pagamento combinados pelo WhatsApp."
          />
        </fieldset>

        <label className="block">
          <span className="text-sm font-semibold">Seu nome</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            autoComplete="name"
            autoCapitalize="words"
            enterKeyHint="next"
            className="mt-2 h-12 w-full rounded-xl border border-line bg-surface px-4 focus:border-brand-orange focus:outline-none"
          />
        </label>
        <label className="block">
          <span className="text-sm font-semibold">Seu WhatsApp (com DDD)</span>
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            required
            type="tel"
            inputMode="tel"
            autoComplete="tel-national"
            placeholder="(85) 9 0000-0000"
            enterKeyHint={delivery === "nacional" ? "next" : "done"}
            className="mt-2 h-12 w-full rounded-xl border border-line bg-surface px-4 focus:border-brand-orange focus:outline-none"
          />
        </label>
        {delivery === "nacional" && (
          <label className="block">
            <span className="text-sm font-semibold">Cidade / estado</span>
            <input
              value={city}
              onChange={(e) => setCity(e.target.value)}
              autoComplete="address-level2"
              placeholder="Ex.: Recife/PE"
              enterKeyHint="done"
              className="mt-2 h-12 w-full rounded-xl border border-line bg-surface px-4 focus:border-brand-orange focus:outline-none"
            />
          </label>
        )}

        {delivery === "casa" && (
          <DeliveryAddress
            address={address}
            quote={quote}
            disabled={sending}
            onChange={(a) => {
              setAddress(a);
              setQuote(null);
            }}
          />
        )}

        {error && (
          <p role="alert" className="text-sm font-medium text-red-700 dark:text-red-300">
            {error}
          </p>
        )}
        {canPayOnline && (
          <button
            id="finalizar"
            type="button"
            onClick={needsQuote ? calculateShipping : payOnline}
            disabled={sending}
            className="pressable flex h-12 w-full items-center justify-center gap-2 rounded-full bg-brand-orange font-semibold text-black hover:bg-brand-orange-strong disabled:opacity-70"
          >
            {needsQuote ? <Bike className="size-5" aria-hidden /> : <CreditCard className="size-5" aria-hidden />}
            {sending ? "Aguarde…" : needsQuote ? "Calcular o frete" : "Pagar agora (Pix ou cartão)"}
          </button>
        )}
        <button
          id={canPayOnline ? undefined : "finalizar"}
          type="button"
          onClick={finalize}
          disabled={sending}
          className="pressable flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#25D366] font-semibold text-black hover:brightness-110 active:brightness-95 disabled:opacity-70"
        >
          <WhatsAppIcon className="size-5" />
          {sending ? "Aguarde…" : canPayOnline ? "Combinar pelo WhatsApp" : "Finalizar pedido no WhatsApp"}
        </button>
        <p className="text-xs leading-relaxed text-muted">
          {delivery === "casa"
            ? "O pagamento é feito com segurança no Mercado Pago, já com o frete. Depois de pago, a loja prepara o pacote e chama o entregador no horário de funcionamento."
            : canPayOnline
            ? "O pagamento é feito com segurança no Mercado Pago. Depois de pagar, você envia a confirmação para o WhatsApp da loja e combina a retirada ou a entrega (o transporte não está incluído)."
            : "Você será direcionado ao WhatsApp da loja com o resumo do pedido para combinar pagamento (Pix, cartão ou dinheiro) e retirada."}
          {delivery === "nacional" && " Para envios, calculamos o frete e combinamos tudo por lá."}
        </p>
        <p className="text-xs leading-relaxed text-muted">
          Ao finalizar, você concorda com os{" "}
          <Link href="/termos" className="font-semibold text-text underline">Termos de uso</Link> e a{" "}
          <Link href="/privacidade" className="font-semibold text-text underline">Política de privacidade</Link>.
        </p>
      </aside>

      {/* Celular: total e finalizar sempre à mão enquanto o resumo não está na tela */}
      <StickyBar visible={finalizeOffscreen}>
        <div className="min-w-0">
          <p className="text-xs text-muted">
            Total · {count} {count === 1 ? "item" : "itens"}
          </p>
          <p className="text-lg leading-tight font-bold tabular-nums">{formatPrice(total)}</p>
        </div>
        <button
          type="button"
          onClick={!canPayOnline ? finalize : needsQuote ? calculateShipping : payOnline}
          disabled={sending}
          tabIndex={finalizeOffscreen ? undefined : -1}
          className={`pressable flex h-12 flex-1 items-center justify-center gap-2 rounded-full px-4 font-semibold text-black active:brightness-95 disabled:opacity-70 ${canPayOnline ? "bg-brand-orange" : "bg-[#25D366]"}`}
        >
          {needsQuote ? <Bike className="size-5 shrink-0" aria-hidden /> : canPayOnline ? <CreditCard className="size-5 shrink-0" aria-hidden /> : <WhatsAppIcon className="size-5 shrink-0" />}
          {sending ? "Aguarde…" : needsQuote ? "Calcular o frete" : canPayOnline ? "Pagar agora" : "Finalizar"}
        </button>
      </StickyBar>
    </div>
  );
}

function DeliveryOption({
  checked,
  onChange,
  icon,
  title,
  text,
}: {
  checked: boolean;
  onChange: () => void;
  icon: React.ReactNode;
  title: string;
  text: string;
}) {
  return (
    <label
      className={`pressable flex cursor-pointer gap-3 rounded-2xl border p-4 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-orange ${
        checked ? "border-brand-orange bg-brand-orange/5" : "border-line hover:border-text/25 active:border-text/25"
      }`}
    >
      <input type="radio" name="entrega" checked={checked} onChange={onChange} className="sr-only" />
      <span className="mt-0.5">{icon}</span>
      <span>
        <span className="block text-sm font-semibold">{title}</span>
        <span className="block text-xs text-muted">{text}</span>
      </span>
    </label>
  );
}
