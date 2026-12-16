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

/** "2026-12" e 1 → "2027-01". */
export function shiftMonth(key: string, by: number) {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
}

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

/** "2026-12-11" → "11/12/2026" (sem depender de fuso). */
export const formatDay = (day: string) => day.split("-").reverse().join("/");

/** Minutos em texto: 45 → "45 min", 90 → "1 h 30 min", 2880 → "2 dias". */
export function formatDuration(minutes: number) {
  if (minutes % 1440 === 0) return minutes === 1440 ? "1 dia" : `${minutes / 1440} dias`;
  const h = Math.floor(minutes / 60);
  const min = minutes % 60;
  return [h && `${h} h`, min && `${min} min`].filter(Boolean).join(" ");
}

/** Soma dias úteis (segunda a sexta) a um dia "2026-12-11". */
export function addBusinessDays(day: string, count: number) {
  const d = new Date(`${day}T12:00:00Z`);
  for (let left = count; left > 0; ) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (d.getUTCDay() % 6 !== 0) left--;
  }
  return d.toISOString().slice(0, 10);
}

/** "1.234,56" ou "1234.56" → 1234.56. Vazio → undefined; texto inválido → NaN. */
export function parseMoney(text: string): number | undefined {
  const t = text.trim();
  if (!t) return undefined;
  const plain = t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : /^\d+\.\d{1,2}$/.test(t) ? t : t.replace(/\./g, "");
  return /^\d+(\.\d+)?$/.test(plain) ? Math.round(Number(plain) * 100) / 100 : NaN;
}

/** 1234.5 → "1234,50", para preencher um campo. */
export const moneyInput = (v?: number) => (v === undefined ? "" : v.toFixed(2).replace(".", ","));

/** Mantém só os dígitos do telefone e monta o link do WhatsApp do cliente. */
export function customerWhatsapp(phone: string, message?: string) {
  const digits = phone.replace(/\D/g, "");
  const full = digits.startsWith("55") ? digits : `55${digits}`;
  return `https://wa.me/${full}${message ? `?text=${encodeURIComponent(message)}` : ""}`;
}
