"use client";

/**
 * Maquininhas do Mercado Pago em Configurações: em qual modo cada uma está e o botão
 * para ligar ao sistema (PDV: a cobrança sai do sistema) ou voltar ao modo normal
 * (digita a venda na maquininha). A troca só vale depois de reiniciar a maquininha.
 */
import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { setMachineMode } from "@/app/admin/maquininha/actions";
import type { Terminal } from "@/lib/point";
import { reloadTerminals, useTerminals } from "./point-charge";
import { alertDialog, confirmDialog } from "./dialogs";
import { Badge, btn, iconBtn } from "./ui";

export function TerminalList() {
  const { terminals, errors } = useTerminals();
  const [busy, setBusy] = useState("");
  /** Trocou o modo agora: falta reiniciar a maquininha. */
  const [restart, setRestart] = useState<Record<string, "PDV" | "STANDALONE">>({});

  const toggle = async (t: Terminal) => {
    const mode = t.mode === "PDV" ? "STANDALONE" : "PDV";
    const sure = await confirmDialog(
      mode === "PDV"
        ? {
            title: `Ligar a ${t.model} ao sistema?`,
            message: "Depois de reiniciar, ela só cobra o que o sistema mandar (não dá para digitar venda nela).",
            confirmLabel: "Ligar ao sistema",
          }
        : {
            title: `Voltar a ${t.model} ao modo normal?`,
            message: "Depois de reiniciar, vocês digitam a venda nela e conferem no sistema.",
            confirmLabel: "Voltar ao modo normal",
          },
    );
    if (!sure) return;
    setBusy(t.id);
    const r = await setMachineMode(t.account, t.id, mode).catch(() => ({ error: "Não deu para falar com o servidor." }));
    setBusy("");
    if (r.error) return void alertDialog(r.error);
    setRestart((p) => ({ ...p, [t.id]: mode }));
    void reloadTerminals();
  };

  if (!terminals) return <p className="px-4 py-3 text-sm text-muted md:px-5">Buscando as maquininhas…</p>;

  return (
    <div className="divide-y divide-line">
      {terminals.map((t) => {
        const pending = restart[t.id];
        const mode = pending ?? t.mode;
        return (
          <div key={t.id} className="space-y-2 px-4 py-3 md:px-5">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold">{t.model}</p>
                <p className="truncate text-xs text-muted">Conta {t.account} · {t.id.split("__")[1] ?? t.id}</p>
              </div>
              {mode === "PDV" ? <Badge tone="success">Ligada ao sistema</Badge> : <Badge tone="neutral">Modo normal</Badge>}
            </div>
            {pending && (
              <p className="rounded-xl bg-amber-500/10 px-3 py-2 text-sm">
                <strong>Reinicie a maquininha</strong> para valer. {pending === "PDV" ? "Depois ela mostra “Inicie uma venda no seu computador”." : "Depois dá para digitar venda nela de novo."}
              </p>
            )}
            <button type="button" onClick={() => toggle({ ...t, mode })} disabled={busy === t.id} className={`${btn.secondary} min-h-10! w-full px-3.5! text-sm`}>
              {busy === t.id ? "Trocando…" : mode === "PDV" ? "Voltar ao modo normal" : "Ligar ao sistema (cobrar pelo sistema)"}
            </button>
          </div>
        );
      })}
      {terminals.length === 0 && !errors.length && (
        <p className="px-4 py-3 text-sm text-muted md:px-5">Nenhuma maquininha encontrada nas contas configuradas.</p>
      )}
      {errors.map((e) => (
        <p key={e} role="alert" className="px-4 py-3 text-sm font-medium text-red-700 md:px-5 dark:text-red-300">{e}</p>
      ))}
      <div className="flex justify-end px-2 py-1">
        <button type="button" onClick={() => void reloadTerminals()} className={`${iconBtn} text-muted`} aria-label="Atualizar a lista de maquininhas" title="Atualizar">
          <RefreshCw className="size-4" aria-hidden />
        </button>
      </div>
    </div>
  );
}
