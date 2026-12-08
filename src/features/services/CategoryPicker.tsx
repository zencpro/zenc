import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, X } from "lucide-react-native";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Modal, Pressable, ScrollView, Text, View } from "react-native";

import { RadioBlock } from "../../components/domain/RadioBlock";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { errorMessage } from "../../i18n/errors";
import { useColors } from "../../lib/design/theme/ThemeProvider";
import { useSupabaseSession } from "../../providers/AppProviders";
import { createServiceCategory } from "./categories";
import { useServiceCategories } from "./use-service-categories";

// The service form's category field: it opens a floating window to tick any number of them, or create one on the spot.
export function CategoryPicker({ onChange, saveLabel, shopId, value }: { onChange: (ids: string[]) => void; saveLabel: string; shopId: string; value: string[] }) {
  const { t } = useTranslation();
  const colors = useColors();
  const { supabase } = useSupabaseSession();
  const queryClient = useQueryClient();
  const categories = useServiceCategories(shopId);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const list = categories.data ?? [];
  const close = () => {
    setOpen(false);
    setName("");
    setProblem(null);
  };
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((chosen) => chosen !== id) : [...value, id]);
  const create = useMutation({
    mutationFn: () => createServiceCategory(supabase, { name, position: Math.max(0, ...list.map((c) => c.position)) + 1, shopId }),
    onError: (error) =>
      setProblem(
        (error as { code?: string }).code === "23505" ? t("owner.categories.nameTaken") : errorMessage(error, t, t("owner.categories.saveError")),
      ),
    onSuccess: (id) => {
      void queryClient.invalidateQueries({ queryKey: ["service-categories"] });
      onChange([...value, id]);
      setName("");
    },
  });
  const label = t("owner.categories.field");
  const current = list.filter((category) => value.includes(category.id)).map((category) => category.name).join(", ") || t("owner.categories.none");

  return (
    <View className="gap-1">
      <Text className="text-sm font-sans-medium text-neutral-700">{label}</Text>
      <Pressable
        accessibilityLabel={`${label}: ${current}`}
        accessibilityRole="button"
        className="h-input-height flex-row items-center justify-between gap-2 rounded-xl border border-neutral-200 bg-surface px-4"
        onPress={() => setOpen(true)}
        testID="service-category"
      >
        <Text className="flex-1 font-sans text-base text-ink">{current}</Text>
        <ChevronDown color={colors.neutral[500]} size={20} />
      </Pressable>

      {open ? (
        <Modal animationType="fade" onRequestClose={close} transparent visible>
          <Pressable className="flex-1 items-center justify-center bg-black/40 p-5" onPress={close} testID="category-picker-backdrop">
            <Pressable className="max-h-full w-full max-w-[420px] gap-3 rounded-2xl bg-surface p-5" onPress={() => undefined} testID="category-picker">
              <View className="flex-row items-start justify-between gap-2">
                <Text accessibilityRole="header" className="flex-1 text-xl font-display-semibold text-ink">{label}</Text>
                <Pressable accessibilityLabel={t("agendaCard.close")} accessibilityRole="button" className="h-11 w-11 items-center justify-center" hitSlop={8} onPress={close} testID="category-picker-close">
                  <X color={colors.ink} size={22} />
                </Pressable>
              </View>
              <ScrollView className="max-h-[280px]" keyboardShouldPersistTaps="handled">
                {list.length > 0 ? (
                  <RadioBlock
                    items={list.map((category) => ({ key: category.id, label: category.name, onPress: () => toggle(category.id), selected: value.includes(category.id) }))}
                    multiple
                  />
                ) : null}
              </ScrollView>
              <Input label={t("owner.categories.newName")} maxLength={40} onChangeText={setName} placeholder={t("examples.categoryName")} testID="category-picker-new-name" value={name} />
              {problem ? <Text accessibilityRole="alert" className="text-sm font-sans text-danger-500">{problem}</Text> : null}
              <Button disabled={!name.trim() || create.isPending} label={t("owner.categories.create")} onPress={() => { setProblem(null); create.mutate(); }} testID="category-picker-create" variant="outline" />
              <Text className="text-sm font-sans text-neutral-600" testID="category-picker-hint">{t("owner.categories.applyHint", { button: saveLabel })}</Text>
              <Button label={t("owner.categories.done")} onPress={close} testID="category-picker-done" />
            </Pressable>
          </Pressable>
        </Modal>
      ) : null}
    </View>
  );
}
