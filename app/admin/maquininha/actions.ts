"use server";

import { getMachinePayment, isActivePayment, listMachinePayments, pointAccounts, type MachinePayment } from "@/lib/point";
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
