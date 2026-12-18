import type { SupabaseClient } from "@supabase/supabase-js";

import { toDomainError } from "../../lib/errors/domain-errors";

export const SHOP_PHOTOS_BUCKET = "shop-photos";

export type PhotoKind = "cover" | "cover-thumb" | "logo";
export type PhotoColumn = "cover_path" | "cover_thumb_path" | "logo_path";

// The largest centred rectangle of the ratio (width / height). The web picker ignores `aspect`, so the app crops itself everywhere.
export function centerCrop(width: number, height: number, ratio: number) {
  const cropWidth = Math.min(width, Math.round(height * ratio));
  const cropHeight = Math.min(height, Math.round(width / ratio));

  return { height: cropHeight, originX: Math.round((width - cropWidth) / 2), originY: Math.round((height - cropHeight) / 2), width: cropWidth };
}

// A new name per upload, so no browser or CDN keeps showing the old photo.
// The logo is a PNG (a JPEG would paint its transparent background); the cover and its thumbnail are JPEG.
const photoType = (kind: PhotoKind) => (kind === "logo" ? { extension: "png", mime: "image/png" } : { extension: "jpg", mime: "image/jpeg" });
export const photoPath = (shopId: string, kind: PhotoKind, now = Date.now()) => `${shopId}/${kind}-${now}.${photoType(kind).extension}`;

export const shopPhotoUrl = (supabase: Pick<SupabaseClient, "storage">, path: string | null) =>
  path ? supabase.storage.from(SHOP_PHOTOS_BUCKET).getPublicUrl(path).data.publicUrl : null;

// Uploads the files, points the shop's columns at them, then drops the replaced ones. A failure leaves the previous photo in place.
export async function uploadShopPhoto(
  supabase: Pick<SupabaseClient, "from" | "storage">,
  shopId: string,
  input: { files: Array<{ column: PhotoColumn; data: ArrayBuffer; kind: PhotoKind }>; now?: number; previous: Array<string | null> },
) {
  const bucket = supabase.storage.from(SHOP_PHOTOS_BUCKET);
  const uploaded: string[] = [];
  const columns: Partial<Record<PhotoColumn, string>> = {};

  try {
    for (const file of input.files) {
      const path = photoPath(shopId, file.kind, input.now);
      const { error } = await bucket.upload(path, file.data, { contentType: photoType(file.kind).mime });

      if (error) throw toDomainError({ code: "unknown" });
      uploaded.push(path);
      columns[file.column] = path;
    }
    const { error } = await supabase.from("shops").update(columns).eq("id", shopId);

    if (error) throw toDomainError(error);
  } catch (caught) {
    if (uploaded.length > 0) await bucket.remove(uploaded).catch(() => undefined);
    throw caught;
  }

  const stale = input.previous.filter((path): path is string => Boolean(path));

  if (stale.length > 0) await bucket.remove(stale).catch(() => undefined); // ponytail: an orphaned file if this fails; a cleanup job if it ever matters
}
