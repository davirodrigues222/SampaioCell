const TZ = "America/Fortaleza";

const dateFmt = new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric" });
const shortFmt = new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, day: "2-digit", month: "short" });
const timeFmt = new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const keyFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const monthFmt = new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, month: "long", year: "numeric" });

export const formatDate = (iso: string) => dateFmt.format(new Date(iso));
/** "09 dez" */
export const formatShortDate = (iso: string) => {
  const parts = shortFmt.formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("day")} ${get("month").replace(".", "")}`;
};
export const formatTime = (iso: string) => timeFmt.format(new Date(iso));
export const formatDateTime = (iso: string) => `${formatDate(iso)} às ${formatTime(iso)}`;

/** "2026-12-09" no fuso de Fortaleza — para agrupar por dia. */
export const dayKey = (iso: string | Date) => keyFmt.format(typeof iso === "string" ? new Date(iso) : iso);
/** "2026-12" — para agrupar por mês. */
export const monthKey = (iso: string | Date) => dayKey(iso).slice(0, 7);

export function formatMonth(key: string) {
  const [y, m] = key.split("-").map(Number);
  const label = monthFmt.format(new Date(Date.UTC(y, m - 1, 15, 12)));
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/** "agora", "há 15 min", "há 3 h", "ontem", "há 4 dias", depois a data. */
export function formatRelative(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.round(diff / 60000);
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (dayKey(iso) === dayKey(new Date())) return `há ${h} h`;
  const days = Math.round(diff / 86400000);
  if (days <= 1) return "ontem";
  if (days < 7) return `há ${days} dias`;
  return formatDate(iso);
}

/** Mantém só os dígitos do telefone e monta o link do WhatsApp do cliente. */
export function customerWhatsapp(phone: string, message?: string) {
  const digits = phone.replace(/\D/g, "");
  const full = digits.startsWith("55") ? digits : `55${digits}`;
  return `https://wa.me/${full}${message ? `?text=${encodeURIComponent(message)}` : ""}`;
}
