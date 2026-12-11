/**
 * Tipos do painel administrativo.
 * Formato que as telas usam. Os dados vêm do Supabase (lib/admin/store.ts converte as linhas do banco).
 */
import type { Product } from "@/lib/catalog";

export type AdminRole = "dono" | "tecnico";

export type AdminUser = {
  id: string;
  name: string;
  email: string;
  role: AdminRole;
};

export type AdminProduct = Product & {
  /** Preço de custo (para calcular margem). Opcional. */
  cost?: number;
  /** Produto aparece no site? */
  active: boolean;
  /** Alerta de estoque baixo a partir desta quantidade. */
  minStock: number;
};

export type StockReason = "compra" | "venda" | "pedido" | "ajuste" | "devolucao";

export type StockMove = {
  id: string;
  productId: string;
  /** Positivo = entrou no estoque; negativo = saiu. */
  delta: number;
  reason: StockReason;
  note?: string;
  at: string; // ISO
  by: string; // nome de quem fez
};

export type OrderStatus = "novo" | "confirmado" | "separado" | "enviado" | "entregue" | "cancelado" | "devolvido";
export type OrderChannel = "whatsapp" | "online" | "balcao";
export type PaymentMethod = "a-combinar" | "pix" | "dinheiro" | "cartao" | "mercado-pago" | "outro";

/** Tipo de uma forma de pagamento cadastrada (define o ícone e o "payment" da venda). */
export type PaymentKind = "dinheiro" | "pix" | "cartao" | "outro";

/** Uma opção dentro da forma de pagamento (ex.: Débito, Crédito 3x) com a taxa cobrada. */
export type FeeOption = {
  id: string;
  label: string;
  /** Taxa em % sobre o valor da venda. */
  percent: number;
  /** Valor fixo cobrado por venda (R$). */
  fixed: number;
};

/** Forma de pagamento cadastrada em Configurações (Dinheiro, Pix, Maquininha X...). */
export type PaymentSetting = {
  id: string;
  name: string;
  kind: PaymentKind;
  options: FeeOption[];
};

export type OrderItem = {
  /** Id da linha do pedido (só em pedidos). */
  id?: string;
  productId: string;
  name: string;
  price: number;
  quantity: number;
};

export type Order = {
  id: string;
  number: number;
  createdAt: string;
  channel: OrderChannel;
  status: OrderStatus;
  customer: { name: string; phone: string; city: string };
  items: OrderItem[];
  shipping: number;
  /** Desconto dado na venda (balcão). */
  discount: number;
  /** Acréscimo cobrado do cliente para cobrir a taxa (taxa repassada). */
  surcharge: number;
  /** Taxa da maquininha descontada pela operadora. */
  fee: number;
  payment: PaymentMethod;
  /** Forma cadastrada usada na venda, ex.: "Maquininha Stone · Crédito 3x". */
  paymentLabel?: string;
  paid: boolean;
  /** Pago pelo site: nº do pagamento no Mercado Pago. */
  mpPaymentId?: string;
  /** Estoque já foi baixado (acontece ao confirmar). */
  stockTaken: boolean;
  trackingCode?: string;
  notes?: string;
  history: { status: OrderStatus; at: string; by: string; note?: string }[];
  /** Preenchido quando o pedido foi devolvido. */
  returnInfo?: OrderReturn;
};

export type OrderReturn = {
  items: { name: string; price: number; quantity: number; restock: boolean }[];
  refund: number;
  reason: string;
  partial: boolean;
  at: string;
  by: string;
};

export type ServiceStatus =
  | "recebido"
  | "em-analise"
  | "aguardando-aprovacao"
  | "em-reparo"
  | "pronto"
  | "entregue"
  | "sem-conserto";

export type ServiceOrder = {
  id: string;
  number: number;
  createdAt: string;
  customer: { name: string; phone: string };
  device: { type: "celular" | "tablet"; brand: string; model: string };
  problem: string;
  /** O que o cliente deixou junto (capinha, chip, carregador…). */
  accessories?: string;
  /** Valor do serviço combinado com o cliente. */
  price?: number;
  /** Custo das peças. */
  partsCost?: number;
  status: ServiceStatus;
  /** Observação que o cliente vê na consulta pública. */
  publicNote?: string;
  /** Anotações internas (não aparecem para o cliente). */
  internalNote?: string;
  deliveredAt?: string;
  history: { status: ServiceStatus; at: string; by: string; note?: string }[];
};

export type FinanceType = "entrada" | "saida";

export type FinanceEntry = {
  id: string;
  type: FinanceType;
  category: string;
  description: string;
  amount: number;
  date: string; // ISO
  /** Lançamento automático gerado por um pedido ou OS. */
  ref?: { kind: "pedido" | "os" | "devolucao" | "taxa"; id: string; number: number };
  /** Venda no balcão: produtos vendidos (saíram do estoque). */
  items?: OrderItem[];
};

export type AdminData = {
  products: AdminProduct[];
  stockMoves: StockMove[];
  orders: Order[];
  serviceOrders: ServiceOrder[];
  finance: FinanceEntry[];
  paymentMethods: PaymentSetting[];
};
