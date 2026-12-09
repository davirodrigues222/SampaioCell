import type { OrderChannel, OrderStatus, PaymentKind, PaymentMethod, ServiceStatus, StockReason } from "./types";

/** Tom visual do selo de status. */
export type Tone = "neutral" | "info" | "warning" | "success" | "danger" | "brand";

export const orderStatus: Record<OrderStatus, { label: string; tone: Tone }> = {
  novo: { label: "Novo", tone: "brand" },
  confirmado: { label: "Confirmado", tone: "info" },
  separado: { label: "Separado", tone: "info" },
  enviado: { label: "Enviado", tone: "warning" },
  entregue: { label: "Entregue", tone: "success" },
  cancelado: { label: "Cancelado", tone: "danger" },
  devolvido: { label: "Devolvido", tone: "neutral" },
};

/** Próximo passo natural de cada status (botão principal na tela do pedido). */
export const orderNext: Partial<Record<OrderStatus, OrderStatus>> = {
  novo: "confirmado",
  confirmado: "separado",
  separado: "entregue",
  enviado: "entregue",
};

export const orderChannel: Record<OrderChannel, string> = {
  whatsapp: "WhatsApp (Fortaleza)",
  online: "Online (envio)",
  balcao: "Balcão (na loja)",
};

export const paymentMethod: Record<PaymentMethod, string> = {
  "a-combinar": "A combinar",
  pix: "Pix",
  dinheiro: "Dinheiro",
  cartao: "Cartão",
  "mercado-pago": "Mercado Pago",
  outro: "Outro",
};

export const paymentKind: Record<PaymentKind, string> = {
  dinheiro: "Dinheiro",
  pix: "Pix",
  cartao: "Cartão / maquininha",
  outro: "Outro",
};

export const serviceStatus: Record<ServiceStatus, { label: string; tone: Tone; publicText: string }> = {
  recebido: { label: "Recebido", tone: "neutral", publicText: "Recebemos seu aparelho e ele está na fila." },
  "em-analise": { label: "Em análise", tone: "info", publicText: "O técnico está avaliando o aparelho." },
  "aguardando-aprovacao": {
    label: "Aguardando aprovação",
    tone: "warning",
    publicText: "O orçamento está pronto. Fale com a gente para aprovar.",
  },
  "em-reparo": { label: "Em reparo", tone: "info", publicText: "Seu aparelho está sendo consertado." },
  pronto: { label: "Pronto p/ retirar", tone: "success", publicText: "Pronto! Pode vir buscar na loja." },
  entregue: { label: "Entregue", tone: "neutral", publicText: "Aparelho entregue. Garantia de 3 meses." },
  "sem-conserto": {
    label: "Sem conserto",
    tone: "danger",
    publicText: "Infelizmente não foi possível consertar. Pode vir buscar.",
  },
};

/** Ordem do fluxo da OS (usada no seletor de status e na linha do tempo). */
export const serviceFlow: ServiceStatus[] = [
  "recebido",
  "em-analise",
  "aguardando-aprovacao",
  "em-reparo",
  "pronto",
  "entregue",
];

export const openServiceStatuses: ServiceStatus[] = ["recebido", "em-analise", "aguardando-aprovacao", "em-reparo", "pronto"];

export const stockReason: Record<StockReason, string> = {
  compra: "Compra / reposição",
  venda: "Venda no balcão",
  pedido: "Pedido do site",
  ajuste: "Ajuste / contagem",
  devolucao: "Devolução",
};

export const financeCategories = {
  entrada: ["Assistência técnica", "Outras entradas"],
  saida: ["Taxas de cartão", "Mercadoria / fornecedor", "Peças de reparo", "Aluguel", "Energia", "Internet / telefone", "Frete", "Outras despesas"],
} as const;
