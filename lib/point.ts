import "server-only";

/**
 * Vendas feitas nas maquininhas Point do Mercado Pago (só leitura).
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

async function mercadoPago<T>(account: string, path: string): Promise<T> {
  const res = await fetch(API + path, {
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
    headers: { Authorization: `Bearer ${tokenOf(account)}` },
  });
  if (res.status === 401 || res.status === 403) throw new Error(`O Mercado Pago recusou o token da conta ${account}.`);
  if (!res.ok) throw new Error(`O Mercado Pago não respondeu (erro ${res.status}). Tente de novo.`);
  return res.json() as Promise<T>;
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
