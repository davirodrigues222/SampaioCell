import { Suspense } from "react";
import { BottomNav } from "./bottom-nav";
import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";
import { WhatsAppFloat } from "./whatsapp-float";

/** Moldura do site público: cabeçalho, conteúdo, rodapé, WhatsApp e barra inferior. */
export function SiteChrome({ children }: { children: React.ReactNode }) {
  return (
    <div data-site className="flex min-h-full flex-1 flex-col">
      <a
        href="#conteudo"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-full focus:bg-brand-orange focus:px-4 focus:py-2 focus:text-black"
      >
        Pular para o conteúdo
      </a>
      <SiteHeader />
      <main id="conteudo" className="flex-1">
        {children}
      </main>
      <SiteFooter />
      {/* leem o endereço da página, que no link do orçamento só se conhece na visita */}
      <Suspense>
        <WhatsAppFloat />
        <BottomNav />
      </Suspense>
    </div>
  );
}
