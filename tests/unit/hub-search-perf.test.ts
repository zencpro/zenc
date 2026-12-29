import { SHOP_CATEGORIES } from "../../src/features/directory/categories";
import { buildSearchIndex, searchShops } from "../../src/features/hub/search";
import type { HubShop } from "../../src/features/hub/types";

const DISTRICTS = ["Boa Viagem", "Casa Forte", "Candeias", "Pina", "Espinheiro", "Graças", "Várzea", "Tamarineira"];
const CITIES = ["Recife", "Jaboatão", "Olinda", "Paulista"];
const SERVICE_WORDS = [
  "Corte", "Barba", "Escova", "Progressiva", "Manicure", "Pedicure", "Alongamento",
  "Maquiagem", "Limpeza", "Massagem", "Hidratação", "Coloração", "Trança", "Depilação",
];

function mulberry32(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function generateFixture(): { serviceCount: number; shops: HubShop[] } {
  const rand = mulberry32(20261222);
  const shops: HubShop[] = [];
  let serviceCount = 0;

  for (let i = 0; i < 300; i += 1) {
    // 100 shops get 34 services, 200 get 33 => exactly 10,000 services.
    const count = i < 100 ? 34 : 33;
    const services = Array.from({ length: count }, (_, j) => {
      const word = SERVICE_WORDS[(i + j) % SERVICE_WORDS.length];
      serviceCount += 1;
      return {
        from: j % 4 === 0,
        id: `svc-${i}-${j}`,
        name: `${word} estilo ${j + 1}`,
        priceCents: 3000 + Math.floor(rand() * 200) * 100,
        priceOnRequest: j % 15 === 0,
      };
    });
    const catA = SHOP_CATEGORIES[i % SHOP_CATEGORIES.length].key;
    const catB = SHOP_CATEGORIES[(i + 2) % SHOP_CATEGORIES.length].key;

    shops.push({
      categories: catA === catB ? [catA] : [catA, catB],
      city: CITIES[i % CITIES.length],
      district: DISTRICTS[i % DISTRICTS.length],
      id: `shop-${i}`,
      name: `Estabelecimento ${i + 1}`,
      services,
      slug: `shop-${i}`,
      state: "PE",
      thumbPath: `shop-${i}/cover-thumb.jpg`,
    });
  }

  return { serviceCount, shops };
}

describe("hub search performance budget (300 shops, 10,000 services)", () => {
  const { serviceCount, shops } = generateFixture();
  const categories = SHOP_CATEGORIES.map((c) => ({ key: c.key, label: c.key, terms: c.terms }));
  const index = buildSearchIndex(shops, categories);

  it("fixture has 300 shops and 10,000 services", () => {
    expect(shops).toHaveLength(300);
    expect(serviceCount).toBe(10_000);
  });

  it.each([
    ["corte"],
    ["prog"],
    ["unha em boa viagem"],
    ["progresiva"],
    ["prgoresiva"],
    ["zzzznonexistent"],
    ["em de da do"],
  ])("answers '%s' in under 16 ms", (query) => {
    // Warm up JIT once.
    searchShops(index, query);

    // The best of five: a slow CI machine or a garbage collection pause must not fail one keystroke's budget.
    let elapsedMs = Infinity;
    for (let run = 0; run < 5; run += 1) {
      const start = performance.now();
      searchShops(index, query);
      elapsedMs = Math.min(elapsedMs, performance.now() - start);
    }

    expect(elapsedMs).toBeLessThan(16);
  });
});
