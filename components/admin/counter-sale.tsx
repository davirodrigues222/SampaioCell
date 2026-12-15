"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, CreditCard, Minus, PackageSearch, Plus, ShoppingBag, X } from "lucide-react";
import { formatPrice } from "@/lib/format";
import { computeFee, describeFee, feeOverride, feeOverrideError } from "@/lib/admin/fees";
import { adminActions, useAdminData } from "@/lib/admin/store";
import { FeeAdjust } from "./payment-lines";
import { PointChargeDialog, canRegisterWithoutCharge, chargesOnTerminal, useTerminals } from "./point-charge";
import { ProductPicker, type PickedLine } from "./product-picker";
import { useAction } from "./use-action";
import { confirmDialog } from "./dialogs";
import { AdminLoading, Card, EmptyState, Field, PageTitle, btn, iconBtn, inputClass, textareaClass } from "./ui";

const parseMoney = (s: string) => (s.trim() ? Number(s.replace(/\./g, "").replace(",", ".")) : 0);

/** Venda feita na loja física: escolhe os produtos, a forma de pagamento e pronto. */
export function NewCounterSale() {
  const data = useAdminData();
  const router = useRouter();
  const action = useAction();
  const [lines, setLines] = useState<PickedLine[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [methodId, setMethodId] = useState<string | null>(null);
  const [optionId, setOptionId] = useState("");
  const [passFee, setPassFee] = useState(false);
  /** Taxa ajustada na mão; undefined = a cadastrada. */
  const [feeText, setFeeText] = useState<string | undefined>();
  const [discount, setDiscount] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  /** Cobrando na maquininha ligada ao sistema (janela aberta). */
  const [charging, setCharging] = useState(false);
  /** Conferindo o modo da maquininha antes de registrar. */
  const [checking, setChecking] = useState(false);
  const { terminals } = useTerminals();
  if (!data) return <AdminLoading />;

  const subtotal = Math.round(lines.reduce((s, l) => s + l.product.price * l.quantity, 0) * 100) / 100;
  const discountValue = parseMoney(discount);
  const base = Math.max(Math.round((subtotal - (Number.isFinite(discountValue) ? discountValue : 0)) * 100) / 100, 0);
  const method = data.paymentMethods.find((m) => m.id === methodId);
  const option = method ? (method.options.length === 1 ? method.options[0] : method.options.find((o) => o.id === optionId)) : undefined;
  const hasFee = !!option && (option.percent > 0 || option.fixed > 0);
  const calc = computeFee(base, option, passFee && hasFee);
  const total = calc.gross;
  const override = feeOverride(feeText, total);
  const feeAdjusted = override !== undefined && !Number.isNaN(override);
  const fee = feeAdjusted ? override : calc.fee;
  const net = Math.round((total - fee) * 100) / 100;
  const units = lines.reduce((s, l) => s + l.quantity, 0);
  // maquininha do Mercado Pago ligada ao sistema: o valor vai direto para ela
  const terminal = chargesOnTerminal(method, terminals);

  const setQty = (id: string, quantity: number) =>
    setLines((prev) => prev.map((l) => (l.product.id === id ? { ...l, quantity: Math.max(1, Math.min(quantity, l.product.stock)) } : l)));

  /** Confere o formulário; devolve false (e mostra o erro) se faltar algo. */
  const validate = () => {
    if (!lines.length) return action.setError("Escolha os produtos vendidos."), false;
    if (!method) return action.setError("Escolha a forma de pagamento."), false;
    if (!option) return action.setError("Escolha a opção de pagamento (débito, crédito...)."), false;
    if (!Number.isFinite(discountValue) || discountValue < 0) return action.setError("Desconto inválido."), false;
    if (discountValue >= subtotal) return action.setError("O desconto não pode ser igual ou maior que o total."), false;
    if (Number.isNaN(override)) return action.setError(feeOverrideError), false;
    action.setError("");
    return true;
  };

  /** Pagou na maquininha: registra a venda e já liga ao pagamento (conferida, com a taxa real). */
  const registerCharged = async (payment: { account: string; paymentId: string }) => {
    const id = await adminActions.createCounterSale({
      items: lines.map((l) => ({ productId: l.product.id, quantity: l.quantity })),
      methodId: method!.id,
      optionId: option!.id,
      discount: Math.round(discountValue * 100) / 100,
      passFee: passFee && hasFee,
      customerName: name.trim() || undefined,
      customerPhone: phone.trim() || undefined,
      notes: notes.trim() || undefined,
    });
    // se a conferência falhar, a venda fica "a conferir" e dá para conferir na tela dela
    await adminActions.confirmCardMatch({ refKind: "pedido", refId: id, line: 0, ...payment }).catch(() => undefined);
    router.replace(`/admin/vendas/${id}`);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (checking) return;
    if (terminal) {
      if (validate()) setCharging(true);
      return;
    }
    if (!lines.length) return action.setError("Escolha os produtos vendidos.");
    if (!method) return action.setError("Escolha a forma de pagamento.");
    if (!option) return action.setError("Escolha a opção de pagamento (débito, crédito...).");
    if (!Number.isFinite(discountValue) || discountValue < 0) return action.setError("Desconto inválido.");
    if (discountValue >= subtotal) return action.setError("O desconto não pode ser igual ou maior que o total.");
    if (Number.isNaN(override)) return action.setError(feeOverrideError);
    setChecking(true);
    const check = await canRegisterWithoutCharge([method]);
    setChecking(false);
    if (!check.ok) return action.setError(check.message ?? "");
    let id = "";
    const ok = await action.run(async () => {
      id = await adminActions.createCounterSale({
        items: lines.map((l) => ({ productId: l.product.id, quantity: l.quantity })),
        methodId: method.id,
        optionId: option.id,
        discount: Math.round(discountValue * 100) / 100,
        passFee: passFee && hasFee,
        fee: feeAdjusted ? fee : undefined,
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
                {data.paymentMethods.length ? (
                  <div role="group" aria-labelledby="pagamento-label" className="grid grid-cols-2 gap-2">
                    {data.paymentMethods.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        aria-pressed={methodId === m.id}
                        onClick={() => {
                          setMethodId(m.id);
                          setOptionId(m.options.length === 1 ? m.options[0].id : "");
                          setFeeText(undefined);
                        }}
                        className={`pressable min-h-11 rounded-xl border px-2 text-sm font-semibold ${methodId === m.id ? "border-transparent bg-text text-surface" : "border-line hover:bg-text/5"}`}
                      >
                        {m.name}
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-muted">
                    Nenhuma forma cadastrada. Cadastre em <Link href="/admin/configuracoes" className="font-semibold text-text underline">Configurações</Link>.
                  </p>
                )}
              </div>
              {method && method.options.length > 1 && (
                <Field label={terminal ? "Como o cliente vai pagar?" : "Como o cliente pagou?"}>
                  <select
                    value={optionId}
                    onChange={(e) => {
                      setOptionId(e.target.value);
                      setFeeText(undefined);
                    }}
                    className={inputClass}
                  >
                    <option value="" disabled>Escolha…</option>
                    {method.options.map((o) => (
                      <option key={o.id} value={o.id}>{o.label} ({describeFee(o)})</option>
                    ))}
                  </select>
                </Field>
              )}
              <Field label="Desconto (R$)" hint="Opcional.">
                <input value={discount} onChange={(e) => setDiscount(e.target.value)} inputMode="decimal" placeholder="0,00" autoComplete="off" className={`${inputClass} tabular-nums`} />
              </Field>
              {hasFee && (
                <label className="flex min-h-11 items-start gap-3 text-sm">
                  <input type="checkbox" checked={passFee} onChange={(e) => setPassFee(e.target.checked)} className="mt-0.5 size-5 accent-brand-orange" />
                  <span>
                    <span className="font-semibold">Repassar a taxa para o cliente</span>
                    <span className="block text-muted">O cliente paga um pouco a mais e a loja recebe o valor cheio da venda.</span>
                  </span>
                </label>
              )}
              {!terminal && option && total > 0 && (method?.kind === "cartao" || calc.fee > 0) && (
                <FeeAdjust autoFee={calc.fee} paid={total} value={feeText} onChange={setFeeText} />
              )}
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
                {calc.surcharge > 0 && (
                  <div className="flex justify-between text-muted">
                    <dt>Acréscimo (taxa repassada)</dt>
                    <dd className="tabular-nums">+ {formatPrice(calc.surcharge)}</dd>
                  </div>
                )}
                <div className="flex justify-between pt-1 text-base font-bold">
                  <dt>Cliente paga</dt>
                  <dd className="tabular-nums">{formatPrice(total)}</dd>
                </div>
                {fee > 0 && (
                  <>
                    <div className="flex justify-between text-muted">
                      <dt>Taxa da maquininha ({feeAdjusted ? "ajustada" : describeFee(option!)})</dt>
                      <dd className="tabular-nums">− {formatPrice(fee)}</dd>
                    </div>
                    <div className="flex justify-between font-semibold text-emerald-700 dark:text-emerald-300">
                      <dt>Você recebe (líquido)</dt>
                      <dd className="tabular-nums">{formatPrice(net)}</dd>
                    </div>
                  </>
                )}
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
          {terminal ? (
            <>
              <button type="submit" className={`${btn.primary} w-full`}>
                <CreditCard className="size-4" aria-hidden />
                Cobrar {lines.length ? formatPrice(total) : ""} na maquininha
              </button>
              <p className="text-center text-xs text-muted">
                O valor vai direto para a {terminal.model}. A taxa real entra sozinha.{" "}
                <button
                  type="button"
                  disabled={action.pending}
                  onClick={async () => {
                    if (
                      validate() &&
                      (await confirmDialog({
                        title: "Registrar sem cobrar na maquininha?",
                        message: "Use só se o cliente já pagou de outro jeito (outra maquininha, Pix...).",
                        confirmLabel: "Registrar sem cobrar",
                      }))
                    ) {
                      void action.run(async () => {
                        const id = await adminActions.createCounterSale({
                          items: lines.map((l) => ({ productId: l.product.id, quantity: l.quantity })),
                          methodId: method!.id,
                          optionId: option!.id,
                          discount: Math.round(discountValue * 100) / 100,
                          passFee: passFee && hasFee,
                          customerName: name.trim() || undefined,
                          customerPhone: phone.trim() || undefined,
                          notes: notes.trim() || undefined,
                        });
                        router.replace(`/admin/vendas/${id}`);
                      });
                    }
                  }}
                  className="font-semibold text-text underline underline-offset-2"
                >
                  Registrar sem cobrar
                </button>
              </p>
            </>
          ) : (
            <button type="submit" disabled={action.pending || checking} className={`${btn.primary} w-full`}>
              <Check className="size-4" aria-hidden />
              {action.pending || checking ? "Registrando…" : `Registrar venda${lines.length ? ` · ${formatPrice(total)}` : ""}`}
            </button>
          )}
        </div>
      </form>

      {charging && method && option && (
        <PointChargeDialog
          methodId={method.id}
          optionId={option.id}
          optionLabel={option.label}
          amount={total}
          description={`Sampaio Cell · venda no balcão`}
          onPaid={registerCharged}
          onClose={() => setCharging(false)}
        />
      )}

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
