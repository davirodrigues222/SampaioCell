"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Minus, PackageSearch, Plus, ShoppingBag, X } from "lucide-react";
import { formatPrice } from "@/lib/format";
import { paymentMethod } from "@/lib/admin/labels";
import { adminActions, useAdminData } from "@/lib/admin/store";
import type { PaymentMethod } from "@/lib/admin/types";
import { ProductPicker, type PickedLine } from "./product-picker";
import { useAction } from "./use-action";
import { AdminLoading, Card, EmptyState, Field, PageTitle, btn, iconBtn, inputClass, textareaClass } from "./ui";

const payments: PaymentMethod[] = ["pix", "dinheiro", "cartao"];
const parseMoney = (s: string) => (s.trim() ? Number(s.replace(/\./g, "").replace(",", ".")) : 0);

/** Venda feita na loja física: escolhe os produtos, a forma de pagamento e pronto. */
export function NewCounterSale() {
  const data = useAdminData();
  const router = useRouter();
  const action = useAction();
  const [lines, setLines] = useState<PickedLine[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [payment, setPayment] = useState<PaymentMethod | null>(null);
  const [discount, setDiscount] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  if (!data) return <AdminLoading />;

  const subtotal = Math.round(lines.reduce((s, l) => s + l.product.price * l.quantity, 0) * 100) / 100;
  const discountValue = parseMoney(discount);
  const total = Math.round((subtotal - (Number.isFinite(discountValue) ? discountValue : 0)) * 100) / 100;
  const units = lines.reduce((s, l) => s + l.quantity, 0);

  const setQty = (id: string, quantity: number) =>
    setLines((prev) => prev.map((l) => (l.product.id === id ? { ...l, quantity: Math.max(1, Math.min(quantity, l.product.stock)) } : l)));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lines.length) return action.setError("Escolha os produtos vendidos.");
    if (!payment) return action.setError("Escolha a forma de pagamento.");
    if (!Number.isFinite(discountValue) || discountValue < 0) return action.setError("Desconto inválido.");
    if (discountValue >= subtotal) return action.setError("O desconto não pode ser igual ou maior que o total.");
    let id = "";
    const ok = await action.run(async () => {
      id = await adminActions.createCounterSale({
        items: lines.map((l) => ({ productId: l.product.id, quantity: l.quantity })),
        payment,
        discount: Math.round(discountValue * 100) / 100,
        customerName: name.trim() || undefined,
        customerPhone: phone.trim() || undefined,
        notes: notes.trim() || undefined,
      });
    });
    if (ok) router.replace(`/admin/vendas/${id}`);
  };

  return (
    <>
      <PageTitle
        title="Nova venda no balcão"
        description="Para vendas feitas na loja. Os produtos saem do estoque e o valor entra no caixa."
        back={{ href: "/admin/vendas", label: "Vendas" }}
      />

      <form onSubmit={submit} className="grid gap-4 lg:grid-cols-[1fr_22rem] lg:items-start [&>*]:min-w-0">
        <Card title="Produtos vendidos">
          {lines.length ? (
            <ul className="divide-y divide-line">
              {lines.map((l) => (
                <li key={l.product.id} className="flex items-center gap-2 px-4 py-3 md:px-5">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{l.product.name}</span>
                    <span className="text-sm text-muted tabular-nums">{formatPrice(l.product.price)} · {l.product.stock} em estoque</span>
                  </span>
                  <span className="inline-flex items-center rounded-full border border-line">
                    <button type="button" onClick={() => setQty(l.product.id, l.quantity - 1)} disabled={l.quantity <= 1} className={iconBtn} aria-label={`Diminuir ${l.product.name}`}>
                      <Minus className="size-4" aria-hidden />
                    </button>
                    <span className="w-6 text-center font-semibold tabular-nums" aria-live="polite">{l.quantity}</span>
                    <button type="button" onClick={() => setQty(l.product.id, l.quantity + 1)} disabled={l.quantity >= l.product.stock} className={iconBtn} aria-label={`Aumentar ${l.product.name}`}>
                      <Plus className="size-4" aria-hidden />
                    </button>
                  </span>
                  <button type="button" onClick={() => setLines((p) => p.filter((x) => x.product.id !== l.product.id))} className={`${iconBtn} text-muted`} aria-label={`Tirar ${l.product.name}`}>
                    <X className="size-4" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={ShoppingBag} title="Nenhum produto ainda" text="Toque em Selecionar produtos para ver tudo o que está cadastrado." />
          )}
          <div className="border-t border-line p-4 md:px-5">
            <button type="button" onClick={() => setPickerOpen(true)} className={`${lines.length ? btn.secondary : btn.blue} w-full`}>
              <PackageSearch className="size-4" aria-hidden />
              {lines.length ? "Adicionar ou trocar produtos" : "Selecionar produtos"}
            </button>
          </div>
        </Card>

        <div className="space-y-4">
          <Card title="Pagamento">
            <div className="space-y-4 px-4 py-4 md:px-5">
              <div>
                <p id="pagamento-label" className="mb-1.5 text-sm font-semibold">Forma de pagamento</p>
                <div role="group" aria-labelledby="pagamento-label" className="grid grid-cols-3 gap-2">
                  {payments.map((p) => (
                    <button
                      key={p}
                      type="button"
                      aria-pressed={payment === p}
                      onClick={() => setPayment(p)}
                      className={`pressable min-h-11 rounded-xl border text-sm font-semibold ${payment === p ? "border-transparent bg-text text-surface" : "border-line hover:bg-text/5"}`}
                    >
                      {paymentMethod[p]}
                    </button>
                  ))}
                </div>
              </div>
              <Field label="Desconto (R$)" hint="Opcional.">
                <input value={discount} onChange={(e) => setDiscount(e.target.value)} inputMode="decimal" placeholder="0,00" autoComplete="off" className={`${inputClass} tabular-nums`} />
              </Field>
              <dl className="space-y-1 border-t border-line pt-3 text-sm">
                <div className="flex justify-between text-muted">
                  <dt>Subtotal ({units} {units === 1 ? "item" : "itens"})</dt>
                  <dd className="tabular-nums">{formatPrice(subtotal)}</dd>
                </div>
                {discountValue > 0 && (
                  <div className="flex justify-between text-muted">
                    <dt>Desconto</dt>
                    <dd className="tabular-nums">− {formatPrice(discountValue)}</dd>
                  </div>
                )}
                <div className="flex justify-between pt-1 text-base font-bold">
                  <dt>Total</dt>
                  <dd className="tabular-nums">{formatPrice(Math.max(total, 0))}</dd>
                </div>
              </dl>
            </div>
          </Card>

          <Card title="Cliente (opcional)">
            <div className="space-y-4 px-4 py-4 md:px-5">
              <Field label="Nome">
                <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" placeholder="Cliente no balcão" className={inputClass} />
              </Field>
              <Field label="WhatsApp" hint="Ajuda se ele voltar para trocar ou devolver.">
                <input value={phone} onChange={(e) => setPhone(e.target.value)} type="tel" inputMode="tel" autoComplete="off" placeholder="(85) 9 0000-0000" className={inputClass} />
              </Field>
              <Field label="Observações">
                <textarea value={notes} onChange={(e) => setNotes(e.target.value)} className={`${textareaClass} min-h-20`} />
              </Field>
            </div>
          </Card>

          {action.error && <p role="alert" className="text-sm font-medium text-red-700 dark:text-red-300">{action.error}</p>}
          <button type="submit" disabled={action.pending} className={`${btn.primary} w-full`}>
            <Check className="size-4" aria-hidden />
            {action.pending ? "Registrando…" : `Registrar venda${lines.length ? ` · ${formatPrice(Math.max(total, 0))}` : ""}`}
          </button>
        </div>
      </form>

      {pickerOpen && (
        <ProductPicker
          products={data.products}
          initial={lines}
          onClose={() => setPickerOpen(false)}
          onConfirm={(next) => {
            setLines(next);
            setPickerOpen(false);
          }}
        />
      )}
    </>
  );
}
