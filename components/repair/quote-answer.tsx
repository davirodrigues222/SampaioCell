"use client";

import { useRef, useState } from "react";
import { CircleCheck, CircleX, Clock } from "lucide-react";
import { WhatsAppIcon } from "@/components/icons";
import { formatPrice } from "@/lib/format";
import { optionName, type PublicQuote } from "@/lib/quotes";
import { fullAddress } from "@/lib/store-info";
import { supabaseBrowser } from "@/lib/supabase/client";
import { warrantyLabel } from "@/lib/warranty";
import { whatsappUrl } from "@/lib/whatsapp";

const button = "pressable inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full px-6 font-semibold disabled:opacity-60";

/** Orçamento do cliente: escolhe uma opção e autoriza, ou recusa. */
export function QuoteAnswer({ token, initial }: { token: string; initial: PublicQuote }) {
  const [q, setQ] = useState(initial);
  const [option, setOption] = useState<number | null>(initial.options.length === 1 ? 0 : null);
  const [refusing, setRefusing] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);
  const open = q.state === "aguardando";
  const shown = q.state === "autorizado" ? q.chosen : option;

  const answer = async (chosen: number | null) => {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError("");
    const sb = supabaseBrowser();
    const res = await sb.rpc("answer_public_quote", { p_token: token, p_revision: q.revision, p_option: chosen, p_reason: chosen === null ? reason : null });
    if (res.data) {
      setQ(res.data as PublicQuote);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } else {
      // pode ter mudado o preço ou expirado com a página aberta: mostra como está agora
      const now = await sb.rpc("public_quote", { p_token: token });
      const latest = now.data as PublicQuote | null;
      if (latest && latest.revision !== q.revision) {
        setQ(latest);
        setOption(latest.options.length === 1 ? 0 : null);
        setRefusing(false);
        setError("A loja atualizou este orçamento. Confira os valores e responda de novo.");
      } else if (!res.error || (!now.error && !latest)) setError("Este link não vale mais. Fale com a gente no WhatsApp.");
      else setError("Não deu para enviar. Confira sua internet e tente de novo.");
    }
    setPending(false);
    busy.current = false;
  };

  const authorize = () => {
    if (option === null) return setError("Escolha uma das opções.");
    void answer(option);
  };

  return (
    <section className="mx-auto flex max-w-lg flex-col gap-6 rounded-3xl border border-line bg-card p-5 md:p-8">
      <div role="status" className="empty:-mb-6">
        {!open && (
          <div className="text-center">
            {q.state === "autorizado" && <CircleCheck className="mx-auto size-14 text-emerald-600 dark:text-emerald-400" aria-hidden />}
            {q.state === "recusado" && <CircleX className="mx-auto size-14 text-muted" aria-hidden />}
            {q.state === "vencido" && <Clock className="mx-auto size-14 text-accent" aria-hidden />}
            <h2 className="mt-3 font-display text-2xl font-black">
              {{ autorizado: "Orçamento autorizado!", recusado: "Orçamento recusado", vencido: "Este orçamento venceu" }[q.state as "autorizado"]}
            </h2>
            <p className="mt-1 text-muted">
              {q.state === "autorizado" && `Agora é só trazer o aparelho: ${fullAddress}.`}
              {q.state === "recusado" && "Tudo bem! Se mudar de ideia, fale com a gente."}
              {q.state === "vencido" && "Peça um novo pelo WhatsApp: o valor pode ter mudado."}
            </p>
          </div>
        )}
      </div>

      <div>
        {open && <p className="text-muted">Olá, {q.firstName}!</p>}
        <p className="font-display text-xl font-extrabold">{q.service}</p>
        <p className="text-muted">{q.device}</p>
      </div>

      <fieldset disabled={!open || pending} className="space-y-3">
        <legend className={q.options.length > 1 ? "mb-3 font-semibold" : "sr-only"}>{q.options.length === 1 ? "Valor" : open ? "Escolha uma opção" : "Opções"}</legend>
        {q.options.map((o, i) => (
          <label
            key={i}
            className={`flex items-start gap-3 rounded-2xl border p-4 ${open ? "cursor-pointer" : ""} ${shown === i ? "border-brand-orange bg-brand-orange/10" : "border-line"} ${!open && shown !== null && shown !== i ? "opacity-60" : ""}`}
          >
            {q.options.length > 1 && (
              <input
                type="radio"
                name="opcao"
                checked={shown === i}
                onChange={() => { setOption(i); setError(""); }}
                className="mt-1 size-5 shrink-0 accent-brand-orange"
              />
            )}
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="font-semibold wrap-anywhere">{optionName(q.options, i)}</span>
                <span className="text-lg font-bold tabular-nums">{formatPrice(o.price)}</span>
              </span>
              {o.description && <span className="mt-0.5 block text-sm text-muted wrap-anywhere">{o.description}</span>}
            </span>
          </label>
        ))}
      </fieldset>

      <dl className="space-y-2 rounded-2xl border border-line p-4 text-sm">
        {[
          ["Garantia", warrantyLabel(q.warrantyDays)],
          ["Brinde", q.gift],
          ["Pagamento", q.payment],
          ["Observação", q.note],
          ["Válido até", q.validUntil?.split("-").reverse().join("/")],
        ].map(
          ([label, value]) =>
            value && (
              <div key={label} className="flex justify-between gap-4">
                <dt className="shrink-0 text-muted">{label}</dt>
                <dd className="text-right font-medium whitespace-pre-line wrap-anywhere">{value}</dd>
              </div>
            ),
        )}
      </dl>

      {error && <p role="alert" className="rounded-xl bg-red-500/10 p-3 text-sm font-medium text-red-700 dark:text-red-300">{error}</p>}

      {open &&
        (refusing ? (
          <form onSubmit={(e) => { e.preventDefault(); void answer(null); }} className="space-y-3">
            <label className="block">
              <span className="text-sm font-semibold">Por que não deu certo? (opcional)</span>
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={500}
                autoFocus
                className="mt-2 min-h-24 w-full rounded-xl border border-line bg-surface px-4 py-3 text-text focus:border-brand-blue focus:outline-none"
              />
            </label>
            <button type="submit" disabled={pending} className={`${button} bg-text text-surface`}>{pending ? "Enviando…" : "Confirmar recusa"}</button>
            <button type="button" onClick={() => setRefusing(false)} disabled={pending} className={button}>Voltar</button>
          </form>
        ) : (
          <div className="space-y-3">
            <p className="text-center text-sm text-muted">Ao autorizar, você concorda com o serviço, a peça e o valor da opção escolhida.</p>
            <button type="button" onClick={authorize} disabled={pending} className={`${button} bg-brand-orange text-black hover:bg-brand-orange-strong`}>
              {pending ? "Enviando…" : option === null ? "Autorizar" : `Autorizar por ${formatPrice(q.options[option].price)}`}
            </button>
            <button type="button" onClick={() => { setRefusing(true); setError(""); }} disabled={pending} className={`${button} border border-line`}>Recusar</button>
          </div>
        ))}

      <a
        href={whatsappUrl(`Olá! Sobre o orçamento de ${q.service} do ${q.device}:`)}
        target="_blank"
        rel="noopener noreferrer"
        className="flex min-h-11 items-center justify-center gap-2 text-sm font-semibold text-accent underline"
      >
        <WhatsAppIcon className="size-4" /> Falar com a loja
      </a>
    </section>
  );
}
