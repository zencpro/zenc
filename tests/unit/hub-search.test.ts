import { buildSearchIndex, hasActiveSearchQuery, normalizeText, searchShops } from "../../src/features/hub/search";
import type { HubShop } from "../../src/features/hub/types";

const CATEGORIES = [
  { key: "barber", label: "Barbearia", terms: ["barbeiro", "corte", "barba"] },
  { key: "salon", label: "Salão de beleza", terms: ["cabeleireiro", "hair stylist", "coloração", "escova"] },
  { key: "nails", label: "Unhas", terms: ["manicure", "pedicure", "nail designer", "alongamento"] },
  { key: "makeup", label: "Maquiagem", terms: ["maquiador", "make", "noivas"] },
] as const;

const SHOPS: HubShop[] = [
  {
    categories: ["salon", "makeup"],
    city: "Jaboatão",
    district: "Candeias",
    id: "s1",
    name: "Espaço Marina",
    services: [
      { from: false, id: "sv1", name: "Progressiva", priceCents: 15000, priceOnRequest: false },
      { from: false, id: "sv2", name: "Escova", priceCents: 6000, priceOnRequest: false },
    ],
    slug: "espaco-marina",
    state: "PE",
    thumbPath: "s1/t.jpg",
  },
  {
    categories: ["salon"],
    city: "Recife",
    district: "Várzea",
    id: "s2",
    name: "Bela Vila",
    services: [
      { from: true, id: "sv3", name: "Progressiva sem formol", priceCents: 22000, priceOnRequest: false },
    ],
    slug: "bela-vila",
    state: "PE",
    thumbPath: "s2/t.jpg",
  },
  {
    categories: ["nails"],
    city: "Recife",
    district: "Boa Viagem",
    id: "s3",
    name: "Studio Lua",
    services: [
      { from: false, id: "sv4", name: "Manicure", priceCents: 4000, priceOnRequest: false },
    ],
    slug: "studio-lua",
    state: "PE",
    thumbPath: "s3/t.jpg",
  },
  {
    categories: ["barber"],
    city: "Recife",
    district: "Casa Forte",
    id: "s4",
    name: "Unha",
    services: [
      { from: false, id: "sv5", name: "Corte", priceCents: 5000, priceOnRequest: false },
    ],
    slug: "unha-shop",
    state: "PE",
    thumbPath: "s4/t.jpg",
  },
];

describe("hub search engine", () => {
  const index = buildSearchIndex(SHOPS, [...CATEGORIES]);

  it("normalises case, accents and punctuation", () => {
    expect(normalizeText("  Salão de Beleza!! — São Paulo  ")).toBe("salao de beleza sao paulo");
  });

  it("treats filler-only queries like an empty query", () => {
    expect(hasActiveSearchQuery("")).toBe(false);
    expect(hasActiveSearchQuery("em de da do no na para com e")).toBe(false);
    expect(searchShops(index, "de para com")).toEqual({ categories: [], services: [], shops: [] });
  });

  it("ignores filler words so 'unha em boa viagem' equals 'unha boa viagem'", () => {
    const a = searchShops(index, "unha em boa viagem");
    const b = searchShops(index, "unha boa viagem");

    expect(a.shops.map((m) => m.shop.id)).toEqual(["s3"]);
    expect(b.shops.map((m) => m.shop.id)).toEqual(["s3"]);
  });

  it("matches by synonym and accent-insensitive prefix", () => {
    expect(searchShops(index, "salao").shops.map((m) => m.shop.id)).toEqual(["s1", "s2"]);
    expect(searchShops(index, "manic").shops.map((m) => m.shop.id)).toEqual(["s3"]);
    expect(searchShops(index, "cabeleireiro").shops.map((m) => m.shop.id)).toEqual(["s1", "s2"]);
  });

  it("corrects typos (distance 1 from 4 letters, 2 from 8 letters, transposition counts 1) and sets corrected", () => {
    const result = searchShops(index, "progresiva");
    expect(result.corrected).toBe("progressiva");
    expect(result.shops.map((m) => m.shop.id)).toEqual(["s1", "s2"]);

    // Transposition: "escvoa" -> "escova" (distance 1). Matches both s1 and s2 because "escova" is a salon synonym.
    const transposed = searchShops(index, "escvoa");
    expect(transposed.corrected).toBe("escova");
    expect(transposed.shops.map((m) => m.shop.id)).toEqual(["s1", "s2"]);

    // Distance 2 on length >= 8: "prgoresiva" (transposition + missing s = 2).
    const dist2 = searchShops(index, "prgoresiva");
    expect(dist2.corrected).toBe("progressiva");
    expect(dist2.shops.map((m) => m.shop.id)).toEqual(["s1", "s2"]);

    // Short 3-letter words do NOT fuzzy-match.
    expect(searchShops(index, "unx").shops).toEqual([]);
  });

  it("groups services, categories and shops with matched service metadata", () => {
    const result = searchShops(index, "progressiva");

    expect(result.services).toEqual([
      { key: "progressiva", label: "Progressiva", shopCount: 1 },
      { key: "progressiva sem formol", label: "Progressiva sem formol", shopCount: 1 },
    ]);
    expect(result.categories).toEqual([
      { key: "salon", label: "Salão de beleza", shopCount: 2 },
      { key: "makeup", label: "Maquiagem", shopCount: 1 },
    ]);
    expect(result.shops[0].matchedService?.id).toBe("sv1");
    expect(result.shops[0].matchedLabel).toBe("Progressiva");
  });

  it("ranks exact shop name > category > service > place, typos below exact/prefix, ties keep day order", () => {
    // "unha" matches s4 exact name, s3 category prefix ("unhas").
    expect(searchShops(index, "unha").shops.map((m) => m.shop.id)).toEqual(["s4", "s3"]);

    // Ties keep input (day's shuffled) order: s1 before s2.
    expect(searchShops(index, "salao").shops.map((m) => m.shop.id)).toEqual(["s1", "s2"]);
  });

  it("tolerates a typo while the word is still being typed, from 5 letters on, against the start of the known words", () => {
    for (const typed of ["barge", "bargea", "bargear", "bargeari", "bargearia"]) {
      const result = searchShops(index, typed);
      expect([typed, result.shops.map((m) => m.shop.id)]).toEqual([typed, ["s4"]]);
      expect(result.corrected).toBe("barbearia");
    }
    expect(searchShops(index, "manicr").shops.map((m) => m.shop.id)).toEqual(["s3"]);
    // Four letters are still too few to guess an unfinished word.
    expect(searchShops(index, "barg").shops).toEqual([]);
  });

  it("returns closest known term when there are no results", () => {
    const result = searchShops(index, "progressivazzz");
    expect(result.shops).toEqual([]);
    expect(result.closest).toBe("Progressiva");
  });
});
