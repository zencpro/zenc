import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { EmptyState } from "../../../components/domain/EmptyState";
import { Button } from "../../../components/ui/Button";
import { useSupabaseSession } from "../../../providers/AppProviders";
import { findCustomersByName, listOwnerCustomers, ownerFindOrCreateCustomer } from "../../customers/api";
import type { NewCustomer } from "../../customers/NewCustomerForm";
import { listOwnerProfessionals } from "../../professionals/api";
import type { OwnerProfessional } from "../../professionals/types";
import { listOwnerProfessionalServices, listOwnerServices } from "../../services/api";
import { useServiceCategories } from "../../services/use-service-categories";
import { useOwnerShopId } from "../../shops/use-owner-shop-id";
import { bookOwnerAppointment } from "../owner-api";
import type { StaffBookingAdapter, StaffBookingOption } from "./types";

const EXTRA_KEYS = [["owner-customers"]] as const;

export function useOwnerBookingAdapter(customerId: string | null): StaffBookingAdapter {
  const { t } = useTranslation();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { supabase } = useSupabaseSession();
  const shop = useOwnerShopId();
  const shopId = shop.data ?? null;
  const categories = useServiceCategories(shopId);
  const [lockedPreset, setLockedPreset] = useState<{ fullName: string; id: string } | null>(null);

  // Key stays ["owner-appointment-form", shopId] so ContactLookupResult CUSTOMER_LISTS stays valid.
  const catalog = useQuery({
    enabled: shopId !== null,
    queryFn: async () => {
      const id = shopId ?? "";
      const [professionals, professionalServices, customers, services] = await Promise.all([
        listOwnerProfessionals(supabase, id),
        listOwnerProfessionalServices(supabase, id),
        listOwnerCustomers(supabase, id),
        listOwnerServices(supabase, id),
      ]);

      return {
        customers: customers.filter((customer) => customer.active && !customer.anonymizedAt),
        professionals: professionals.filter((professional: OwnerProfessional) => professional.active),
        professionalServices: professionalServices.filter((item) => item.active),
        services: services.filter((service) => service.active),
      };
    },
    queryKey: ["owner-appointment-form", shopId],
  });

  const choices = useMemo<StaffBookingOption[]>(() => {
    const data = catalog.data;
    if (!data) return [];

    return data.professionalServices.flatMap((ps) => {
      const professional = data.professionals.find((item: OwnerProfessional) => item.id === ps.professionalId);
      const service = data.services.find((item) => item.id === ps.serviceId);
      if (!professional || !service) return [];
      const basePriceOnRequest = Boolean(service.priceOnRequest) || service.priceCents === null;
      const effectivePrice = basePriceOnRequest ? null : ps.priceOverrideCents ?? service.priceCents;

      return [{
        baseDurationMinutes: service.durationMinutes,
        basePriceCents: basePriceOnRequest ? null : service.priceCents,
        basePriceOnRequest,
        durationMinutes: ps.durationOverrideMinutes ?? service.durationMinutes,
        priceCents: effectivePrice,
        priceOnRequest: basePriceOnRequest || effectivePrice === null,
        professionalId: professional.id,
        professionalName: professional.name,
        professionalServiceId: ps.id,
        serviceId: service.id,
        serviceName: service.name,
      }];
    });
  }, [catalog.data]);

  const foundPreset = customerId ? catalog.data?.customers.find((customer) => customer.id === customerId) ?? null : null;
  useEffect(() => {
    if (!lockedPreset && foundPreset) setLockedPreset({ fullName: foundPreset.fullName, id: foundPreset.id });
  }, [foundPreset, lockedPreset]);
  const preset = lockedPreset ?? (foundPreset ? { fullName: foundPreset.fullName, id: foundPreset.id } : null);
  const noProfessionals = catalog.data !== undefined && catalog.data.professionals.length === 0;
  const emptyState = catalog.data !== undefined && choices.length === 0 ? (
    <>
      <EmptyState title={t(noProfessionals ? "staffBook.noProfessionals" : "staffBook.noServicesOwner")} />
      <Button
        label={t(noProfessionals ? "staffBook.addProfessionals" : "staffBook.assignServices")}
        onPress={() => router.push("/professionals")}
        testID="owner-assign-services"
      />
    </>
  ) : null;

  return {
    agendaPath: "/agenda",
    book: (input) => bookOwnerAppointment(supabase, input),
    categories: categories.data ?? [],
    choices,
    createCustomer: async (input: NewCustomer) => {
      const created = await ownerFindOrCreateCustomer(supabase, { ...input, shopId: shopId ?? "" });

      void queryClient.invalidateQueries({ queryKey: ["owner-customers"] });
      await catalog.refetch();

      return { id: created.id, name: created.fullName };
    },
    emptyState,
    extraInvalidationKeys: EXTRA_KEYS,
    findCustomersByName: (name) => findCustomersByName(supabase, name),
    hasProfessionalStep: true,
    isLoading: shop.isLoading || catalog.isLoading,
    loadError: shop.error ?? catalog.error,
    loadingCategories: categories.pending,
    noShop: shop.data === null && !shop.error,
    onRetry: () => {
      if (shop.error) void shop.refetch();
      if (catalog.error) void catalog.refetch();
    },
    presetCustomer: {
      customer: preset,
      error: shop.error ?? catalog.error,
      isLoading: shop.isLoading || catalog.isLoading,
      notFound: Boolean(customerId) && shop.data !== null && Boolean(catalog.data) && !preset,
    },
    shopId: shopId ?? undefined,
    testPrefix: "owner",
  };
}
