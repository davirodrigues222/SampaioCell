import { SiteChrome } from "@/components/site-chrome";
import SiteNotFound from "./(site)/not-found";

/** Endereços que não existem em lugar nenhum: mostra o 404 com o cabeçalho e o rodapé do site. */
export default function NotFound() {
  return (
    <SiteChrome>
      <SiteNotFound />
    </SiteChrome>
  );
}
