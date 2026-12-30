import { Modal, Pressable, Text, View } from "react-native";

import { Button } from "../ui/Button";

export type ConfirmDialogProps = {
  alternateLabel?: string;
  body: string;
  busy?: boolean;
  cancelLabel: string;
  confirmLabel: string;
  confirmVariant?: "danger" | "dark";
  inline?: boolean;
  onAlternate?: () => void;
  onCancel: () => void;
  onConfirm: () => void;
  title: string;
  visible: boolean;
};

// A small centred confirmation pop-up. Destructive by default; an optional second action covers "choose between two ways" prompts.
export function ConfirmDialog({ alternateLabel, body, busy = false, cancelLabel, confirmLabel, confirmVariant = "danger", inline = false, onAlternate, onCancel, onConfirm, title, visible }: ConfirmDialogProps) {
  if (!visible) return null;

  // Once the action runs, leaving would only hide it: it cannot be dismissed until it ends.
  const dismiss = busy ? () => undefined : onCancel;
  const content = (
    <Pressable
      className={inline ? "absolute inset-0 z-50 items-center justify-center bg-black/40 p-5" : "flex-1 items-center justify-center bg-black/40 p-5"}
      onPress={dismiss}
    >
      <Pressable className="w-full max-w-[360px] gap-3 rounded-2xl bg-surface p-5" onPress={() => undefined} testID="confirm-dialog">
        <Text accessibilityRole="header" className="text-xl font-display-semibold text-ink">{title}</Text>
        <Text className="text-base font-sans text-neutral-700">{body}</Text>
        <View className="gap-2">
          <Button disabled={busy} label={confirmLabel} onPress={onConfirm} testID="confirm-dialog-confirm" variant={confirmVariant} />
          {alternateLabel && onAlternate ? (
            <Button disabled={busy} label={alternateLabel} onPress={onAlternate} testID="confirm-dialog-alternate" variant="outline" />
          ) : null}
          <Button disabled={busy} label={cancelLabel} onPress={onCancel} testID="confirm-dialog-cancel" variant="ghost" />
        </View>
      </Pressable>
    </Pressable>
  );

  if (inline) return content;

  return (
    <Modal animationType="fade" onRequestClose={dismiss} transparent visible>
      {content}
    </Modal>
  );
}
