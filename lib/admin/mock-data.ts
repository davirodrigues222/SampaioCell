/**
 * DADOS DE EXEMPLO do painel (Fase 3).
 * Nomes de clientes, pedidos, OS e valores são inventados.
 * Este arquivo inteiro será apagado quando o painel for ligado ao Supabase.
 */
import { products as catalog } from "@/lib/catalog";
import type { AdminData, AdminProduct, FinanceEntry, Order, ServiceOrder, StockMove } from "./types";

const DAY = 24 * 60 * 60 * 1000;

/** Data relativa a "agora", em horário comercial, para o painel sempre parecer atual. */
function ago(days: number, hour = 10, minute = 0) {
  const d = new Date(Date.now() - days * DAY);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}

const OWNER = "Dono";
const TECH = "Técnico";

export function createSeed(): AdminData {
  const products: AdminProduct[] = catalog.map((p) => ({
    ...p,
    cost: Math.round(p.price * 0.55 * 10) / 10,
    active: true,
    minStock: p.category === "celulares" ? 1 : 3,
  }));
  // alguns produtos com estoque baixo/zerado para o painel mostrar alertas
  const setStock = (slug: string, stock: number) => {
    const p = products.find((x) => x.slug === slug);
    if (p) p.stock = stock;
  };
  setStock("bone-aba-curva-ny-azul", 1);
  setStock("caixa-de-som-led-rgb", 2);
  setStock("headset-bluetooth-dobravel", 0);
  setStock("controle-sem-fio-ps4", 2);

  const byId = (slug: string) => products.find((p) => p.slug === slug)!;
  const item = (slug: string, quantity = 1) => {
    const p = byId(slug);
    return { productId: p.id, name: p.name, price: p.price, quantity };
  };

  const orders: Order[] = [
    {
      id: "o-1012", number: 1012, createdAt: ago(0, 9, 42), channel: "whatsapp", status: "novo",
      customer: { name: "Mariana Alves", phone: "(85) 98811-2345", city: "Fortaleza/CE" },
      items: [item("capinha-iphone-16-fashion-case"), item("pelicula-3d-iphone-15")],
      shipping: 0, payment: "pix", paid: false, stockTaken: false,
      notes: "Vai mandar o Uber Flash à tarde.",
      history: [{ status: "novo", at: ago(0, 9, 42), by: "Site" }],
    },
    {
      id: "o-1011", number: 1011, createdAt: ago(0, 8, 15), channel: "online", status: "novo",
      customer: { name: "Rafael Souza", phone: "(81) 99702-1188", city: "Recife/PE" },
      items: [item("fone-bluetooth-tws"), item("cabo-usb-c-usb-c-2m")],
      shipping: 24.9, payment: "mercado-pago", paid: true, stockTaken: false,
      history: [{ status: "novo", at: ago(0, 8, 15), by: "Site" }],
    },
    {
      id: "o-1010", number: 1010, createdAt: ago(1, 16, 5), channel: "whatsapp", status: "confirmado",
      customer: { name: "Francisca Lima", phone: "(85) 99123-4567", city: "Maracanaú/CE" },
      items: [item("raquete-eletrica-mata-muricoca", 2)],
      shipping: 0, payment: "dinheiro", paid: false, stockTaken: true,
      history: [
        { status: "novo", at: ago(1, 16, 5), by: "Site" },
        { status: "confirmado", at: ago(1, 16, 30), by: OWNER },
      ],
    },
    {
      id: "o-1009", number: 1009, createdAt: ago(2, 11, 20), channel: "online", status: "enviado",
      customer: { name: "Bruno Carvalho", phone: "(98) 98455-9021", city: "São Luís/MA" },
      items: [item("videogame-retro-portatil"), item("controle-usb-pc")],
      shipping: 32.5, payment: "mercado-pago", paid: true, stockTaken: true, trackingCode: "JD123456789BR",
      history: [
        { status: "novo", at: ago(2, 11, 20), by: "Site" },
        { status: "confirmado", at: ago(2, 11, 45), by: OWNER },
        { status: "separado", at: ago(2, 15, 10), by: OWNER },
        { status: "enviado", at: ago(1, 9, 0), by: OWNER },
      ],
    },
    {
      id: "o-1008", number: 1008, createdAt: ago(3, 15, 40), channel: "whatsapp", status: "entregue",
      customer: { name: "Antônia Ferreira", phone: "(85) 98700-3321", city: "Fortaleza/CE" },
      items: [item("caixa-de-som-bluetooth-portatil")],
      shipping: 0, payment: "pix", paid: true, stockTaken: true,
      history: [
        { status: "novo", at: ago(3, 15, 40), by: "Site" },
        { status: "confirmado", at: ago(3, 15, 55), by: OWNER },
        { status: "entregue", at: ago(3, 17, 30), by: OWNER },
      ],
    },
    {
      id: "o-1007", number: 1007, createdAt: ago(5, 10, 10), channel: "whatsapp", status: "cancelado",
      customer: { name: "José Ribeiro", phone: "(85) 99654-7788", city: "Fortaleza/CE" },
      items: [item("smartwatch-serie-9")],
      shipping: 0, payment: "pix", paid: false, stockTaken: false,
      notes: "Cliente desistiu.",
      history: [
        { status: "novo", at: ago(5, 10, 10), by: "Site" },
        { status: "cancelado", at: ago(5, 18, 0), by: OWNER },
      ],
    },
    {
      id: "o-1006", number: 1006, createdAt: ago(8, 9, 30), channel: "whatsapp", status: "entregue",
      customer: { name: "Larissa Gomes", phone: "(85) 98222-1100", city: "Fortaleza/CE" },
      items: [item("carregador-turbo-20w-usb-c"), item("cabo-usb-c-lightning-1m")],
      shipping: 0, payment: "cartao", paid: true, stockTaken: true,
      history: [
        { status: "novo", at: ago(8, 9, 30), by: "Site" },
        { status: "confirmado", at: ago(8, 9, 50), by: OWNER },
        { status: "entregue", at: ago(8, 11, 0), by: OWNER },
      ],
    },
  ];

  const serviceOrders: ServiceOrder[] = [
    {
      id: "s-2045", number: 2045, createdAt: ago(0, 8, 30),
      customer: { name: "Paulo Henrique", phone: "(85) 99876-4321" },
      device: { type: "celular", brand: "Samsung", model: "Galaxy A32" },
      problem: "Tela quebrada, toque funcionando só em parte.", accessories: "Capinha",
      status: "recebido",
      history: [{ status: "recebido", at: ago(0, 8, 30), by: TECH }],
    },
    {
      id: "s-2044", number: 2044, createdAt: ago(1, 15, 20),
      customer: { name: "Cláudia Rocha", phone: "(85) 98745-1290" },
      device: { type: "celular", brand: "Apple", model: "iPhone 11" },
      problem: "Bateria descarregando muito rápido.", price: 180, partsCost: 85,
      status: "aguardando-aprovacao",
      publicNote: "Troca de bateria: R$ 180,00.",
      history: [
        { status: "recebido", at: ago(1, 15, 20), by: TECH },
        { status: "em-analise", at: ago(1, 16, 0), by: TECH },
        { status: "aguardando-aprovacao", at: ago(1, 17, 10), by: TECH, note: "Saúde da bateria 71%." },
      ],
    },
    {
      id: "s-2043", number: 2043, createdAt: ago(1, 9, 5),
      customer: { name: "Diego Martins", phone: "(85) 99234-5566" },
      device: { type: "celular", brand: "Motorola", model: "Moto G54" },
      problem: "Não carrega, conector com mau contato.", price: 90, partsCost: 25,
      status: "em-reparo",
      history: [
        { status: "recebido", at: ago(1, 9, 5), by: TECH },
        { status: "em-analise", at: ago(1, 9, 40), by: TECH },
        { status: "em-reparo", at: ago(0, 9, 0), by: TECH },
      ],
    },
    {
      id: "s-2042", number: 2042, createdAt: ago(2, 10, 0),
      customer: { name: "Fernanda Castro", phone: "(85) 98100-7744" },
      device: { type: "tablet", brand: "Samsung", model: "Galaxy Tab A7" },
      problem: "Tela trincada.", accessories: "Capa e carregador", price: 320, partsCost: 170,
      status: "pronto",
      publicNote: "Tela trocada e testada.",
      history: [
        { status: "recebido", at: ago(2, 10, 0), by: TECH },
        { status: "em-reparo", at: ago(1, 14, 0), by: TECH },
        { status: "pronto", at: ago(0, 11, 30), by: TECH },
      ],
    },
    {
      id: "s-2041", number: 2041, createdAt: ago(3, 16, 15),
      customer: { name: "Marcos Vinícius", phone: "(85) 99345-6677" },
      device: { type: "celular", brand: "Xiaomi", model: "Redmi Note 12" },
      problem: "Caiu na água, não liga.",
      status: "em-analise",
      internalNote: "Oxidação na placa, limpeza em andamento.",
      history: [
        { status: "recebido", at: ago(3, 16, 15), by: TECH },
        { status: "em-analise", at: ago(2, 9, 0), by: TECH },
      ],
    },
    {
      id: "s-2040", number: 2040, createdAt: ago(4, 9, 0),
      customer: { name: "Aline Barbosa", phone: "(85) 98877-0011" },
      device: { type: "celular", brand: "Apple", model: "iPhone XR" },
      problem: "Troca de tela.", price: 250, partsCost: 130,
      status: "entregue", deliveredAt: ago(3, 17, 0),
      history: [
        { status: "recebido", at: ago(4, 9, 0), by: TECH },
        { status: "em-reparo", at: ago(4, 10, 0), by: TECH },
        { status: "pronto", at: ago(3, 15, 0), by: TECH },
        { status: "entregue", at: ago(3, 17, 0), by: OWNER },
      ],
    },
    {
      id: "s-2039", number: 2039, createdAt: ago(6, 14, 0),
      customer: { name: "Ricardo Nunes", phone: "(85) 99001-2233" },
      device: { type: "celular", brand: "LG", model: "K62" },
      problem: "Placa em curto.",
      status: "sem-conserto",
      publicNote: "Placa sem reparo. Aparelho disponível para retirada.",
      history: [
        { status: "recebido", at: ago(6, 14, 0), by: TECH },
        { status: "em-analise", at: ago(6, 15, 0), by: TECH },
        { status: "sem-conserto", at: ago(5, 11, 0), by: TECH },
      ],
    },
    {
      id: "s-2038", number: 2038, createdAt: ago(9, 10, 30),
      customer: { name: "Juliana Pires", phone: "(85) 98989-4545" },
      device: { type: "celular", brand: "Samsung", model: "Galaxy A15" },
      problem: "Alto-falante sem som.", price: 70, partsCost: 20,
      status: "entregue", deliveredAt: ago(8, 16, 0),
      history: [
        { status: "recebido", at: ago(9, 10, 30), by: TECH },
        { status: "pronto", at: ago(8, 12, 0), by: TECH },
        { status: "entregue", at: ago(8, 16, 0), by: OWNER },
      ],
    },
  ];

  const stockMoves: StockMove[] = [
    { id: "m1", productId: byId("pelicula-3d-iphone-15").id, delta: 20, reason: "compra", note: "Fornecedor Centro", at: ago(6, 10), by: OWNER },
    { id: "m2", productId: byId("caixa-de-som-bluetooth-portatil").id, delta: -1, reason: "pedido", note: "Pedido #1008", at: ago(3, 15, 55), by: OWNER },
    { id: "m3", productId: byId("raquete-eletrica-mata-muricoca").id, delta: -2, reason: "pedido", note: "Pedido #1010", at: ago(1, 16, 30), by: OWNER },
    { id: "m4", productId: byId("capinha-anti-impacto-samsung-a15").id, delta: -3, reason: "venda", at: ago(1, 11), by: OWNER },
    { id: "m5", productId: byId("headset-bluetooth-dobravel").id, delta: -5, reason: "ajuste", note: "Contagem: estava zerado", at: ago(0, 8, 5), by: OWNER },
  ];

  // Lançamentos do mês: vendas de balcão quase todo dia + despesas fixas + os gerados por pedidos/OS
  const finance: FinanceEntry[] = [];
  let n = 0;
  const add = (e: Omit<FinanceEntry, "id">) => finance.push({ ...e, id: `f${++n}` });
  const balcao = [182, 240.5, 96, 310, 158.9, 205, 0, 264, 133.5, 289, 176, 219.9, 0, 98];
  balcao.forEach((amount, i) => {
    if (amount > 0) add({ type: "entrada", category: "Venda no balcão", description: "Vendas do dia", amount, date: ago(i, 18, 50) });
  });
  add({ type: "entrada", category: "Pedido do site", description: "Pedido #1008", amount: 89.9, date: ago(3, 17, 30), ref: { kind: "pedido", id: "o-1008", number: 1008 } });
  add({ type: "entrada", category: "Pedido do site", description: "Pedido #1006", amount: 89.8, date: ago(8, 11), ref: { kind: "pedido", id: "o-1006", number: 1006 } });
  add({ type: "entrada", category: "Assistência técnica", description: "OS #2040", amount: 250, date: ago(3, 17), ref: { kind: "os", id: "s-2040", number: 2040 } });
  add({ type: "entrada", category: "Assistência técnica", description: "OS #2038", amount: 70, date: ago(8, 16), ref: { kind: "os", id: "s-2038", number: 2038 } });
  add({ type: "saida", category: "Mercadoria / fornecedor", description: "Películas e capinhas", amount: 420, date: ago(6, 10) });
  add({ type: "saida", category: "Peças de reparo", description: "Telas e baterias", amount: 380, date: ago(4, 9, 30) });
  add({ type: "saida", category: "Energia", description: "Conta de luz", amount: 168.4, date: ago(10, 9) });
  add({ type: "saida", category: "Internet / telefone", description: "Internet da loja", amount: 99.9, date: ago(12, 9) });
  add({ type: "saida", category: "Aluguel", description: "Aluguel do ponto", amount: 900, date: ago(13, 9) });

  return { version: 1, products, stockMoves, orders, serviceOrders, finance };
}
