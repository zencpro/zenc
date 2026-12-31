import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, X } from "lucide-react-native";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Modal, Pressable, ScrollView, Text, View } from "react-native";

import { ErrorRetry } from "../../src/components/domain/ErrorRetry";
import { ConfirmDialog } from "../../src/components/domain/ConfirmDialog";
import { EmptyState } from "../../src/components/domain/EmptyState";
import { ScreenHeader } from "../../src/components/domain/ScreenHeader";
import { SkeletonBlock } from "../../src/components/domain/SkeletonLoader";
import { Toast } from "../../src/components/domain/Toast";
import { Button } from "../../src/components/ui/Button";
import { Card } from "../../src/components/ui/Card";
import { Input } from "../../src/components/ui/Input";
import { Screen } from "../../src/components/ui/Screen";
import {
  createServiceCategory,
  deleteServiceCategory,
  renameServiceCategory,
  reorderServiceCategories,
  type ServiceCategory,
} from "../../src/features/services/categories";
import { useServiceCategories } from "../../src/features/services/use-service-categories";
import { useOwnerShopId } from "../../src/features/shops/use-owner-shop-id";
import { errorMessage } from "../../src/i18n/errors";
import { useColors } from "../../src/lib/design/theme/ThemeProvider";
import { useBack } from "../../src/lib/navigation/use-back";
import { useFreshOnFocus } from "../../src/lib/navigation/use-fresh-on-focus";
import { useSupabaseSession } from "../../src/providers/AppProviders";

// A hidden tab stays mounted: start over (empty field, no open window) every time it is focused again.
export default function ServiceCategoriesScreen() {
  const { generation } = useFreshOnFocus();

  return <Categories key={generation} />;
}

