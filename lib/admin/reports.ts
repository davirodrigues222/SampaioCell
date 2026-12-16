/** Períodos dos relatórios e exportação para o Excel. */
import { formatDay } from "./format";

export type DayRange = { from: string; to: string };
export type ReportPeriod = { kind: "mes" | "ano"; key: string } | ({ kind: "livre" } & DayRange);

const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const lastOf = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};
const min = (a: string, b: string) => (a < b ? a : b);

/**
 * Dias do período e do anterior, para comparar. Mês ou ano em andamento vai até hoje e
 * compara com os mesmos dias do mês ou ano anterior (senão a comparação seria injusta).
 */
export function reportRanges(p: ReportPeriod, today: string): { current: DayRange; previous: DayRange } {
  if (p.kind === "livre") {
    const days = Math.round((Date.parse(p.to) - Date.parse(p.from)) / 86_400_000) + 1;
    return { current: { from: p.from, to: p.to }, previous: { from: addDays(p.from, -days), to: addDays(p.from, -1) } };
  }
  const month = p.kind === "mes";
  const from = month ? `${p.key}-01` : `${p.key}-01-01`;
  const end = month ? lastOf(p.key) : `${p.key}-12-31`;
  const previousKey = month ? addDays(from, -1).slice(0, 7) : String(Number(p.key) - 1);
  // "2026-12-16" → mesmo dia no mês anterior, ou mesmo dia e mês no ano anterior
  const sameDay = () => {
    const target = month ? previousKey : `${previousKey}-${today.slice(5, 7)}`;
    return min(`${target}-${today.slice(8)}`, lastOf(target));
  };
  return {
    current: { from, to: min(end, today) },
    previous: {
      from: month ? `${previousKey}-01` : `${previousKey}-01-01`,
      to: end > today ? sameDay() : month ? lastOf(previousKey) : `${previousKey}-12-31`,
    },
  };
}

export const rangeLabel = (r: DayRange) => (r.from === r.to ? formatDay(r.from) : `${formatDay(r.from)} a ${formatDay(r.to)}`);

/* ---------- CSV ---------- */

export type CsvCell = string | number | null | undefined;

/** CSV que o Excel em português abre certo: ponto e vírgula, vírgula decimal e acentos. */
export function toCsv(rows: CsvCell[][]) {
  const cell = (v: CsvCell) => {
    if (v === null || v === undefined) return "";
    if (typeof v === "number") return Number.isInteger(v) ? String(v) : v.toFixed(2).replace(".", ",");
    // texto começando com = + - @ viraria fórmula no Excel
    const text = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
    return /[";\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return `﻿${rows.map((r) => r.map(cell).join(";")).join("\r\n")}\r\n`;
}

export function downloadCsv(name: string, rows: CsvCell[][]) {
  const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
