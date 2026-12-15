import "server-only";

/**
 * Maquininhas Point do Mercado Pago: vendas feitas nelas (conferência) e cobranças
 * mandadas pelo sistema (modo PDV, API de Orders).
 *
 * Cada conta do Mercado Pago tem o seu token de produção no servidor:
 *   MERCADOPAGO_POINT_TOKEN_<CONTA>   (ex.: MERCADOPAGO_POINT_TOKEN_DAVI)
 * e a maquininha cadastrada em Configurações diz a conta (payment_methods.mp_account).
 * O token nunca sai do servidor.
 */

const API = "https://api.mercadopago.com";
const PREFIX = "MERCADOPAGO_POINT_TOKEN_";
const ACCOUNT = /^[A-Z0-9_]{1,30}$/;

/** Contas com token configurado, ex.: ["DAVI"]. */
export function pointAccounts() {
  return Object.keys(process.env)
    .filter((k) => k.startsWith(PREFIX) && process.env[k]?.trim())
    .map((k) => k.slice(PREFIX.length))
    .filter((a) => ACCOUNT.test(a))
    .sort();
}

function tokenOf(account: string) {
  const token = ACCOUNT.test(account) ? process.env[PREFIX + account]?.trim() : undefined;
  if (!token) throw new Error(`A conta ${account} não tem token configurado no servidor.`);
  return token;
}

async function mercadoPago<T>(account: string, path: string, init?: { method?: string; body?: unknown; headers?: Record<string, string> }): Promise<T> {
  const res = await fetch(API + path, {
    method: init?.method ?? "GET",
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
    headers: {
      Authorization: `Bearer ${tokenOf(account)}`,
      ...(init?.body !== undefined && { "Content-Type": "application/json" }),
      ...init?.headers,
    },
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
  });
  if (res.status === 401 || res.status === 403) throw new Error(`O Mercado Pago recusou o token da conta ${account}.`);
  if (!res.ok) {
    const detail = await res.json().catch(() => null);
    const why = detail?.errors?.[0]?.message ?? detail?.message;
    if (res.status === 409 && /queued order/i.test(String(why))) {
      throw new Error("Já tem uma cobrança esperando nesta maquininha. Cancele na tela da maquininha (ou espere uns minutos ela expirar) e tente de novo.");
    }
    throw new Error(`O Mercado Pago não aceitou o pedido (erro ${res.status}${why ? `: ${why}` : ""}). Tente de novo.`);
  }
  return (res.status === 204 ? null : res.json()) as Promise<T>;
}

/** Venda feita na maquininha, só com o que a conferência usa. */
export type MachinePayment = {
  id: string;
  account: string;
  paidAt: string;
  /** O que o cliente pagou na maquininha. */
  amount: number;
  /** O que caiu na conta. */
  net: number;
  installments: number;
  type: "debito" | "credito" | "outro";
  /** Ex.: "Crédito 3x · Master". */
  label: string;
  /** "aprovada" ou desfeita depois (estorno, cancelamento, contestação). */
  status: "aprovada" | "estornada" | "cancelada" | "contestada";
  /** Quanto já foi devolvido ao cliente (estorno parcial deixa a venda "aprovada"). */
  refunded: number;
  /** Quanto das taxas o Mercado Pago devolveu à loja por causa do estorno. */
  feeRefunded: number;
};

const STATUS: Record<string, MachinePayment["status"]> = {
  approved: "aprovada",
  refunded: "estornada",
  cancelled: "cancelada",
  charged_back: "contestada",
  in_mediation: "contestada",
};

/** Ainda vale como venda (aprovada e sem estorno). */
export const isActivePayment = (p: Pick<MachinePayment, "status" | "refunded">) => p.status === "aprovada" && p.refunded === 0;

