import type { Metadata } from "next";
import { OrderDetail } from "@/components/admin/orders";

export const metadata: Metadata = { title: "Venda" };

export default async function SalePage({ params }: PageProps<"/admin/vendas/[id]">) {
  const { id } = await params;
  return <OrderDetail id={id} />;
}
