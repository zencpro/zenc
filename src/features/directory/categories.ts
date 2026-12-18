// The fixed Zenc list of business categories (the database check shops_categories_known holds the same keys). Names and helper texts are
// translated (i18n `directory.*`); `terms` are the Portuguese words the hub search will also match.
export const SHOP_CATEGORIES = [
  { key: "barber", terms: ["barbeiro", "corte", "barba"] },
  { key: "salon", terms: ["cabeleireiro", "hair stylist", "coloração", "escova"] },
  { key: "nails", terms: ["manicure", "pedicure", "nail designer", "alongamento"] },
  { key: "lashes", terms: ["lash designer", "designer de sobrancelhas", "extensão"] },
  { key: "makeup", terms: ["maquiador", "make", "noivas"] },
  { key: "braids", terms: ["trancista", "box braids"] },
  { key: "aesthetics", terms: ["esteticista", "limpeza de pele"] },
  { key: "waxing", terms: ["depiladora", "cera", "laser"] },
  { key: "spa", terms: ["massoterapeuta", "relaxamento"] },
] as const;

export type ShopCategoryKey = (typeof SHOP_CATEGORIES)[number]["key"];