/* eslint-disable @typescript-eslint/no-explicit-any -- resposta crua do Mercado Pago */
function toMachinePayment(x: any, account: string): MachinePayment | null {
  const status = STATUS[x?.status];
  if (x?.point_of_interaction?.type !== "POINT" || !status) return null;
  // cartão pré-pago (vários débitos de banco digital) passa como débito na maquininha
  const type = x.payment_type_id === "debit_card" || x.payment_type_id === "prepaid_card" ? "debito" : x.payment_type_id === "credit_card" ? "credito" : "outro";
  const installments = Number(x.installments ?? 1) || 1;
  const kind = type === "debito" ? "Débito" : type === "credito" ? (installments > 1 ? `Crédito ${installments}x` : "Crédito à vista") : "Cartão";
  const brand = String(x.payment_method_id ?? "").replace(/^deb/, "");
  return {
    id: String(x.id),
    account,
    paidAt: x.date_approved ?? x.date_created,
    amount: Number(x.transaction_amount),
    net: Number(x.transaction_details?.net_received_amount ?? 0),
    installments,
    type,
    label: brand ? `${kind} · ${brand.charAt(0).toUpperCase()}${brand.slice(1)}` : kind,
    status,
    refunded: Number(x.transaction_amount_refunded ?? 0),
    // charges_details traz todas as taxas (inclusive a de antecipação), com o que voltou de cada uma
    feeRefunded:
      Math.round(
        (x.charges_details ?? [])
          .filter((c: any) => c?.type === "fee")
          .reduce((s: number, c: any) => s + Number(c?.amounts?.refunded ?? 0), 0) * 100,
      ) / 100,
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** Id da conta no Mercado Pago (guardado enquanto o servidor estiver de pé). */
const userIds = new Map<string, Promise<string>>();
function userIdOf(account: string) {
  let id = userIds.get(account);
  if (!id) {
    id = mercadoPago<{ id: number }>(account, "/users/me").then((u) => String(u.id));
    id.catch(() => userIds.delete(account));
    userIds.set(account, id);
  }
  return id;
}

/** Vendas na maquininha entre `begin` e `end` (aprovadas e as desfeitas depois). */
export async function listMachinePayments(account: string, begin: Date, end: Date) {
  const out: MachinePayment[] = [];
  // sem collector.id a busca mistura as compras feitas pela conta e pode deixar vendas de fora
  const range = `collector.id=${await userIdOf(account)}&range=date_created&begin_date=${begin.toISOString()}&end_date=${end.toISOString()}`;
  for (let offset = 0; offset < 1000; offset += 100) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const page = await mercadoPago<{ results?: any[]; paging?: { total?: number } }>(
      account,
      `/v1/payments/search?${range}&sort=date_created&criteria=asc&limit=100&offset=${offset}`,
    );
    for (const x of page.results ?? []) {
      const p = toMachinePayment(x, account);
      if (p) out.push(p);
    }
    if (offset + 100 >= (page.paging?.total ?? 0)) break;
  }
  return out;
}

/** Um pagamento da maquininha, buscado de novo no Mercado Pago (para não confiar no navegador). */
export async function getMachinePayment(account: string, id: string) {
  if (!/^\d{1,20}$/.test(id)) return null;
  return toMachinePayment(await mercadoPago(account, `/v1/payments/${id}`), account);
}

/* ---------- Cobrar pela maquininha (modo PDV) ---------- */

export type TerminalMode = "PDV" | "STANDALONE" | "UNDEFINED";
export type Terminal = { id: string; account: string; mode: TerminalMode; model: string };

/** Nome do modelo pelo id do Mercado Pago (ex.: "NEWLAND_N950__N950..." → Point Smart 2). */
function modelOf(id: string) {
  if (id.startsWith("PAX_Q92")) return "Point Pro 3";
  if (id.startsWith("NEWLAND_N950")) return "Point Smart 2";
  if (id.startsWith("PAX_")) return "Point Pro";
  if (id.startsWith("GERTEC") || id.startsWith("NEWLAND")) return "Point Smart";
  return "Point";
}

/** Maquininhas ligadas a uma conta. */
export async function listTerminals(account: string): Promise<Terminal[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r = await mercadoPago<{ data?: { terminals?: any[] } }>(account, "/terminals/v1/list?limit=50");
  return (r.data?.terminals ?? []).map((t) => ({
    id: String(t.id),
    account,
    mode: (["PDV", "STANDALONE"].includes(t.operating_mode) ? t.operating_mode : "UNDEFINED") as TerminalMode,
    model: modelOf(String(t.id)),
  }));
}

/** Liga (PDV) ou desliga (STANDALONE) a maquininha do sistema. Só vale depois de reiniciar a maquininha. */
export async function setTerminalMode(account: string, terminalId: string, mode: "PDV" | "STANDALONE") {
  await mercadoPago(account, "/terminals/v1/setup", { method: "PATCH", body: { terminals: [{ id: terminalId, operating_mode: mode }] } });
}

/** Como o cliente vai pagar: débito, crédito em N vezes, ou deixa o cliente escolher na maquininha. */
export type ChargeOption = { type?: "debit_card" | "credit_card"; installments?: number };

/**
 * Manda a cobrança para a maquininha. Devolve o id da order.
 * `requestKey`: uma por tentativa; repetir o envio com a mesma chave não cria outra cobrança.
 */
export async function createPointOrder(account: string, terminalId: string, amount: number, option: ChargeOption, description: string, requestKey: string) {
  const installments = option.type === "credit_card" ? Math.max(1, Math.round(option.installments ?? 1)) : 1;
  // só a Point Pro já recebe as parcelas escolhidas; nas outras o cliente escolhe na maquininha
  const presetInstallments = terminalId.startsWith("PAX_") && option.type === "credit_card";
  const order = await mercadoPago<{ id: string }>(account, "/v1/orders", {
    method: "POST",
    headers: { "X-Idempotency-Key": requestKey },
    body: {
      type: "point",
      external_reference: `sc-${requestKey}`,
      expiration_time: "PT15M",
      description: description.slice(0, 150),
      transactions: { payments: [{ amount: amount.toFixed(2) }] },
      config: {
        point: { terminal_id: terminalId, print_on_terminal: "seller_ticket" },
        ...(option.type && {
          payment_method: {
            default_type: option.type,
            ...(presetInstallments && { default_installments: installments, installments_cost: "seller" }),
          },
        }),
      },
    },
  });
  return order.id;
}

export type PointOrderState = {
  status: "created" | "at_terminal" | "processed" | "action_required" | "failed" | "refunded" | "expired" | "canceled";
  detail: string;
  /** Id do pagamento (o mesmo da conferência), quando aprovado. */
  paymentId?: string;
  /** Ex.: "Crédito 3x · Master". */
  label?: string;
};

/** Situação da cobrança mandada para a maquininha. */
export async function getPointOrder(account: string, orderId: string): Promise<PointOrderState> {
  if (!/^ORD[0-9A-Z]{10,40}$/.test(orderId)) throw new Error("Cobrança inválida.");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const o = await mercadoPago<any>(account, `/v1/orders/${orderId}`);
  const p = o.transactions?.payments?.[0] ?? {};
  const type = p.payment_method?.type;
  const installments = Number(p.payment_method?.installments ?? 1) || 1;
  const kind = type === "debit_card" || type === "prepaid_card" ? "Débito" : type === "credit_card" ? (installments > 1 ? `Crédito ${installments}x` : "Crédito à vista") : undefined;
  const brand = String(p.payment_method?.id ?? "").replace(/^deb/, "");
  return {
    status: o.status,
    detail: String(p.status_detail ?? o.status_detail ?? ""),
    paymentId: o.status === "processed" && p.reference_id ? String(p.reference_id) : undefined,
    label: kind ? (brand ? `${kind} · ${brand.charAt(0).toUpperCase()}${brand.slice(1)}` : kind) : undefined,
  };
}

/** Cancela a cobrança (se o cliente ainda não pagou). Na maquininha, só some depois de confirmado. */
export async function cancelPointOrder(account: string, orderId: string) {
  if (!/^ORD[0-9A-Z]{10,40}$/.test(orderId)) throw new Error("Cobrança inválida.");
  await mercadoPago(account, `/v1/orders/${orderId}/cancel`, {
    method: "POST",
    headers: { "X-Idempotency-Key": crypto.randomUUID(), "x-allow-cancelable-status": "at_terminal" },
  });
}
