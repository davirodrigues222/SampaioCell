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
  /** Maquininha do Mercado Pago: conta onde ela está (para a conferência), ex.: "DAVI". */
  mpAccount?: string;
};

/** Venda (balcão ou forma de pagamento da OS) conferida com um pagamento real da maquininha. */
export type CardMatch = {
  mpPaymentId: string;
  account: string;
  refKind: "pedido" | "os";
  refId: string;
  /** OS com duas formas: qual delas (0 ou 1). */
  line: number;
  paidAt: string;
  /** O que o cliente pagou na maquininha. */
  mpAmount: number;
  /** O que caiu na conta. */
  net: number;
  /** Taxa real para a loja. */
  fee: number;
  /** Parte da taxa que o Mercado Pago devolveu no estorno (já tirada do caixa). */
  feeRefunded: number;
  /** OS: lançamento da saída do estorno no caixa (o estorno já foi registrado). */
  reversalEntry?: string;
  label?: string;
  at: string;
  by: string;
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
  /** Id da forma cadastrada (venda no balcão). */
  paymentMethodId?: string;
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
  | "aguardando-peca"
  | "em-reparo"
  | "pronto"
  | "entregue"
  | "sem-conserto"
  | "cancelado";

export type WarrantyType = "loja" | "legal";
export type PartType = "sem-troca" | "original" | "compativel" | "usada";
/** "aguardando" ou a forma como o cliente aprovou o orçamento. */
export type Approval = "aguardando" | "presencial" | "whatsapp" | "telefone" | "email";
export type CheckValue = "ok" | "defeito" | "obs" | "nao-testado";

/** Pagamento da OS (cópia guardada nela; a taxa é calculada no banco). */
export type ServicePayment = {
  methodId: string;
  optionId: string;
  label: string;
  /** Parte do total da OS paga nesta forma. */
  amount: number;
  /** Acréscimo da taxa repassada ao cliente (0 sem repasse). */
  surcharge: number;
  /** O que o cliente pagou nesta forma (amount + surcharge). */
  charged: number;
  fee: number;
  net: number;
  /** A taxa foi repassada ao cliente. */
  passFee?: boolean;
  /** A taxa foi digitada na mão (diferente da cadastrada). */
  feeAdjusted?: boolean;
};

/** Serviço do catálogo da assistência. */
export type RepairService = {
  id: string;
  name: string;
  price: number;
  warrantyDays: number;
  active: boolean;
  /** Tempo estimado, em minutos. */
  estimatedMinutes?: number;
  description?: string;
};

/** Fornecedor de peças da assistência. */
export type ServiceSupplier = { id: string; name: string; phone?: string; email?: string; doc?: string; category?: string; notes?: string };

export type StaffMember = { id: string; name: string; role: AdminRole };

export type ServiceOrder = {
  id: string;
  number: number;
  createdAt: string;
  /** Data de abertura escolhida ("2026-12-11"); vazia em OS antiga. */
  openedOn?: string;
  /** Previsão de entrega ("2026-12-11"). */
  dueDate?: string;
  /** Nome e telefone do dia da OS; `id` é a ficha do cliente. */
  customer: { id?: string; name: string; phone: string; doc?: string };
  device: { type: "celular" | "tablet"; brand: string; model: string; imei?: string; password?: string };
  problem: string;
  /** Laudo do técnico (interno). */
  diagnosis?: string;
  technicianId?: string;
  /** O que o cliente deixou junto (capinha, chip, carregador…). */
  accessories?: string;
  /** Garantia; vazia em OS antiga (3 meses). */
  warrantyType?: WarrantyType;
  warrantyDays?: number;
  serviceId?: string;
  serviceName?: string;
  /** Valor antes do desconto; vazio em OS antiga. */
  subtotal?: number;
  discount: number;
  /** Total que o cliente paga, já com desconto. */
  price?: number;
  payments: ServicePayment[];
  /** Custo das peças compradas para a OS (fora do estoque). */
  partsCost?: number;
  partsShipping?: number;
  /** Custo das peças do estoque. */
  stockCost: number;
  /** Encerrada sem conserto: dia em que o custo que sobrou virou perda. */
  partsLostOn?: string;
  supplier?: string;
  partType?: PartType;
  partAuthorized: boolean;
  approval?: Approval;
  approvedAt?: string;
  checklist: Record<string, CheckValue>;
  checklistNote?: string;
  status: ServiceStatus;
  /** Observação que o cliente vê na consulta pública. */
  publicNote?: string;
  /** Anotações internas (não aparecem para o cliente). */
  internalNote?: string;
  deliveredAt?: string;
  history: { status: ServiceStatus; at: string; by: string; note?: string }[];
};

/** Aparelho que voltou na garantia (dias em "2026-12-16"). */
export type ServiceReturn = {
  id: string;
  orderId: string;
  returnedOn: string;
  problem: string;
  part?: string;
  partCost: number;
  partShipping: number;
  /** Custo das peças do estoque usadas. */
  stockCost: number;
  /** Vazio = em andamento. */
  resolvedOn?: string;
  createdBy: string;
};

/** Peça do estoque usada numa OS ou num retorno. */
export type PartLine = { partId: string; name: string; quantity: number; unitCost: number; /** O que dá para usar: o saldo mais o que já está aqui. */ max: number };

/** O que aconteceu com as peças de uma OS que não foi consertada. */
export type PartsClosing = {
  /** Peças do estoque que voltam. */
  back: string[];
  /** Peça comprada para a OS. */
  outside?:
    | { outcome: "devolvida"; amount: number; received: boolean }
    | { outcome: "estoque"; partId: string | null; partName: string; quantity: number }
    | { outcome: "perdida" };
};

/** Peça devolvida ao fornecedor. */
export type PartRefund = {
  id: string;
  orderId: string;
  supplier: string | null;
  cost: number;
  amount: number;
  createdAt: string;
  /** Vazio = aguardando o reembolso. */
  refundedOn: string | null;
};

export type FinanceType = "entrada" | "saida";
/** De qual caixa é o lançamento: loja (produtos e acessórios) ou assistência técnica (OS). */
export type FinanceArea = "loja" | "assistencia";

export type FinanceEntry = {
  id: string;
  type: FinanceType;
  area: FinanceArea;
  category: string;
  description: string;
  amount: number;
  date: string; // ISO
  /** Lançamento automático gerado por um pedido ou OS. */
  ref?: { kind: "pedido" | "os" | "devolucao" | "taxa" | "reembolso" | "conta" | "entrega"; id: string; number: number };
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
  repairServices: RepairService[];
  serviceSuppliers: ServiceSupplier[];
  staff: StaffMember[];
  cardMatches: CardMatch[];
};
