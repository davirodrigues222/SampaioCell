"use client";

/**
 * PRÉVIA da integração com a maquininha do Mercado Pago.
 * Tudo aqui é simulado: não grava no banco e não fala com a maquininha.
 * Serve para a loja ver e ajustar o fluxo antes da integração de verdade.
 */
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, CircleSlash, CreditCard, Link2, Loader2, Smartphone, WifiOff, X } from "lucide-react";
import { formatPrice } from "@/lib/format";
import { Badge, Card, ChoiceGroup, Field, PageTitle, StatTile, btn, iconBtn, inputClass } from "./ui";

/* ---------- Dados de exemplo ---------- */

type CardType = "debito" | "credito";

/** Taxas de exemplo ("receber na hora"). As de verdade virão do próprio Mercado Pago. */
function exampleFee(amount: number, type: CardType, installments: number) {
  const pct = type === "debito" ? 1.99 : installments === 1 ? 4.98 : 4.98 + installments * 3.2;
  const fee = Math.round(amount * pct) / 100;
  return { fee, net: Math.round((amount - fee) * 100) / 100 };
}

const cardLabel = (type: CardType, installments: number) =>
  type === "debito" ? "Débito" : installments === 1 ? "Crédito à vista" : `Crédito ${installments}x`;

/* ---------- Página ---------- */

export function CardMachinePreview() {
  return (
    <>
      <PageTitle
        title="Maquininha (prévia)"
        back={{ href: "/admin/configuracoes", label: "Configurações" }}
        description="Como vai funcionar a cobrança integrada e a conferência com o Mercado Pago."
      />
      <p role="note" className="mb-5 flex gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
        <AlertTriangle className="size-5 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden />
        <span>
          <strong>Isto é só uma simulação.</strong> Nada aqui é gravado nem enviado para a maquininha. Use os botões “Simular” para ver cada situação.
        </span>
      </p>
      <div className="space-y-6">
        <ChargeDemo />
        <ReconcileDemo />
      </div>
    </>
  );
}

/* ---------- 1. Cobrar na maquininha ---------- */

type Phase =
  | { step: "idle" }
  | { step: "waiting"; seconds: number }
  | { step: "approved" }
  | { step: "done" }
  | { step: "declined" }
  | { step: "offline" }
  | { step: "manual" }
  | { step: "manual-done"; machine: string };

function ChargeDemo() {
  const [amount] = useState(70);
  const [type, setType] = useState<CardType>("credito");
  const [installments, setInstallments] = useState(2);
  const [phase, setPhase] = useState<Phase>({ step: "idle" });
  const { fee, net } = exampleFee(amount, type, installments);
  const label = cardLabel(type, installments);

  return (
    <section aria-labelledby="cobrar-titulo">
      <h2 id="cobrar-titulo" className="mb-1 text-lg font-bold">1. Cobrar na maquininha</h2>
      <p className="mb-3 text-sm text-muted">Na venda no balcão e na entrega da OS, no lugar de escolher a forma de pagamento à mão.</p>
      <div className="grid gap-4 lg:grid-cols-[1fr_22rem] lg:items-start [&>*]:min-w-0">
        <Card title="Pagamento · Venda no balcão #1012">
          <div className="space-y-4 p-4 md:p-5">
            <div className="flex items-baseline justify-between">
              <span className="text-muted">Total da venda</span>
              <span className="font-display text-3xl font-black tabular-nums">{formatPrice(amount)}</span>
            </div>
            <ChoiceGroup
              label="Cartão"
              options={[
                { value: "debito", label: "Débito" },
                { value: "credito", label: "Crédito" },
              ]}
              value={type}
              onChange={setType}
            />
            {type === "credito" && (
              <Field label="Parcelas">
                <select value={installments} onChange={(e) => setInstallments(Number(e.target.value))} className={inputClass}>
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>{n === 1 ? "À vista" : `${n}x de ${formatPrice(amount / n)}`}</option>
                  ))}
                </select>
              </Field>
            )}
            <button type="button" onClick={() => setPhase({ step: "waiting", seconds: 0 })} className={`${btn.blue} w-full`}>
              <Smartphone className="size-4" aria-hidden /> Cobrar na maquininha
            </button>
            <button type="button" onClick={() => setPhase({ step: "manual" })} className={`${btn.ghost} w-full`}>
              Lançar manual (outra maquininha, Pix, dinheiro)
            </button>
            {phase.step === "manual-done" && (
              <p role="status" className="text-sm">
                Venda registrada · {phase.machine} · {label} · <Badge tone="warning">A conferir</Badge>
              </p>
            )}
            {phase.step === "done" && (
              <p role="status" className="text-sm">
                Venda registrada · Maquininha Mercado Pago · {label} · <Badge tone="success">Conferido</Badge>
              </p>
            )}
          </div>
        </Card>

        <Card title="Por trás">
          <ul className="space-y-2 p-4 text-sm text-muted md:px-5">
            <li>• O valor vai sozinho para a maquininha, sem digitar.</li>
            <li>• Aprovado: a venda já entra com o valor que o cliente pagou, a taxa real e o que cai na conta.</li>
            <li>• Falhou a maquininha ou a internet: “Lançar manual” registra a venda na hora e ela fica “a conferir”.</li>
            <li>• A conferência (abaixo) acerta depois a taxa de quem ficou “a conferir”.</li>
          </ul>
        </Card>
      </div>

      {phase.step !== "idle" && phase.step !== "done" && phase.step !== "manual-done" && (
        <ChargeDialog phase={phase} setPhase={setPhase} amount={amount} label={label} fee={fee} net={net} />
      )}
    </section>
  );
}

