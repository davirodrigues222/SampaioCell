import type { Metadata } from "next";
import { SettingsPage } from "@/components/admin/settings";

export const metadata: Metadata = { title: "Configurações da assistência" };

export default function ServiceSettingsRoute() {
  return <SettingsPage area="assistencia" />;
}
