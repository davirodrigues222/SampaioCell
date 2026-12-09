import type { Metadata } from "next";
import { OrderDetail } from "@/components/admin/orders";

export const metadata: Metadata = { title: "Pedido" };

export default async function OrderPage({ params }: PageProps<"/admin/pedidos/[id]">) {
  const { id } = await params;
  return <OrderDetail id={id} />;
}