function ChargeDialog({
  phase,
  setPhase,
  amount,
  label,
  fee,
  net,
}: {
  phase: Phase;
  setPhase: (p: Phase) => void;
  amount: number;
  label: string;
  fee: number;
  net: number;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const [machine, setMachine] = useState("Maquininha Mercado Pago");
  const waiting = phase.step === "waiting";
  const close = () => setPhase({ step: "idle" });

  // relógio da espera (só para a simulação parecer real)
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => setPhase({ step: "waiting", seconds: phase.step === "waiting" ? phase.seconds + 1 : 0 }), 1000);
    return () => clearInterval(t);
  }, [waiting, phase, setPhase]);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !waiting && close();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-labelledby="cobranca-titulo">
      <div className="absolute inset-0 animate-fade-in bg-black/60" aria-hidden onClick={waiting ? undefined : close} />
      <div className="relative w-full max-w-md rounded-t-3xl bg-card p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-3xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 id="cobranca-titulo" className="font-bold">
            {phase.step === "manual" ? "Lançar manual" : "Cobrança na maquininha"}
          </h2>
          {!waiting && (
            <button ref={closeRef} type="button" onClick={close} className={`${iconBtn} -mr-2`} aria-label="Fechar">
              <X className="size-5" aria-hidden />
            </button>
          )}
        </div>

        {waiting && (
          <div className="space-y-4 text-center" role="status">
            <Loader2 className="mx-auto size-12 animate-spin text-accent-2" aria-hidden />
            <div>
              <p className="text-lg font-bold">Aguardando o cliente passar o cartão</p>
              <p className="text-sm text-muted">
                {formatPrice(amount)} · {label} · Maquininha Mercado Pago
              </p>
              <p className="mt-1 text-xs text-muted tabular-nums">{phase.seconds}s</p>
            </div>
            <SimulateBar
              options={[
                ["Aprovar", () => setPhase({ step: "approved" })],
                ["Recusar", () => setPhase({ step: "declined" })],
                ["Sem conexão", () => setPhase({ step: "offline" })],
              ]}
            />
            <div className="grid gap-2">
              <button type="button" onClick={() => setPhase({ step: "idle" })} className={btn.secondary}>Cancelar cobrança</button>
              <button type="button" onClick={() => setPhase({ step: "manual" })} className={btn.ghost}>A maquininha travou? Lançar manual</button>
            </div>
          </div>
        )}

        {phase.step === "approved" && (
          <div className="space-y-4" role="status">
            <div className="text-center">
              <CheckCircle2 className="mx-auto size-12 text-emerald-600 dark:text-emerald-400" aria-hidden />
              <p className="mt-2 text-lg font-bold">Pagamento aprovado</p>
              <p className="text-sm text-muted">{label} · conferido com o Mercado Pago</p>
            </div>
            <dl className="space-y-1.5 rounded-2xl border border-line p-4 text-sm">
              <div className="flex justify-between"><dt className="text-muted">Cliente pagou</dt><dd className="tabular-nums">{formatPrice(amount)}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">Taxa da maquininha</dt><dd className="tabular-nums">− {formatPrice(fee)}</dd></div>
              <div className="flex justify-between font-bold text-emerald-700 dark:text-emerald-300"><dt>Cai na sua conta (hoje)</dt><dd className="tabular-nums">{formatPrice(net)}</dd></div>
            </dl>
            <p className="text-xs text-muted">No Financeiro: entrada de {formatPrice(amount)} e saída “Taxas de cartão” de {formatPrice(fee)}, lançadas sozinhas.</p>
            <button type="button" onClick={() => setPhase({ step: "done" })} className={`${btn.primary} w-full`}>Concluir venda</button>
          </div>
        )}

        {(phase.step === "declined" || phase.step === "offline") && (
          <div className="space-y-4">
            <div className="text-center" role="alert">
              {phase.step === "declined" ? (
                <CircleSlash className="mx-auto size-12 text-red-600 dark:text-red-400" aria-hidden />
              ) : (
                <WifiOff className="mx-auto size-12 text-amber-600 dark:text-amber-400" aria-hidden />
              )}
              <p className="mt-2 text-lg font-bold">{phase.step === "declined" ? "Cartão recusado" : "A maquininha não respondeu"}</p>
              <p className="text-sm text-muted">
                {phase.step === "declined"
                  ? "Peça outro cartão ou outra forma de pagamento. Nada foi cobrado."
                  : "Pode ser a internet da maquininha ou da loja. Nada foi cobrado. A venda não fica travada."}
              </p>
            </div>
            <div className="grid gap-2">
              <button type="button" onClick={() => setPhase({ step: "waiting", seconds: 0 })} className={btn.blue}>Tentar de novo</button>
              <button type="button" onClick={() => setPhase({ step: "manual" })} className={btn.secondary}>Lançar manual</button>
            </div>
          </div>
        )}

        {phase.step === "manual" && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              setPhase({ step: "manual-done", machine });
            }}
          >
            <p className="text-sm text-muted">
              Para quando a cobrança integrada falhar ou o cliente pagar na outra maquininha. A venda é registrada agora com a taxa
              cadastrada e fica <strong className="text-text">“a conferir”</strong> até a conferência com o Mercado Pago.
            </p>
            <ChoiceGroup
              label="Onde foi pago"
              options={[
                { value: "Maquininha Mercado Pago", label: "Maquininha Mercado Pago" },
                { value: "Outra maquininha", label: "Outra maquininha" },
              ]}
              value={machine}
              onChange={setMachine}
            />
            <p className="rounded-xl bg-text/5 p-3 text-sm">
              {formatPrice(amount)} · {label} · taxa estimada {formatPrice(fee)}
            </p>
            <button type="submit" className={`${btn.primary} w-full`}>Registrar venda</button>
          </form>
        )}
      </div>
    </div>
  );
}

