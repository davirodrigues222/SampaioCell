import type { Metadata } from "next";
import { OrdersList } from "@/components/admin/orders";

export const metadata: Metadata = { title: "Pedidos" };

export default function OrdersPage() {
  return <OrdersList />;
}
