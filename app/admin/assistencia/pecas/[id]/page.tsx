import type { Metadata } from "next";
import { RepairPartDetail } from "@/components/admin/repair-parts";

export const metadata: Metadata = { title: "Peça" };

export default async function RepairPartRoute({ params }: PageProps<"/admin/assistencia/pecas/[id]">) {
  const { id } = await params;
  return <RepairPartDetail id={id} />;
}
