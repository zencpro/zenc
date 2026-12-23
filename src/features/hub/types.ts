import type { ShopCategoryKey } from "../directory/categories";

export type HubService = {
  from: boolean;
  id: string;
  name: string;
  priceCents: number | null;
  priceOnRequest: boolean;
};

export type HubShop = {
  categories: ShopCategoryKey[];
  city: string | null;
  district: string | null;
  id: string;
  name: string;
  services: HubService[];
  slug: string;
  state: string | null;
  thumbPath: string | null;
};
