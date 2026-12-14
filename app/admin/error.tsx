"use client";

import { ErrorScreen } from "@/components/error-screen";

/** Erro em uma tela do painel: o menu continua, só a tela troca. */
export default function AdminError({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorScreen error={error} retry={retry} home={{ href: "/admin", label: "Ir para o início do painel" }} compact />;
}
