import * as ImageManipulator from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { Platform } from "react-native";

import { base64ToArrayBuffer, validateAvatar } from "../account/avatar";
import { centerCrop } from "./shop-photos";

// Opens the system picker and answers one small JPEG per width, centre-cropped to the ratio. null: the owner cancelled.
// The bytes come from the manipulator: fetch().arrayBuffer() returns broken data on React Native.
export async function pickShopPhoto(ratio: number, widths: number[]): Promise<ArrayBuffer[] | "invalid" | null> {
  // The system editor on iOS only crops squares (`aspect` is Android only): there the wide cover goes unedited, and the crop below frames it.
  const picked = await ImagePicker.launchImageLibraryAsync({ allowsEditing: ratio === 1 || Platform.OS === "android", aspect: ratio === 1 ? [1, 1] : [16, 9], mediaTypes: ["images"] });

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
