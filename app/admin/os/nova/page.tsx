import type { Metadata } from "next";
import { NewServiceOrder } from "@/components/admin/service-order-form";

export const metadata: Metadata = { title: "Nova OS" };

export default function NewServiceOrderPage() {
  return <NewServiceOrder />;
}
