import type { Metadata } from "next";
import { EditServiceOrder } from "@/components/admin/service-order-form";

export const metadata: Metadata = { title: "Editar OS" };

export default async function EditServiceOrderPage({ params }: PageProps<"/admin/os/[id]/editar">) {
  const { id } = await params;
  return <EditServiceOrder id={id} />;
}
