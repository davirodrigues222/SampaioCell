"use client";

import { ErrorScreen } from "@/components/error-screen";
import { themeInitScript } from "@/lib/theme";
import "./globals.css";

/** Último recurso: erro no layout principal. Precisa montar o próprio <html>. */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="pt-BR" data-theme="light" suppressHydrationWarning className="h-full antialiased">
      <head>
        <title>Algo deu errado | Sampaio Cell</title>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="flex min-h-full flex-col bg-surface font-sans text-text">
        <ErrorScreen error={error} retry={retry} home={{ href: "/", label: "Página inicial" }} />
      </body>
    </html>
  );
}
