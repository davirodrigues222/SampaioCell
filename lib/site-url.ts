/**
 * Endereço público do site, usado no sitemap, no robots e nos links de compartilhamento.
 * Com domínio próprio: definir NEXT_PUBLIC_SITE_URL na Vercel (ex.: https://sampaiocell.com.br).
 * Sem ele, usa o endereço de produção que a própria Vercel informa.
 */
const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;

export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL || (vercel ? `https://${vercel}` : "http://localhost:3000")
).replace(/\/+$/, "");
