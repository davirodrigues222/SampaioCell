/**
 * Pagamento online do site — PONTO DE INTEGRAÇÃO FUTURA (ex.: Cakto, Mercado Pago…).
 *
 * Hoje está DESLIGADO. Enquanto `ONLINE_PAYMENT_ENABLED` for `false`:
 *   - "Comprar agora" (página do produto) coloca o produto na sacola e leva para /sacola,
 *     onde o pedido é finalizado pelo WhatsApp;
 *   - o botão "Pagar online" da sacola fica escondido.
 *
 * Para ligar o pagamento:
 *   1. Implementar `startOnlineCheckout` abaixo: criar a cobrança no provedor (de preferência
 *      numa rota de servidor/server action, com a chave secreta fora do navegador) e devolver
 *      a URL do checkout para redirecionar o cliente.
 *   2. Registrar o pedido no banco antes de redirecionar (como `create_site_order` faz hoje)
 *      e confirmar o pagamento pelo webhook do provedor (marcar como pago, baixar estoque).
 *   3. Mudar `ONLINE_PAYMENT_ENABLED` para `true`.
 *   4. Atualizar Termos de uso e Política de privacidade (o provedor passa a receber dados).
 */
export const ONLINE_PAYMENT_ENABLED = false;

export type CheckoutItem = { productId: string; quantity: number };

/** Inicia o pagamento online e devolve a URL do checkout do provedor. */
export async function startOnlineCheckout(items: CheckoutItem[]): Promise<string> {
  void items;
  throw new Error("Pagamento online ainda não configurado.");
}
