import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site-url";

// O painel e a sacola já saem do Google pelo "noindex" das próprias páginas; bloqueá-los aqui
// impediria o Google de ler esse aviso.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/" },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
