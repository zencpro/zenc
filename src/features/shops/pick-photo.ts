import * as ImageManipulator from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { Platform } from "react-native";

import { AVATAR_MAX_BYTES, base64ToArrayBuffer, validateAvatar } from "../account/avatar";
import { centerCrop } from "./shop-photos";

// For the cover: opens the system picker and answers one small JPEG per width, centre-cropped to the ratio. null: the owner cancelled.
// The bytes come from the manipulator: fetch().arrayBuffer() returns broken data on React Native.
export async function pickShopPhoto(ratio: number, widths: number[]): Promise<ArrayBuffer[] | "invalid" | null> {
  // The system editor on iOS only crops squares (`aspect` is Android only): there the wide cover goes unedited, and the crop below frames it.
  const picked = await ImagePicker.launchImageLibraryAsync({ allowsEditing: Platform.OS === "android", aspect: [16, 9], mediaTypes: ["images"] });

  if (picked.canceled) return null;

  const { height, uri, width } = picked.assets[0];
  const crop = centerCrop(width, height, ratio);
  const files: ArrayBuffer[] = [];

  for (const target of widths) {
    const small = await ImageManipulator.manipulateAsync(uri, [{ crop }, { resize: { width: target } }], { base64: true, compress: 0.8, format: ImageManipulator.SaveFormat.JPEG });
    const data = base64ToArrayBuffer(small.base64 ?? "");

    // Same limits as the avatar (and the bucket): an empty or oversized file is refused before the upload.
    if (validateAvatar({ size: data.byteLength, type: "image/jpeg" })) return "invalid";
    files.push(data);
  }

  return files;
}

const LOGO_MAX_SIDE = 1024;
const LOGO_MIN_SIDE = 64;

// The logo is kept for later use exactly as it is: no editor and no crop, its own proportions, never enlarged, and a PNG so a transparent
// background stays transparent. PNG has no quality setting, so one over the bucket's limit is made smaller until it fits.
export async function pickShopLogo(): Promise<ArrayBuffer | "invalid" | null> {
  const picked = await ImagePicker.launchImageLibraryAsync({ allowsEditing: false, mediaTypes: ["images"] });

  if (picked.canceled) return null;

  const { height, uri, width } = picked.assets[0];
  const longest = Math.max(width, height);

  for (let side = Math.min(longest, LOGO_MAX_SIDE); side >= Math.min(longest, LOGO_MIN_SIDE); side = Math.floor(side * 0.75)) {
    const actions = side < longest ? [{ resize: width >= height ? { width: side } : { height: side } }] : [];
    const image = await ImageManipulator.manipulateAsync(uri, actions, { base64: true, format: ImageManipulator.SaveFormat.PNG });
    const data = base64ToArrayBuffer(image.base64 ?? "");

    if (data.byteLength === 0) return "invalid";
    if (data.byteLength <= AVATAR_MAX_BYTES) return data;
  }

  return "invalid";
}
