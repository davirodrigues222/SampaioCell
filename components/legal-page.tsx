import Link from "next/link";
import { fullAddress, store } from "@/lib/store-info";
import { whatsappUrl } from "@/lib/whatsapp";

/** Corpo de texto das páginas legais: largura de leitura confortável, títulos numerados. */
export function LegalBody({ intro, children }: { intro: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="container-page pt-8 md:pt-12">
      <div className="mx-auto max-w-3xl">
        <p className="text-sm text-muted">Última atualização: {store.legalUpdatedAt}</p>
        <div className="mt-4 text-lg leading-relaxed text-muted">{intro}</div>
        <div className="mt-8 space-y-10 leading-relaxed text-muted md:mt-10">{children}</div>
        <nav aria-label="Outros documentos" className="mt-12 flex flex-wrap gap-x-6 gap-y-2 border-t border-line pt-6 text-sm font-semibold">
          <Link href="/termos" className="flex min-h-11 items-center hover:text-accent">Termos de uso</Link>
          <Link href="/privacidade" className="flex min-h-11 items-center hover:text-accent">Política de privacidade</Link>
        </nav>
      </div>
    </div>
  );
}

export function LegalSection({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-titulo`} className="scroll-mt-24 space-y-3 [&_strong]:text-text [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:pl-5">
      <h2 id={`${id}-titulo`} className="font-display text-xl font-bold text-text md:text-2xl">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** Quem somos e como falar com a loja (reaproveitado nos dois documentos). */
export function StoreIdentity() {
  const { razaoSocial, cnpj } = store.legal;
  return (
    <ul>
      <li>
        <strong>{store.name}</strong>
        {razaoSocial ? ` (${razaoSocial})` : ""}
        {cnpj ? `, CNPJ ${cnpj}` : ""}
      </li>
      <li>Endereço: {fullAddress}, CEP {store.address.zip}</li>
      <li>
        WhatsApp:{" "}
        <a href={whatsappUrl()} target="_blank" rel="noopener noreferrer" className="font-semibold text-accent underline">
          {store.phoneDisplay}
        </a>
      </li>
      {store.email && <li>E-mail: {store.email}</li>}
    </ul>
  );
}
