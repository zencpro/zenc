import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text } from "react-native";

import { EmptyState } from "../../../components/domain/EmptyState";
import { DomainError } from "../../../lib/errors/domain-errors";
import { useSupabaseSession } from "../../../providers/AppProviders";
import { getMyClient } from "../../clients/api";
import { findCustomersByName } from "../../customers/api";
import type { NewCustomer } from "../../customers/NewCustomerForm";
import { getMyProfessionalProfile, listMyProfessionalServices } from "../../professionals/api";
import { useServiceCategories } from "../../services/use-service-categories";
import { bookAsProfessional, professionalFindOrCreateCustomer } from "../professional-booking";
import type { StaffBookingAdapter, StaffBookingOption } from "./types";

const EXTRA_KEYS = [["professional-customers"], ["my-clients"]] as const;
const isUnavailable = (error: unknown) =>
  error instanceof DomainError && (error.code === "CUSTOMER_UNAVAILABLE" || error.code === "APPOINTMENT_NOT_FOUND");

export function useProfessionalBookingAdapter(customerId: string | null, fromNewClient = false): StaffBookingAdapter {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { profile, supabase } = useSupabaseSession();
  // Read once on mount only when opened with from=new-client: the name lives in memory (never in URL).
  // After a reload cache is empty, getMyClient refuses non-clients (CUSTOMER_UNAVAILABLE), and Back goes to /clients/new.
  const [cachedName] = useState<string>(() =>
    customerId && fromNewClient ? (queryClient.getQueryData<string>(["picked-customer-name", customerId]) ?? "") : "",
  );
  const professional = useQuery({
    queryFn: () => getMyProfessionalProfile(supabase),
    queryKey: ["my-professional-profile", profile?.userId],
  });
  const services = useQuery({
    queryFn: () => listMyProfessionalServices(supabase),
    queryKey: ["my-professional-services"],
  });
  const categories = useServiceCategories(professional.data?.shopId);
  const client = useQuery({
    enabled: Boolean(customerId) && !cachedName,
    queryFn: () => getMyClient(supabase, customerId ?? ""),
    queryKey: ["my-client", customerId],
  });

  const choices = useMemo<StaffBookingOption[]>(
    () =>
      (services.data ?? [])
        .filter((service) => service.active)
        .map((service) => {
          const priceOnRequest = service.priceCents === null;

          return {
            baseDurationMinutes: service.durationMinutes,
            basePriceCents: service.priceCents,
            basePriceOnRequest: priceOnRequest,
            durationMinutes: service.durationMinutes,
            priceCents: service.priceCents,
            priceOnRequest,
            professionalId: professional.data?.id ?? "",
            professionalName: professional.data?.name ?? "",
            professionalServiceId: service.professionalServiceId,
            serviceId: service.serviceId,
            serviceName: service.serviceName,
          };
        }),
    [professional.data?.id, professional.data?.name, services.data],
  );

  const emptyState = services.data && choices.length === 0 ? (
    <>
      <EmptyState title={t("staffBook.noServicesPro")} />
      <Text className="text-center text-sm font-sans text-neutral-600">{t("staffBook.askForServices")}</Text>
    </>
  ) : null;
  const presetName = cachedName || client.data?.customer.fullName || "";
  const presetError = client.error && !isUnavailable(client.error) ? client.error : null;

  return {
    agendaPath: "/my-agenda",
    book: ({ customerId: id, ...rest }) => bookAsProfessional(supabase, { customer: { id }, ...rest }),
    categories: categories.data ?? [],
    choices,
    createCustomer: async (input: NewCustomer) => {
      const created = await professionalFindOrCreateCustomer(supabase, input);

      void queryClient.invalidateQueries({ queryKey: ["professional-customers"] });

      return { id: created.id, name: created.fullName };
    },
    emptyState,
    extraInvalidationKeys: EXTRA_KEYS,
    findCustomersByName: (name) => findCustomersByName(supabase, name),
    hasProfessionalStep: false,
    isLoading: professional.isLoading || services.isLoading,
    loadError: professional.error ?? services.error,
    loadingCategories: professional.isLoading || categories.pending,
    noShop: false,
    onRetry: () => {
      if (professional.error) void professional.refetch();
      if (services.error) void services.refetch();
      if (presetError) void client.refetch();
    },
    presetCustomer: {
      customer: customerId && presetName ? { fullName: presetName, id: customerId } : null,
      error: presetError,
      isLoading: Boolean(customerId) && !cachedName && client.isLoading,
      notFound: Boolean(customerId) && !cachedName && isUnavailable(client.error),
    },
    shopId: null,
    testPrefix: "professional",
  };
}
