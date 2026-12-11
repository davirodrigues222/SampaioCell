/** Sugestões de modelo na Nova OS: os já atendidos na loja primeiro, depois os populares. */

export const brands = ["Samsung", "Apple", "Motorola", "Xiaomi", "Realme", "LG", "Outra"];

const popular: Record<string, string[]> = {
  Apple: [
    "iPhone 7", "iPhone 7 Plus", "iPhone 8", "iPhone 8 Plus", "iPhone SE (2020)", "iPhone SE (2022)", "iPhone X", "iPhone XR", "iPhone XS",
    "iPhone XS Max", "iPhone 11", "iPhone 11 Pro", "iPhone 11 Pro Max", "iPhone 12", "iPhone 12 Mini", "iPhone 12 Pro", "iPhone 12 Pro Max",
    "iPhone 13", "iPhone 13 Mini", "iPhone 13 Pro", "iPhone 13 Pro Max", "iPhone 14", "iPhone 14 Plus", "iPhone 14 Pro", "iPhone 14 Pro Max",
    "iPhone 15", "iPhone 15 Plus", "iPhone 15 Pro", "iPhone 15 Pro Max", "iPhone 16", "iPhone 16e", "iPhone 16 Plus", "iPhone 16 Pro",
    "iPhone 16 Pro Max", "iPhone 17", "iPhone Air", "iPhone 17 Pro", "iPhone 17 Pro Max", "iPad 9ª geração", "iPad 10ª geração", "iPad Air",
  ],
  Samsung: [
    "Galaxy A03", "Galaxy A04", "Galaxy A05", "Galaxy A06", "Galaxy A12", "Galaxy A13", "Galaxy A14", "Galaxy A15", "Galaxy A16", "Galaxy A22",
    "Galaxy A23", "Galaxy A24", "Galaxy A25", "Galaxy A26", "Galaxy A32", "Galaxy A33", "Galaxy A34", "Galaxy A35", "Galaxy A36", "Galaxy A52",
    "Galaxy A53", "Galaxy A54", "Galaxy A55", "Galaxy A56", "Galaxy M14", "Galaxy M15", "Galaxy M34", "Galaxy M54", "Galaxy S20", "Galaxy S20 FE",
    "Galaxy S21", "Galaxy S21 FE", "Galaxy S22", "Galaxy S22 Ultra", "Galaxy S23", "Galaxy S23 FE", "Galaxy S23 Ultra", "Galaxy S24",
    "Galaxy S24 FE", "Galaxy S24 Ultra", "Galaxy S25", "Galaxy S25 Ultra", "Galaxy Tab A7", "Galaxy Tab A8", "Galaxy Tab A9", "Galaxy Tab S6 Lite",
  ],
  Motorola: [
    "Moto E13", "Moto E22", "Moto E32", "Moto G04", "Moto G05", "Moto G13", "Moto G14", "Moto G15", "Moto G22", "Moto G23", "Moto G24", "Moto G32",
    "Moto G34", "Moto G35", "Moto G42", "Moto G52", "Moto G53", "Moto G54", "Moto G55", "Moto G62", "Moto G73", "Moto G84", "Moto G85",
    "Moto Edge 30", "Moto Edge 40", "Moto Edge 50",
  ],
  Xiaomi: [
    "Redmi 9A", "Redmi 9C", "Redmi 10", "Redmi 10C", "Redmi 12", "Redmi 12C", "Redmi 13", "Redmi 13C", "Redmi 14C", "Redmi Note 10", "Redmi Note 11",
    "Redmi Note 12", "Redmi Note 13", "Redmi Note 13 Pro", "Redmi Note 14", "Redmi Note 14 Pro", "POCO X5", "POCO X5 Pro", "POCO X6", "POCO X6 Pro",
    "POCO X7", "POCO M6 Pro", "POCO F5",
  ],
  Realme: ["C51", "C53", "C55", "C61", "Realme 11", "Realme 12"],
  LG: ["K41S", "K62"],
  Outra: ["Infinix Hot 30", "Infinix Hot 40", "Infinix Smart 8", "Asus Zenfone 9"],
};

export type DeviceModel = { brand: string; model: string };

/** Minúsculas e sem acento, para comparar. */
export const normalize = (t: string) =>
  t
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();

/** Todas as palavras digitadas precisam aparecer ("15 pro" encontra "iPhone 15 Pro"). */
export function suggestModels(text: string, fromShop: DeviceModel[], limit = 8): (DeviceModel & { fromShop: boolean })[] {
  const search = normalize(text);
  if (!search) return [];
  const words = search.split(/\s+/);
  const seen = new Set<string>();
  const all: (DeviceModel & { fromShop: boolean })[] = [];
  const add = (d: DeviceModel, shop: boolean) => {
    const key = normalize(`${d.brand} ${d.model}`);
    if (!d.model.trim() || seen.has(key)) return;
    seen.add(key);
    all.push({ brand: d.brand, model: d.model.trim(), fromShop: shop });
  };
  fromShop.forEach((d) => add(d, true));
  Object.entries(popular).forEach(([brand, models]) => models.forEach((model) => add({ brand, model }, false)));

  return all
    .filter((d) => {
      const target = normalize(`${d.brand} ${d.model}`);
      return words.every((w) => target.includes(w)) && normalize(d.model) !== search;
    })
    .sort((a, b) => {
      if (a.fromShop !== b.fromShop) return a.fromShop ? -1 : 1;
      const starts = (d: DeviceModel) => (normalize(d.model).startsWith(search) ? 0 : 1);
      return starts(a) - starts(b) || a.model.length - b.model.length;
    })
    .slice(0, limit);
}
