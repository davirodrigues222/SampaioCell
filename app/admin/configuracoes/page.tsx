import type { Metadata } from "next";
import { SettingsPage } from "@/components/admin/settings";

export const metadata: Metadata = { title: "Configurações" };

export default function SettingsRoute() {
  return <SettingsPage area="loja" />;
}
