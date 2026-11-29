type T = (key: string, options?: Record<string, unknown>) => string;

// "Válido por 60 dias" / "Sem validade".
export const validityText = (t: T, days: number | null) => (days === null ? t("owner.packages.noValidity") : t("owner.packages.validityDays", { count: days }));

// "faltam 3 serviços" / "nada em aberto".
export const remainingServicesText = (t: T, remaining: number) => (remaining > 0 ? t("packages.remaining", { count: remaining }) : t("packages.nothingLeft"));