function SimulateBar({ options }: { options: [string, () => void][] }) {
  return (
    <div className="rounded-xl border border-dashed border-amber-500/60 p-2">
      <p className="mb-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300">Simular o que a maquininha responde</p>
      <div className="flex gap-1.5">
        {options.map(([label, fn]) => (
          <button key={label} type="button" onClick={fn} className={`${btn.ghost} min-h-10! flex-1 px-2! text-xs`}>{label}</button>
        ))}
      </div>
    </div>
  );
}

/* ---------- 2. Conferência com o Mercado Pago ---------- */

type MpPayment = {
  id: string;
  time: string;
  label: string;
  gross: number;
  fee: number;
  /** Venda do sistema que parece ser este pagamento. */
  suggestion?: { ref: string; amount: number; estimatedFee: number };
  status: "sugerido" | "conferido" | "sem-venda" | "ignorado";
};

const initialPayments: MpPayment[] = [
  { id: "1", time: "10:32", label: "Crédito 2x", gross: 70, fee: 8, suggestion: { ref: "Venda #1012", amount: 70, estimatedFee: 6.07 }, status: "sugerido" },
  { id: "2", time: "11:05", label: "Débito", gross: 35, fee: 0.7, suggestion: { ref: "OS #1003", amount: 35, estimatedFee: 0.7 }, status: "conferido" },
  { id: "3", time: "14:48", label: "Crédito à vista", gross: 120, fee: 5.98, status: "sem-venda" },
];

