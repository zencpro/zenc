import type { SupabaseClient } from "@supabase/supabase-js";

export type ServiceCategory = { id: string; name: string; position: number; serviceIds: string[] };

type Client = Pick<SupabaseClient, "from">;
type Row = { id: string; name: string; position: number; service_category_links: { service_id: string }[] | null };

// Errors go up as they are: the screens read `code === "23505"` for a name that is taken.
export async function listServiceCategories(supabase: Client, shopId: string): Promise<ServiceCategory[]> {
  const { data, error } = await supabase
    .from("service_categories")
    .select("id, name, position, service_category_links(service_id)")
    .eq("shop_id", shopId)
    .order("position")
    .order("name")
    // Booking waits for this read, and supabase-js would spend seconds retrying it on its own. React Query still retries.
    .retry(false);
  if (error) throw error;

  return ((data ?? []) as unknown as Row[]).map((row) => ({
    id: row.id,
    name: row.name,
    position: row.position,
    serviceIds: (row.service_category_links ?? []).map((link) => link.service_id),
  }));
}

export async function createServiceCategory(supabase: Client, input: { name: string; position: number; shopId: string }) {
  const { data, error } = await supabase
    .from("service_categories")
    .insert({ name: input.name.trim(), position: input.position, shop_id: input.shopId })
    .select("id")
    .single();
  if (error) throw error;

  return (data as { id: string }).id;
}

export async function renameServiceCategory(supabase: Client, id: string, name: string) {
  const { error } = await supabase.from("service_categories").update({ name: name.trim() }).eq("id", id);
  if (error) throw error;
}

export async function deleteServiceCategory(supabase: Client, id: string) {
  const { error } = await supabase.from("service_categories").delete().eq("id", id);
  if (error) throw error;
}

export async function setServiceCategories(supabase: Pick<SupabaseClient, "rpc">, serviceId: string, categoryIds: string[]) {
  const { error } = await supabase.rpc("set_service_categories", { category_ids: categoryIds, target_service_id: serviceId });
  if (error) throw error;
}

export async function reorderServiceCategories(supabase: Pick<SupabaseClient, "rpc">, shopId: string, ids: string[]) {
  const { error } = await supabase.rpc("reorder_service_categories", { ordered_ids: ids, target_shop_id: shopId });
  if (error) throw error;
}
