"use client";

import { useEffect, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { Printer } from "lucide-react";
import { formatPrice } from "@/lib/format";
import { fullAddress, store } from "@/lib/store-info";
import { warrantyLabel } from "@/lib/warranty";
import { formatDate, formatDateTime, formatDay } from "@/lib/admin/format";
import { approvalLabel, checkValue, checklistItems, closedServiceStatuses, partType } from "@/lib/admin/labels";
import type { ServiceOrder } from "@/lib/admin/types";
import { btn } from "./ui";

const terms = [
  "Cobre o serviço executado e as peças substituídas, contada da entrega do aparelho (CDC, art. 26).",
  "Não cobre defeitos causados após a entrega por quedas, trincos, pressão, líquidos, violação dos selos ou reparo de terceiros.",
  "Recomendamos fazer backup antes do reparo. Se for preciso apagar dados, o cliente será avisado antes.",
  "Peças usadas, recondicionadas ou não originais só são usadas com autorização do cliente (CDC, arts. 21 e 70).",
];

/** Abre a impressão do navegador só com o comprovante (dá para salvar em PDF). */
export function PrintReceipt({ so, className = btn.secondary, children }: { so: ServiceOrder; className?: string; children?: React.ReactNode }) {
  const [mounted, setMounted] = useState(false);
  // saiu da tela: tira o comprovante da página, para não sair na impressão de outra OS
  useEffect(() => () => setMounted(false), []);

  return (
    <>
      <button
        type="button"
        onClick={async () => {
          flushSync(() => setMounted(true));
          // espera a logo carregar, senão a primeira impressão sai sem ela
          const logo = document.querySelector<HTMLImageElement>("[data-print-sheet] img");
          if (logo && !logo.complete) await logo.decode().catch(() => undefined);
          window.print();
        }}
        className={className}
      >
        {children ?? (
          <>
            <Printer className="size-4" aria-hidden /> Imprimir comprovante / PDF
          </>
        )}
      </button>
      {mounted && createPortal(<Receipt so={so} />, document.body)}
    </>
  );
}

function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <p>
      <strong>{label}:</strong> {children}
    </p>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-3 break-inside-avoid">
      <h2 className="mb-1 border-b border-black/30 font-bold uppercase">{title}</h2>
      {children}
    </section>
  );
}

/** Comprovante em A4. Sem custos, laudo, anotações internas nem a senha do aparelho. */
function Receipt({ so }: { so: ServiceOrder }) {
  const { legal } = store;
  const surcharge = so.payments.reduce((s, p) => s + p.surcharge, 0);
  return (
    <div data-print-sheet className="bg-white font-sans text-[11px] leading-snug text-black">
      <header className="flex items-center justify-between gap-6 border-b-2 border-black pb-2">
        {/* <img> comum: o next/image carrega depois e a logo sairia em branco na impressão */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/images/sc-logo.png" alt={store.name} width={1038} height={659} className="h-20 w-auto shrink-0" />
        <div className="mr-auto">
          <p className="text-xl font-black">{store.name}</p>
          <p>{store.tagline}</p>
          <p>{fullAddress}, CEP {store.address.zip}</p>
          <p>WhatsApp {store.phoneDisplay}{legal.cnpj && ` · CNPJ ${legal.cnpj}`}</p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-base font-black">Ordem de serviço nº {so.number}</p>
          <p>Abertura: {so.openedOn ? formatDay(so.openedOn) : formatDate(so.createdAt)}</p>
          {so.dueDate && <p>Previsão de entrega: {formatDay(so.dueDate)}</p>}
        </div>
      </header>

      <div className="grid grid-cols-2 gap-x-6">
        <Block title="Cliente">
          <Line label="Nome">{so.customer.name}</Line>
          <Line label="Telefone">{so.customer.phone}</Line>
          {so.customer.doc && <Line label="CPF / CNPJ">{so.customer.doc}</Line>}
        </Block>
        <Block title="Aparelho">
          <Line label={so.device.type === "tablet" ? "Tablet" : "Celular"}>{so.device.brand} {so.device.model}</Line>
          {so.device.imei && <Line label="IMEI / nº de série">{so.device.imei}</Line>}
          {!closedServiceStatuses.includes(so.status) && <Line label="Senha">{so.device.password ? "Informada (não impressa)" : "Não informada"}</Line>}
          <Line label="Acessórios deixados">{so.accessories || "Nenhum"}</Line>
        </Block>
      </div>

      <Block title="Defeito relatado">
        <p className="whitespace-pre-line">{so.problem}</p>
      </Block>

      {Object.keys(so.checklist).length > 0 && (
        <Block title="Checklist de entrada">
          <ul className="grid grid-cols-3 gap-x-6">
            {checklistItems.map((c) => (
              <li key={c.id}>{c.label}: <strong>{checkValue[so.checklist[c.id] ?? "nao-testado"].label}</strong></li>
            ))}
          </ul>
          {so.checklistNote && <Line label="Observações">{so.checklistNote}</Line>}
        </Block>
      )}

      <Block title="Serviço e valores">
        {so.serviceName && <Line label="Serviço">{so.serviceName}</Line>}
        {so.price !== undefined ? (
          <>
            {so.discount > 0 && so.subtotal !== undefined && (
              <>
                <Line label="Valor do serviço">{formatPrice(so.subtotal)}</Line>
                <Line label="Desconto">{formatPrice(so.discount)}</Line>
              </>
            )}
            <p className="text-sm"><strong>Total: {formatPrice(so.price)}</strong></p>
            {surcharge > 0 && (
              <>
                <Line label="Acréscimo do cartão">{formatPrice(surcharge)}</Line>
                <p className="text-sm"><strong>Total pago: {formatPrice(so.price + surcharge)}</strong></p>
              </>
            )}
          </>
        ) : (
          <p>Valor a combinar.</p>
        )}
        {so.payments.length > 0 && <Line label="Pagamento">{so.payments.map((p) => `${p.label} (${formatPrice(p.charged)})`).join(" + ")}</Line>}
        {so.partType && (
          <Line label="Peça">
            {partType[so.partType]}
            {so.partAuthorized && ", uso autorizado pelo cliente"}
          </Line>
        )}
        {so.approval && (
          <Line label="Orçamento">
            {so.approval === "aguardando"
              ? "aguardando aprovação (válido por 10 dias)"
              : `aprovado por ${approvalLabel[so.approval]}${so.approvedAt ? ` em ${formatDateTime(so.approvedAt)}` : ""}`}
          </Line>
        )}
      </Block>

      <Block title={`Garantia de ${warrantyLabel(so.warrantyDays)}${so.warrantyType === "legal" ? " (garantia legal)" : ""}`}>
        <ol className="list-decimal pl-4">
          {terms.map((t) => <li key={t}>{t}</li>)}
        </ol>
      </Block>

      <p className="mt-3">Acompanhe pelo site, em Assistência, com o número da OS e os 4 últimos dígitos do seu telefone.</p>

      <div className="mt-12 grid break-inside-avoid grid-cols-2 gap-10 text-center">
        <p className="border-t border-black pt-1">Assinatura do cliente<br />{so.customer.name}</p>
        <p className="border-t border-black pt-1">{store.name}<br />Data: ____/____/________</p>
      </div>
    </div>
  );
}
