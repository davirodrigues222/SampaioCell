import { warrantyLabel } from "@/lib/warranty";
import type { Approval, CheckValue, OrderChannel, OrderStatus, PartType, PaymentKind, PaymentMethod, ServiceStatus, StockReason } from "./types";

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
  "aguardando-peca": { label: "Aguardando peça", tone: "warning", publicText: "Estamos esperando a peça chegar para fazer o conserto." },
  "em-reparo": { label: "Em reparo", tone: "info", publicText: "Seu aparelho está sendo consertado." },
  pronto: { label: "Pronto p/ retirar", tone: "success", publicText: "Pronto! Pode vir buscar na loja." },
  entregue: { label: "Entregue", tone: "neutral", publicText: "Aparelho entregue." },
  "sem-conserto": {
    label: "Sem conserto",
    tone: "danger",
    publicText: "Infelizmente não foi possível consertar. Pode vir buscar.",
  },
  cancelado: { label: "Cancelado", tone: "danger", publicText: "Esta ordem de serviço foi cancelada. Fale com a gente se tiver dúvida." },
};

/** Texto que o cliente vê, com o prazo de garantia da OS quando já foi entregue. */
export function publicStatusText(status: ServiceStatus, warrantyDays?: number | null) {
  const text = serviceStatus[status].publicText;
  return status === "entregue" ? `${text} Garantia de ${warrantyLabel(warrantyDays)}.` : text;
}

/** Ordem do fluxo da OS (usada no seletor de status e na linha do tempo). */
export const serviceFlow: ServiceStatus[] = [
  "recebido",
  "em-analise",
  "aguardando-aprovacao",
  "aguardando-peca",
  "em-reparo",
  "pronto",
  "entregue",
];

/** Etapas da barra de progresso: cada uma junta um ou mais status. */
export const serviceSteps: { label: string; statuses: ServiceStatus[] }[] = [
  { label: "Recebido", statuses: ["recebido"] },
  { label: "Orçamento", statuses: ["em-analise", "aguardando-aprovacao"] },
  { label: "Reparo", statuses: ["aguardando-peca", "em-reparo"] },
  { label: "Pronto", statuses: ["pronto"] },
  { label: "Entregue", statuses: ["entregue"] },
];

/** Texto do botão que leva a OS para cada status. */
export const serviceNextLabel: Partial<Record<ServiceStatus, string>> = {
  "em-analise": "Iniciar análise",
  "aguardando-aprovacao": "Aguardar aprovação",
  "aguardando-peca": "Aguardar peça",
  "em-reparo": "Iniciar reparo",
  pronto: "Marcar como pronto",
  entregue: "Entregar ao cliente",
};

export const openServiceStatuses: ServiceStatus[] = ["recebido", "em-analise", "aguardando-aprovacao", "aguardando-peca", "em-reparo", "pronto"];

/** Status que encerram a OS (a senha do aparelho é apagada). */
export const closedServiceStatuses: ServiceStatus[] = ["entregue", "sem-conserto", "cancelado"];

export const partType: Record<PartType, string> = {
  "sem-troca": "Sem troca de peça",
  original: "Original nova",
  compativel: "Compatível nova",
  usada: "Usada ou recondicionada",
};

export const approvalLabel: Record<Approval, string> = {
  aguardando: "Aguardando aprovação",
  presencial: "Presencial (assinatura)",
  whatsapp: "WhatsApp",
  telefone: "Telefone",
  email: "E-mail",
};

/** Checklist de entrada do aparelho. */
export const checklistItems: { id: string; label: string }[] = [
  { id: "ligando", label: "Ligando" },
  { id: "touch", label: "Touch screen" },
  { id: "display", label: "Display" },
  { id: "camera-traseira", label: "Câmera traseira" },
  { id: "camera-frontal", label: "Câmera frontal" },
  { id: "microfone", label: "Microfone" },
  { id: "alto-falante", label: "Alto-falante" },
  { id: "conector", label: "Conector de carga" },
  { id: "bateria", label: "Bateria" },
  { id: "wifi", label: "Wi-Fi" },
  { id: "bluetooth", label: "Bluetooth" },
  { id: "botoes", label: "Botões laterais" },
  { id: "biometria", label: "Face ID / Biometria" },
  { id: "carcaca", label: "Carcaça / Aros" },
];

export const checkValue: Record<CheckValue, { label: string; tone: Tone }> = {
  ok: { label: "OK", tone: "success" },
  defeito: { label: "Defeito", tone: "danger" },
  obs: { label: "Com observação", tone: "warning" },
  "nao-testado": { label: "Não testado", tone: "neutral" },
};

export const stockReason: Record<StockReason, string> = {
  compra: "Compra / reposição",
  venda: "Venda no balcão",
  pedido: "Pedido do site",
  ajuste: "Ajuste / contagem",
  devolucao: "Devolução",
};

/** Categorias dos lançamentos feitos à mão, por caixa (as mais usadas primeiro). */
export const financeCategories = {
  loja: {
    entrada: ["Outras entradas"],
    saida: ["Mercadoria / fornecedor", "Taxas de cartão", "Aluguel", "Energia", "Internet / telefone", "Frete", "Outras despesas"],
  },
  assistencia: {
    entrada: ["Assistência técnica", "Outras entradas"],
    saida: ["Peças de reparo", "Frete de peças", "Ferramentas / equipamentos", "Taxas de cartão", "Aluguel", "Energia", "Internet / telefone", "Frete", "Outras despesas"],
  },
} as const;

/** Como cada caixa aparece nas telas. */
export const financeAreas = {
  loja: {
    title: "Financeiro da loja",
    description: "Entradas e saídas das vendas de produtos e acessórios. Vendas entram sozinhas.",
    empty: "Nenhum lançamento da loja neste mês",
  },
  assistencia: {
    title: "Caixa da assistência",
    description: "Entradas e saídas da assistência técnica. OS entregues entram sozinhas.",
    empty: "Nenhum lançamento da assistência neste mês",
  },
} as const;
