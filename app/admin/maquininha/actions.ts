"use server";

import {
  cancelPointOrder,
  createPointOrder,
  getMachinePayment,
  getPointOrder,
  isActivePayment,
  listMachinePayments,
  listTerminals,
  pointAccounts,
  setTerminalMode,
  type ChargeOption,
  type MachinePayment,
  type PointOrderState,
  type Terminal,
} from "@/lib/point";
import { supabaseServer } from "@/lib/supabase/server";

/**
 * Conferência da maquininha: o painel pede, o servidor fala com o Mercado Pago
 * (com o token que só ele tem) e grava no banco com a sessão de quem está logado.
 */

async function staffClient() {
  const supabase = await supabaseServer();
  const { data } = await supabase.rpc("is_staff");
  if (data !== true) throw new Error("Sem permissão.");
  return supabase;
}

const message = (e: unknown) => (e instanceof Error ? e.message : "Algo deu errado. Tente de novo.");

/** Contas do Mercado Pago com token no servidor (para escolher em Configurações). */
export async function machineAccounts(): Promise<string[]> {
  await staffClient();
  return pointAccounts();
}

/** Vendas da maquininha de um dia (horário de Fortaleza), de todas as contas pedidas. */
export async function fetchMachinePayments(
  day: string,
  accounts: string[],
): Promise<{ payments: MachinePayment[]; errors: string[] }> {
  try {
    await staffClient();
  } catch (e) {
    return { payments: [], errors: [message(e)] };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return { payments: [], errors: ["Data inválida."] };
  const begin = new Date(`${day}T00:00:00-03:00`);
  const end = new Date(begin.getTime() + 24 * 60 * 60 * 1000 - 1);
  const available = new Set(pointAccounts());
  const payments: MachinePayment[] = [];
  const errors: string[] = [];
  await Promise.all(
    [...new Set(accounts)].map(async (account) => {
      if (!available.has(account)) return void errors.push(`A conta ${account} não tem token configurado no servidor.`);
      try {
        payments.push(...(await listMachinePayments(account, begin, end)));
      } catch (e) {
        errors.push(message(e));
      }
    }),
  );
  payments.sort((a, b) => a.paidAt.localeCompare(b.paidAt));
  return { payments, errors };
}

/** Liga a venda (balcão ou forma de pagamento da OS) ao pagamento da maquininha e grava a taxa real. */
export async function confirmMachineMatch(input: {
  refKind: "pedido" | "os";
  refId: string;
  line: number;
  account: string;
  paymentId: string;
}): Promise<{ error?: string }> {
  try {
    const supabase = await staffClient();
    const p = await getMachinePayment(input.account, input.paymentId);
    if (!p) return { error: "Esse pagamento não foi encontrado na maquininha." };
    if (!isActivePayment(p)) {
      const what = { aprovada: "foi estornado em parte", estornada: "foi estornado", cancelada: "foi cancelado", contestada: "está em contestação" }[p.status];
      return { error: `Esse pagamento ${what} na maquininha: não dá para conferir com ele.` };
    }
    const { error } = await supabase.rpc("confirm_card_match", {
      p_ref_kind: input.refKind,
      p_ref_id: input.refId,
      p_line: input.line,
      p_payment: { id: p.id, account: p.account, paidAt: p.paidAt, amount: p.amount, net: p.net, label: p.label },
    });
    return error ? { error: error.message } : {};
  } catch (e) {
    return { error: message(e) };
  }
}

/** Estorno na maquininha: tira do caixa a taxa que o Mercado Pago devolveu (conferida lá antes). */
export async function refundMachineFee(account: string, paymentId: string): Promise<{ error?: string }> {
  try {
    const supabase = await staffClient();
    const p = await getMachinePayment(account, paymentId);
    if (!p) return { error: "Esse pagamento não foi encontrado na maquininha." };
    if (p.feeRefunded <= 0) return { error: "O Mercado Pago ainda não devolveu a taxa desta venda. Tente de novo mais tarde." };
    const { error } = await supabase.rpc("refund_card_fee", { p_mp_payment_id: p.id, p_fee_refunded: p.feeRefunded });
    return error ? { error: error.message } : {};
  } catch (e) {
    return { error: message(e) };
  }
}

/**
 * Estorno na maquininha de uma OS, em um clique: lança a saída do valor devolvido
 * e tira a taxa que o Mercado Pago devolveu (os dois conferidos lá antes).
 */
export async function registerMachineReversal(account: string, paymentId: string): Promise<{ error?: string }> {
  try {
    const supabase = await staffClient();
    const p = await getMachinePayment(account, paymentId);
    if (!p) return { error: "Esse pagamento não foi encontrado na maquininha." };
    if (isActivePayment(p)) return { error: "Esse pagamento não foi estornado na maquininha." };
    const { error } = await supabase.rpc("register_card_reversal", {
      p_mp_payment_id: p.id,
      p_refund: p.refunded || p.amount,
      p_fee_refunded: p.feeRefunded,
    });
    if (error?.code === "PGRST202") return { error: "Falta rodar a migração 0014 no Supabase." };
    return error ? { error: error.message } : {};
  } catch (e) {
    return { error: message(e) };
  }
}

/** Desfaz a conferência: a taxa volta a ser a de antes. */
export async function undoMachineMatch(paymentId: string): Promise<{ error?: string }> {
  try {
    const supabase = await staffClient();
    const { error } = await supabase.rpc("undo_card_match", { p_mp_payment_id: paymentId });
    return error ? { error: error.message } : {};
  } catch (e) {
    return { error: message(e) };
  }
}

/* ---------- Cobrar pela maquininha (modo PDV) ---------- */

/** Maquininhas de todas as contas configuradas (com o modo: PDV = ligada ao sistema). */
export async function pointTerminals(): Promise<{ terminals: Terminal[]; errors: string[] }> {
  try {
    await staffClient();
  } catch (e) {
    return { terminals: [], errors: [message(e)] };
  }
  const terminals: Terminal[] = [];
  const errors: string[] = [];
  await Promise.all(
    pointAccounts().map(async (account) => {
      try {
        terminals.push(...(await listTerminals(account)));
      } catch (e) {
        errors.push(message(e));
      }
    }),
  );
  return { terminals: terminals.sort((a, b) => a.account.localeCompare(b.account)), errors };
}

/** Liga ou desliga a maquininha do sistema (vale depois de reiniciar a maquininha). */
export async function setMachineMode(account: string, terminalId: string, mode: "PDV" | "STANDALONE"): Promise<{ error?: string }> {
  try {
    await staffClient();
    if (!(await listTerminals(account)).some((t) => t.id === terminalId)) return { error: "Maquininha não encontrada nessa conta." };
    await setTerminalMode(account, terminalId, mode);
    return {};
  } catch (e) {
    return { error: message(e) };
  }
}

/** Opção cadastrada → o que a maquininha já mostra para o cliente (débito, crédito em N vezes). */
function chargeOptionOf(optionId: string): ChargeOption {
  if (optionId === "debito") return { type: "debit_card" };
  const credit = /^credito-(\d{1,2})x$/.exec(optionId);
  return credit ? { type: "credit_card", installments: Number(credit[1]) } : {};
}

/**
 * Manda a cobrança para a maquininha ligada ao sistema da forma de pagamento escolhida.
 * A conta e a opção vêm do banco (não do navegador).
 */
export async function startPointCharge(input: {
  methodId: string;
  optionId: string;
  amount: number;
  description: string;
  /** Uma por tentativa (UUID): mandar de novo com a mesma chave não cria outra cobrança. */
  requestKey: string;
}): Promise<{ account?: string; orderId?: string; model?: string; error?: string }> {
  try {
    if (!/^[0-9a-f-]{36}$/i.test(input.requestKey)) return { error: "Tentativa inválida." };
    const supabase = await staffClient();
    const { data: method } = await supabase.from("payment_methods").select("name, options, mp_account").eq("id", input.methodId).maybeSingle();
    if (!method?.mp_account) return { error: "Essa forma de pagamento não é uma maquininha do Mercado Pago." };
    const options: { id: string }[] = Array.isArray(method.options) ? method.options : [];
    if (!options.some((o) => o.id === input.optionId)) return { error: "Escolha a opção de pagamento (débito, crédito...)." };
    const amount = Math.round(input.amount * 100) / 100;
    if (!(amount >= 1) || amount > 100_000) return { error: "Valor inválido para cobrar na maquininha (mínimo R$ 1,00)." };
    const terminal = (await listTerminals(method.mp_account)).find((t) => t.mode === "PDV");
    if (!terminal) return { error: `A maquininha de "${method.name}" não está ligada ao sistema (modo PDV). Ligue em Configurações ou lance a venda sem cobrar.` };
    const orderId = await createPointOrder(method.mp_account, terminal.id, amount, chargeOptionOf(input.optionId), input.description, input.requestKey);
    return { account: method.mp_account, orderId, model: terminal.model };
  } catch (e) {
    return { error: message(e) };
  }
}

/** Situação da cobrança na maquininha. */
export async function checkPointCharge(account: string, orderId: string): Promise<PointOrderState | { error: string }> {
  try {
    await staffClient();
    return await getPointOrder(account, orderId);
  } catch (e) {
    return { error: message(e) };
  }
}

/** Cancela a cobrança que ainda não foi paga. */
export async function cancelPointCharge(account: string, orderId: string): Promise<{ error?: string }> {
  try {
    await staffClient();
    await cancelPointOrder(account, orderId);
    return {};
  } catch (e) {
    return { error: message(e) };
  }
}
