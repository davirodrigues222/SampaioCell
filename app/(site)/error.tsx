"use client";

import { ErrorScreen } from "@/components/error-screen";

/** Erro em uma página do site: aparece com o cabeçalho e o rodapé da loja. */
export default function SiteError({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorScreen error={error} retry={retry} home={{ href: "/", label: "Página inicial" }} />;
}
