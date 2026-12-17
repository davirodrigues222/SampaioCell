import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { PageHeader } from "@/components/page-header";
import { QuoteAnswer } from "@/components/repair/quote-answer";
import type { PublicQuote } from "@/lib/quotes";
import { supabasePublic } from "@/lib/supabase/server";
import { whatsappUrl } from "@/lib/whatsapp";

export const metadata: Metadata = {
  title: "Seu orçamento",
  robots: { index: false, follow: false },
  referrer: "no-referrer", // o endereço desta página é só do cliente
};

async function QuoteContent({ params }: { params: PageProps<"/orcamento/[codigo]">["params"] }) {
  await connection();
  const { codigo } = await params;
  const { data, error } = /^[0-9a-f]{32}$/.test(codigo) ? await supabasePublic().rpc("public_quote", { p_token: codigo }) : { data: null, error: null };
  if (data) return <QuoteAnswer token={codigo} initial={data as PublicQuote} />;
  return (
    <section className="mx-auto max-w-lg rounded-3xl border border-line bg-card p-5 text-center md:p-8">
      <h2 className="font-display text-2xl font-black">{error ? "Não deu para abrir agora" : "Este orçamento não está disponível"}</h2>
      <p className="mt-2 text-muted">{error ? "Tente de novo em alguns minutos." : "O link pode ter expirado ou estar incompleto. Peça um novo para a loja."}</p>
      <a href={whatsappUrl("Olá! Meu link de orçamento não abriu.")} target="_blank" rel="noopener noreferrer" className="mt-4 inline-flex min-h-11 items-center font-semibold text-accent underline">
        Falar com a loja no WhatsApp
      </a>
    </section>
  );
}

export default function QuotePage(props: PageProps<"/orcamento/[codigo]">) {
  return (
    <>
      <PageHeader title="Seu orçamento" />
      <div className="container-page py-6 md:py-10">
        <Suspense fallback={<p className="py-16 text-center text-muted">Abrindo o orçamento…</p>}>
          <QuoteContent params={props.params} />
        </Suspense>
      </div>
    </>
  );
}
