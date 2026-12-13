import type { Metadata } from "next";
import { CardMachinePreview } from "@/components/admin/card-machine-preview";

export const metadata: Metadata = { title: "Maquininha (prévia)" };

export default function CardMachinePreviewPage() {
  return <CardMachinePreview />;
}