function ReconcileDemo() {
  const [payments, setPayments] = useState(initialPayments);
  const set = (id: string, status: MpPayment["status"]) => setPayments((p) => p.map((x) => (x.id === id ? { ...x, status } : x)));
  const received = payments.filter((p) => p.status !== "ignorado").reduce((s, p) => s + p.gross - p.fee, 0);
  const launched = payments.filter((p) => p.suggestion && p.status !== "ignorado").reduce((s, p) => s + p.suggestion!.amount - p.suggestion!.estimatedFee, 0);
  const pending = payments.filter((p) => p.status === "sugerido" || p.status === "sem-venda").length;

  return (
    <section aria-labelledby="conferir-titulo">
      <h2 id="conferir-titulo" className="mb-1 text-lg font-bold">2. Conferência com o Mercado Pago</h2>
      <p className="mb-3 text-sm text-muted">
        Uma tela no Financeiro. O sistema busca o que entrou na conta e liga cada pagamento a uma venda ou OS, corrigindo a taxa.
      </p>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatTile label="Caiu no Mercado Pago (hoje)" value={formatPrice(received)} icon={CreditCard} />
        <StatTile label="Lançado no sistema" value={formatPrice(launched)} hint="líquido das vendas no cartão" icon={Link2} />
        <StatTile label="Para conferir" value={String(pending)} hint={pending ? "toque para resolver" : "tudo certo"} icon={AlertTriangle} />
      </div>

      <Card title="Pagamentos de hoje · Maquininha Mercado Pago">
        <ul className="divide-y divide-line">
          {payments.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-3 md:px-5">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">
                  {formatPrice(p.gross)} <span className="font-normal text-muted">· {p.label} · {p.time}</span>
                </p>
                <p className="text-sm text-muted">
                  Taxa real {formatPrice(p.fee)} · líquido {formatPrice(p.gross - p.fee)}
                </p>
                {p.status === "sugerido" && p.suggestion && (
                  <p className="mt-1 text-sm">
                    Parece ser a <strong>{p.suggestion.ref}</strong> ({formatPrice(p.suggestion.amount)}). A taxa estimada era {formatPrice(p.suggestion.estimatedFee)}:
                    vai ser corrigida para {formatPrice(p.fee)}.
                  </p>
                )}
                {p.status === "sem-venda" && <p className="mt-1 text-sm">Nenhuma venda no sistema com esse valor e horário.</p>}
                {p.status === "conferido" && p.suggestion && <p className="mt-1 text-sm">Ligado à {p.suggestion.ref}.</p>}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {p.status === "conferido" && <Badge tone="success">Conferido</Badge>}
                {p.status === "ignorado" && <Badge tone="neutral">Ignorado</Badge>}
                {p.status === "sugerido" && (
                  <>
                    <button type="button" onClick={() => set(p.id, "conferido")} className={`${btn.primary} min-h-10!`}>Confirmar</button>
                    <button type="button" className={`${btn.ghost} min-h-10!`}>Escolher outra</button>
                  </>
                )}
                {p.status === "sem-venda" && (
                  <>
                    <button type="button" onClick={() => set(p.id, "conferido")} className={`${btn.secondary} min-h-10!`}>Ligar a uma venda</button>
                    <button type="button" onClick={() => set(p.id, "ignorado")} className={`${btn.ghost} min-h-10!`}>Ignorar</button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
}