function Categories() {
  const { t } = useTranslation();
  const back = useBack();
  const colors = useColors();
  const { supabase } = useSupabaseSession();
  const shop = useOwnerShopId();
  const shopId = shop.data ?? null;
  const categories = useServiceCategories(shopId);
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [removing, setRemoving] = useState<ServiceCategory | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const change = useMutation({
    mutationFn: (job: () => Promise<unknown>) => job(),
    onError: (error) =>
      setProblem(
        (error as { code?: string }).code === "23505" ? t("owner.categories.nameTaken") : errorMessage(error, t, t("owner.categories.saveError")),
      ),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["service-categories"] }),
  });
  const run = (job: () => Promise<unknown>, done?: () => void, settled?: () => void) => {
    setProblem(null);
    change.mutate(job, { onSettled: settled, onSuccess: done });
  };
  const list = categories.data ?? [];
  const ids = list.map((category) => category.id);
  // What deleting does: every service of the category loses it, and only those with no other one end up in "Outros".
  const losing = removing?.serviceIds ?? [];
  const toOther = losing.filter((serviceId) => !list.some((other) => other.id !== removing?.id && other.serviceIds.includes(serviceId))).length;
  const deleteBody = [t("owner.categories.deleteBody", { count: losing.length }), losing.length > 0 ? t("owner.categories.deleteToOther", { count: toOther }) : ""].filter(Boolean).join(" ");
  const move = (index: number, step: -1 | 1) => {
    const next = [...ids];
    [next[index], next[index + step]] = [next[index + step], next[index]];
    run(() => reorderServiceCategories(supabase, shopId ?? "", next));
  };
  const closeRename = () => {
    setRenaming(null);
    setProblem(null);
  };
  const loadError = shop.error ?? categories.error;
  const arrow = (index: number, step: -1 | 1, category: ServiceCategory) => {
    const Icon = step < 0 ? ArrowUp : ArrowDown;

    return (
      <Pressable
        accessibilityLabel={t(step < 0 ? "owner.categories.up" : "owner.categories.down", { name: category.name })}
        accessibilityRole="button"
        className="h-11 w-11 items-center justify-center"
        disabled={change.isPending}
        onPress={() => move(index, step)}
        testID={`category-${step < 0 ? "up" : "down"}-${category.id}`}
      >
        <Icon color={colors.ink} size={20} />
      </Pressable>
    );
  };

  return (
    <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
      <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 96 }} keyboardShouldPersistTaps="handled">
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader backLabel={t("common.back")} onBack={back} title={t("owner.categories.title")} />
            {shop.isLoading || categories.isLoading ? <SkeletonBlock height={96} width={320} /> : null}
            {loadError ? <ErrorRetry message={errorMessage(loadError, t, t("owner.services.loadError"))} testID="service-categories-retry" /> : null}
            {shop.data === null ? <EmptyState title={t("common.noShop")} /> : null}

            <View className="gap-2">
              <Input label={t("owner.categories.name")} maxLength={40} onChangeText={setName} placeholder={t("examples.categoryName")} testID="category-new-name" value={name} />
              <Button
                disabled={!shopId || !name.trim() || change.isPending}
                label={t("owner.categories.add")}
                onPress={() =>
                  run(
                    () => createServiceCategory(supabase, { name, position: Math.max(0, ...list.map((c) => c.position)) + 1, shopId: shopId ?? "" }),
                    () => { setName(""); setToast(t("owner.categories.added")); },
                  )
                }
                testID="category-add"
              />
              {problem && !renaming ? <Text accessibilityRole="alert" className="text-sm font-sans text-danger-500">{problem}</Text> : null}
            </View>

            {categories.data && list.length === 0 ? <Text className="text-sm font-sans text-neutral-600">{t("owner.categories.empty")}</Text> : null}
            {list.map((category, index) => (
              <Card key={category.id} testID={`category-row-${category.id}`} variant="outlined">
                <View className="gap-2">
                  <View className="flex-row items-center gap-2">
                    <View className="flex-1 gap-1">
                      <Text className="text-base font-sans-semibold text-ink">{category.name}</Text>
                      <Text className="text-sm font-sans text-neutral-600">{t("owner.categories.count", { count: category.serviceIds.length })}</Text>
                    </View>
                    {index > 0 ? arrow(index, -1, category) : null}
                    {index < list.length - 1 ? arrow(index, 1, category) : null}
                  </View>
                  <View className="flex-row gap-2">
                    <Button label={t("owner.categories.rename")} lock={false} onPress={() => { setProblem(null); setRenaming({ id: category.id, name: category.name }); }} size="sm" testID={`category-rename-${category.id}`} variant="outline" />
                    <Button label={t("owner.categories.remove")} onPress={() => setRemoving(category)} size="sm" testID={`category-delete-${category.id}`} variant="ghost" />
                  </View>
                </View>
              </Card>
            ))}
            <Toast message={toast ?? ""} onDismiss={() => setToast(null)} variant="success" visible={toast !== null} />
          </View>
        </View>
      </ScrollView>

      {renaming ? (
        <Modal animationType="fade" onRequestClose={closeRename} transparent visible>
          <Pressable className="flex-1 items-center justify-center bg-black/40 p-5" onPress={closeRename} testID="category-rename-backdrop">
            <Pressable className="w-full max-w-[420px] gap-3 rounded-2xl bg-surface p-5" onPress={() => undefined} testID="category-rename">
              <View className="flex-row items-start justify-between gap-2">
                <Text accessibilityRole="header" className="flex-1 text-xl font-display-semibold text-ink">{t("owner.categories.rename")}</Text>
                <Pressable accessibilityLabel={t("agendaCard.close")} accessibilityRole="button" className="h-11 w-11 items-center justify-center" hitSlop={8} onPress={closeRename} testID="category-rename-close">
                  <X color={colors.ink} size={22} />
                </Pressable>
              </View>
              <Input label={t("owner.categories.name")} maxLength={40} onChangeText={(value) => setRenaming({ id: renaming.id, name: value })} placeholder={t("examples.categoryName")} testID="category-rename-name" value={renaming.name} />
              {problem ? <Text accessibilityRole="alert" className="text-sm font-sans text-danger-500">{problem}</Text> : null}
              <Button
                disabled={!renaming.name.trim() || change.isPending}
                label={t("owner.categories.save")}
                onPress={() => run(() => renameServiceCategory(supabase, renaming.id, renaming.name), () => { closeRename(); setToast(t("owner.categories.renamed")); })}
                testID="category-rename-save"
              />
            </Pressable>
          </Pressable>
        </Modal>
      ) : null}

      <ConfirmDialog
        body={deleteBody}
        busy={change.isPending}
        cancelLabel={t("common.cancel")}
        confirmLabel={t("owner.categories.remove")}
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          const id = removing?.id ?? "";
          run(
            () => deleteServiceCategory(supabase, id),
            () => setToast(t("owner.categories.deleted")),
            () => setRemoving(null),
          );
        }}
        title={t("owner.categories.deleteTitle", { name: removing?.name ?? "" })}
        visible={Boolean(removing)}
      />
    </Screen>
  );
}
