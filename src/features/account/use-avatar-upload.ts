import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as ImageManipulator from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { useTranslation } from "react-i18next";

import { useSupabaseSession } from "../../providers/AppProviders";
import { uploadMyAvatar } from "./api";
import { AVATAR_BUCKET, base64ToArrayBuffer, validateAvatar } from "./avatar";

export type AvatarUploadOptions = {
  avatarPath: string | null | undefined;
  invalidateKeys?: readonly (readonly string[])[];
  onError: (caught: unknown, fallback: string) => void;
  onInvalid: (message: string) => void;
  onUploaded?: (publicUrl: string) => Promise<void>;
};

export function useAvatarUpload({ avatarPath, invalidateKeys, onError, onInvalid, onUploaded }: AvatarUploadOptions) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { session, supabase } = useSupabaseSession();

  return useMutation({
    mutationFn: async () => {
      // No permission request: the system photo pickers work without one.
      const picked = await ImagePicker.launchImageLibraryAsync({ allowsEditing: true, aspect: [1, 1], mediaTypes: ["images"] });

      if (picked.canceled) return "canceled" as const;

      // Always a small JPEG taken from the manipulator (fetch().arrayBuffer() returns broken data on React Native).
      const small = await ImageManipulator.manipulateAsync(picked.assets[0].uri, [{ resize: { width: 512 } }], {
        base64: true, compress: 0.8, format: ImageManipulator.SaveFormat.JPEG,
      });
      const data = base64ToArrayBuffer(small.base64 ?? "");

      if (validateAvatar({ size: data.byteLength, type: "image/jpeg" })) return "invalid" as const;

      const path = await uploadMyAvatar(supabase, session!.user.id, data, "image/jpeg", avatarPath ?? null);

      if (onUploaded) {
        try {
          const publicUrl = supabase.storage.from(AVATAR_BUCKET).getPublicUrl(path).data.publicUrl;
          await onUploaded(publicUrl);
        } catch (caught) {
          // The new photo is already stored and the old one may be gone, so never keep the stale URL.
          void queryClient.invalidateQueries({ queryKey: ["my-profile"] });
          throw caught;
        }
      }

      return "saved" as const;
    },
    onError: (caught) => onError(caught, t("profile.account.photoError")),
    onSuccess: (result) => {
      if (result === "invalid") onInvalid(t("profile.account.photoInvalid"));
      if (result === "saved") {
        void queryClient.invalidateQueries({ queryKey: ["my-profile"] });
        for (const queryKey of invalidateKeys ?? []) {
          void queryClient.invalidateQueries({ queryKey });
        }
      }
    },
  });
}
