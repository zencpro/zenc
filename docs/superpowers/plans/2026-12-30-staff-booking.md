# Block 3 Plan — Shared Staff Booking Flow

Date: 2026-12-30 · Spec: `docs/superpowers/specs/2026-12-30-staff-booking-design.md` (Section 0 wins) · Model: `docs/superpowers/plans/2026-12-30-actions-warnings.md`
Scope: One shared `StaffBookingFlow` behind the existing owner and professional routes. **Section 7 (`RescheduleFlow`) is out of this plan** (done by another agent).
Rules: simple English; reuse existing components; strict lint; no new dependency; no customer name, phone or e-mail in a URL; avoid forbidden business nouns in new text; English uses `customer`. Run Jest as `npx jest --maxWorkers=2`.

---

## 0. Orchestrator's rulings (win over everything below)

1. The booked customer is `presets.customerId ?? selectedCustomer?.id`, computed once and used by the booking, the refresh and the summary's name. A preset
   never writes `selectedCustomer`.
2. The two adapters are `.tsx` and draw their empty state with JSX, not `createElement`.
3. A failed refresh never throws away steps already chosen: `adapter.loadError` counts as blocking only while there are no `choices`; with them, the flow
   goes on and the card shows above the step (rule of block 2: what is loaded stays on screen).
4. `useProfessionalBookingAdapter` does not ask for a client that `from=new-client` handed over by name; it asks in every other case, also when the cache holds
   an old name for another opening: read the cache only when `presets.from`... is not needed by the flow, so pass it to the adapter from the route (`fromNewClient`).
5. "Voltar" from the first step after a preset, `from=type` and `from=new-client` keeps working through `parents.ts`, which does not change.
6. Jest: `npx jest --maxWorkers=4`. A test that checks a state after a press waits for it.
7. RescheduleFlow (section 7 of the spec) is already merged in this branch: do not touch it.

## 1. Contracts (Ready to Paste)

### 1.1 `src/features/appointments/staff-book/types.ts`

```ts
import type { ReactNode } from "react";
import type { CustomerNameMatch } from "../../customers/api";
import type { NewCustomer } from "../../customers/NewCustomerForm";
import type { ServiceCategory } from "../../services/categories";

// Shared with app/(customer)/(tabs)/book/review.tsx:38.
export const MAX_BOOKING_NOTES_LENGTH = 500;
export type StaffBookingStep = "customer" | "service" | "professional" | "date" | "time" | "review";
export type StaffBookingView = StaffBookingStep | "category";

export type StaffBookingOption = {
  baseDurationMinutes: number; // Owner service step uses base values; pro equals durationMinutes.
  basePriceCents: number | null;
  basePriceOnRequest: boolean;
  durationMinutes: number;     // Effective duration (with override if set).
  priceCents: number | null;   // Effective price (null when priceOnRequest).
  priceOnRequest: boolean;
  professionalId: string;
  professionalName: string;
  professionalServiceId: string;
  serviceId: string;
  serviceName: string;
};

export type PresetCustomerState = { customer: { fullName: string; id: string } | null; error: unknown; isLoading: boolean; notFound: boolean };
export type StaffBookingTestIDs = {
  assignServices: string; changeTime: string; confirm: string; continueDate: string; continueTime: string;
  error: string; loading: string; notes: string; otherTime: string;
  picker: { add: string; back: string; form: string; list: string; search: string };
  presetNotFound: string; pricePrefix: string; professionals: string; retry: string; services: string; summary: string;
};

export const STAFF_BOOK_TEST_IDS: Record<"owner" | "professional", StaffBookingTestIDs> = {
  owner: {
    assignServices: "owner-assign-services", changeTime: "owner-change-time", confirm: "owner-form-create",
    continueDate: "owner-continue", continueTime: "owner-continue", error: "owner-book-error",
    loading: "appointment-form-loading", notes: "owner-form-notes", otherTime: "owner-other-time",
    picker: { add: "owner-new-customer", back: "owner-new-customer-back", form: "owner-new-customer", list: "owner-customer-list", search: "owner-customer-search" },
    presetNotFound: "appointment-customer-not-found", pricePrefix: "owner-form", professionals: "owner-professional-list",
    retry: "appointment-form-retry", services: "owner-service-list", summary: "owner-summary",
  },
  professional: {
    assignServices: "professional-assign-services", changeTime: "professional-book-change-time", confirm: "professional-book-confirm",
    continueDate: "professional-book-continue-date", continueTime: "professional-book-continue-time", error: "professional-book-error",
    loading: "professional-book-loading", notes: "professional-book-notes", otherTime: "professional-book-other-time",
    picker: { add: "professional-book-new-customer", back: "professional-book-new-customer-back", form: "professional-book", list: "professional-book-customers", search: "professional-book-search" },
    presetNotFound: "professional-book-customer-not-found", pricePrefix: "professional-book", professionals: "professional-book-professionals",
    retry: "professional-book-retry", services: "professional-book-services", summary: "professional-book-summary",
  },
};

export type StaffBookingAdapter = {
  agendaPath: "/agenda" | "/my-agenda";
  book: (input: { agreedPriceCents?: number; customerId: string; durationMinutes?: number | null; notes: string | null; override: boolean; professionalServiceId: string; startsAt: string }) => Promise<unknown>;
  categories: ServiceCategory[]; // Passed by adapter because pro shopId is null for CustomerPicker.
  choices: StaffBookingOption[];
  createCustomer: (input: NewCustomer) => Promise<{ id: string; name: string }>;
  emptyState: ReactNode | null;
  extraInvalidationKeys: readonly (readonly string[])[];
  findCustomersByName: (name: string) => Promise<CustomerNameMatch[]>;
  hasProfessionalStep: boolean;
  isLoading: boolean;
  loadError: unknown;
  loadingCategories: boolean;
  noShop: boolean;
  onRetry: () => void;
  presetCustomer: PresetCustomerState;
  shopId: string | null | undefined;
  testPrefix: "owner" | "professional";
};
```

### 1.2 `src/features/appointments/staff-book/flow.ts`

```ts
import type { StaffBookingStep, StaffBookingView } from "./types";

// No phantom "confirm" step (§0.1 Q1). Category lives inside "service" when categories exist.
export function staffBookSteps({ customerKnown, hasProfessional, slotPreset }: { customerKnown: boolean; hasProfessional: boolean; slotPreset: boolean }): StaffBookingStep[] {
  const all: StaffBookingStep[] = ["customer", "service", "professional", "date", "time", "review"];
  return all.filter((step) => !(customerKnown && step === "customer") && !(!hasProfessional && step === "professional") && !(slotPreset && (step === "date" || step === "time")));
}

export const visibleFlow = (steps: readonly StaffBookingStep[], hasCategories: boolean): StaffBookingView[] =>
  hasCategories ? steps.flatMap((key) => (key === "service" ? (["category", key] as const) : [key])) : [...steps];
```

**Entry-point matrix (all 8 combinations of `hasProfessional`, `customerKnown`, `slotPreset`):**

| `hasProfessional` | `customerKnown` | `slotPreset` | Steps (no categories) | With categories (`+ category`) | Entry point |
| --- | --- | --- | --- | --- | --- |
| `true` (owner) | `false` | `false` | `customer › service › professional › date › time › review` (6) | 7 | `/agenda` › `/book-type`, direct URL |
| `true` (owner) | `true` | `false` | `service › professional › date › time › review` (5) | 6 | `/customer-detail?customerId=` |
| `true` (owner) | `false` | `true` | `customer › service › professional › review` (4) | 5 | Future owner free slot |
| `true` (owner) | `true` | `true` | `service › professional › review` (3) | 4 | Future owner free slot + customer |
| `false` (pro) | `false` | `false` | `customer › service › date › time › review` (5) | 6 | `/my-agenda` › `/professional-book-type` |
| `false` (pro) | `true` | `false` | `service › date › time › review` (4) | 5 | `/clients/[id]`, `/clients/new` (`from=new-client`) |
| `false` (pro) | `false` | `true` | `customer › service › review` (3) | 4 | `/my-agenda` free slot › `/professional-book-type` |
| `false` (pro) | `true` | `true` | `service › review` (2) | 3 | Free slot + known customer |

### 1.3 `src/features/appointments/staff-book/use-owner-booking-adapter.ts`

```ts
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { createElement, Fragment, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { EmptyState } from "../../../components/domain/EmptyState";
import { Button } from "../../../components/ui/Button";
import { useSupabaseSession } from "../../../providers/AppProviders";
import { findCustomersByName, listOwnerCustomers, ownerFindOrCreateCustomer } from "../../customers/api";
import type { NewCustomer } from "../../customers/NewCustomerForm";
import { listOwnerProfessionals } from "../../professionals/api";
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

  // Key stays ["owner-appointment-form", shopId] so ContactLookupResult.tsx:13 CUSTOMER_LISTS stays valid.
  const catalog = useQuery({
    enabled: shopId !== null,
    queryFn: async () => {
      const id = shopId ?? "";
      const [professionals, professionalServices, customers, services] = await Promise.all([
        listOwnerProfessionals(supabase, id), listOwnerProfessionalServices(supabase, id),
        listOwnerCustomers(supabase, id), listOwnerServices(supabase, id),
      ]);
      return {
        customers: customers.filter((c) => c.active && !c.anonymizedAt),
        professionals: professionals.filter((p) => p.active),
        professionalServices: professionalServices.filter((item) => item.active),
        services: services.filter((s) => s.active),
      };
    },
    queryKey: ["owner-appointment-form", shopId],
  });

  const choices = useMemo<StaffBookingOption[]>(() => {
    const data = catalog.data;
    if (!data) return [];
    return data.professionalServices.flatMap((ps) => {
      const professional = data.professionals.find((p) => p.id === ps.professionalId);
      const service = data.services.find((s) => s.id === ps.serviceId);
      if (!professional || !service) return [];
      const basePriceOnRequest = Boolean(service.priceOnRequest) || service.priceCents === null;
      const effectivePrice = basePriceOnRequest ? null : ps.priceOverrideCents ?? service.priceCents;
      return [{
        baseDurationMinutes: service.durationMinutes, basePriceCents: basePriceOnRequest ? null : service.priceCents,
        basePriceOnRequest, durationMinutes: ps.durationOverrideMinutes ?? service.durationMinutes,
        priceCents: effectivePrice, priceOnRequest: basePriceOnRequest || effectivePrice === null,
        professionalId: professional.id, professionalName: professional.name,
        professionalServiceId: ps.id, serviceId: service.id, serviceName: service.name,
      }];
    });
  }, [catalog.data]);

  const foundPreset = customerId ? catalog.data?.customers.find((c) => c.id === customerId) ?? null : null;
  useEffect(() => {
    if (!lockedPreset && foundPreset) setLockedPreset({ fullName: foundPreset.fullName, id: foundPreset.id });
  }, [foundPreset, lockedPreset]);
  const preset = lockedPreset ?? (foundPreset ? { fullName: foundPreset.fullName, id: foundPreset.id } : null);
  const noProfessionals = catalog.data !== undefined && catalog.data.professionals.length === 0;
  const emptyState = catalog.data !== undefined && choices.length === 0
    ? createElement(Fragment, null,
        createElement(EmptyState, { title: t(noProfessionals ? "staffBook.noProfessionals" : "staffBook.noServicesOwner") }),
        createElement(Button, { label: t(noProfessionals ? "staffBook.addProfessionals" : "staffBook.assignServices"), onPress: () => router.push("/professionals"), testID: "owner-assign-services" }))
    : null;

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
    // Blocking: shop + catalog. Step-only: categories.pending (failure only hides category cards).
    isLoading: shop.isLoading || catalog.isLoading,
    loadError: shop.error ?? catalog.error,
    loadingCategories: categories.pending,
    noShop: shop.data === null,
    onRetry: () => { if (shop.error) void shop.refetch(); else void catalog.refetch(); },
    presetCustomer: { customer: preset, error: shop.error ?? catalog.error, isLoading: shop.isLoading || catalog.isLoading, notFound: Boolean(customerId) && shop.data !== null && Boolean(catalog.data) && !preset },
    shopId: shopId ?? undefined,
    testPrefix: "owner",
  };
}
```

### 1.4 `src/features/appointments/staff-book/use-professional-booking-adapter.ts`

```ts
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createElement, Fragment, useMemo, useState } from "react";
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
const isUnavailable = (error: unknown) => error instanceof DomainError && (error.code === "CUSTOMER_UNAVAILABLE" || error.code === "APPOINTMENT_NOT_FOUND");

export function useProfessionalBookingAdapter(customerId: string | null): StaffBookingAdapter {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { profile, supabase } = useSupabaseSession();
  // Read once on mount: name handed over in memory by clients/new.tsx:55 (never in URL).
  // After a reload cache is empty, getMyClient refuses non-clients (CUSTOMER_UNAVAILABLE), Back goes to /clients/new (§0.4).
  const [cachedName] = useState<string>(() => (customerId ? queryClient.getQueryData<string>(["picked-customer-name", customerId]) ?? "" : ""));
  const professional = useQuery({ queryFn: () => getMyProfessionalProfile(supabase), queryKey: ["my-professional-profile", profile?.userId] });
  const services = useQuery({ queryFn: () => listMyProfessionalServices(supabase), queryKey: ["my-professional-services"] });
  const categories = useServiceCategories(professional.data?.shopId);
  const client = useQuery({ enabled: Boolean(customerId) && !cachedName, queryFn: () => getMyClient(supabase, customerId ?? ""), queryKey: ["my-client", customerId] });

  const choices = useMemo<StaffBookingOption[]>(() => (services.data ?? []).filter((s) => s.active).map((s) => {
    const priceOnRequest = s.priceCents === null;
    return {
      baseDurationMinutes: s.durationMinutes, basePriceCents: s.priceCents, basePriceOnRequest: priceOnRequest,
      durationMinutes: s.durationMinutes, priceCents: s.priceCents, priceOnRequest,
      professionalId: professional.data?.id ?? "", professionalName: professional.data?.name ?? "",
      professionalServiceId: s.professionalServiceId, serviceId: s.serviceId, serviceName: s.serviceName,
    };
  }), [professional.data?.id, professional.data?.name, services.data]);

  const emptyState = services.data && choices.length === 0
    ? createElement(Fragment, null,
        createElement(EmptyState, { title: t("staffBook.noServicesPro") }),
        createElement(Text, { className: "text-center text-sm font-sans text-neutral-600" }, t("staffBook.askForServices")))
    : null;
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
    // Blocking: professional + services. Step-only: professional.isLoading || categories.pending.
    isLoading: professional.isLoading || services.isLoading,
    loadError: professional.error ?? services.error,
    loadingCategories: professional.isLoading || categories.pending,
    noShop: false,
    onRetry: () => { if (professional.error) void professional.refetch(); if (services.error) void services.refetch(); if (presetError) void client.refetch(); },
    presetCustomer: { customer: customerId && presetName ? { fullName: presetName, id: customerId } : null, error: presetError, isLoading: Boolean(customerId) && !cachedName && client.isLoading, notFound: Boolean(customerId) && !cachedName && isUnavailable(client.error) },
    shopId: null,
    testPrefix: "professional",
  };
}
```

### 1.5 Texts (`src/i18n/locales/{pt,en,es}.ts`)

| Key | pt-BR | en | es |
| --- | --- | --- | --- |
| `staffBook.titles.{customer,category,service,professional,date,time,review}` | Escolha o cliente / Escolha a categoria / Escolha o serviço / Escolha o profissional / Escolha a data / Escolha o horário / Revise e agende | Choose the customer / Choose the category / Choose the service / Choose the professional / Choose the date / Choose the time / Review and book | Elige el cliente / Elige la categoría / Elige el servicio / Elige al profesional / Elige la fecha / Elige la hora / Revisa y agenda |
| `staffBook.steps.{customer,category,service,professional,date,time,review}` | Cliente / Categoria / Serviço / Profissional / Data / Horário / Revisão | Customer / Category / Service / Professional / Date / Time / Review | Cliente / Categoría / Servicio / Profesional / Fecha / Hora / Revisión |
| `staffBook.confirm` | Agendar | Book | Reservar |
| `staffBook.booked` *(§0.2)* | Agendamento criado. | Appointment created. | Cita creada. |
| `staffBook.bookError` | Não foi possível agendar este horário. | Could not book this time. | No se pudo reservar este horario. |
| `staffBook.loadError` | Não foi possível carregar o formulário. | Unable to load the booking form. | No se pudo cargar el formulario. |
| `staffBook.newCustomer` | Novo cliente | New customer | Nuevo cliente |
| `staffBook.newCustomerError` | Não foi possível cadastrar o cliente. | Could not add the customer. | No fue posible registrar al cliente. |
| `staffBook.pickFromList` | Escolher da lista | Choose from the list | Elegir de la lista |
| `staffBook.changeTime` | Alterar data e hora | Change date and time | Cambiar fecha y hora |
| `staffBook.noFit` | Nenhum serviço cabe neste horário antes do próximo agendamento. | No service fits this time before the next appointment. | Ningún servicio cabe en este horario antes de la próxima cita. |
| `staffBook.noServicesOwner` | Nenhum profissional tem serviços para agendar. | No professional has services to book. | Ningún profesional tiene servicios para agendar. |
| `staffBook.noProfessionals` | Nenhum profissional ativo para agendar. | No active professional to book. | Ningún profesional activo para agendar. |
| `staffBook.assignServices` | Atribuir serviços | Assign services | Asignar servicios |
| `staffBook.addProfessionals` | Gerenciar profissionais | Manage professionals | Gestionar profesionales |
| `staffBook.noServicesPro` | Você ainda não tem serviços para agendar. | You have no services to book yet. | Todavía no tienes servicios para agendar. |
| `staffBook.askForServices` | Peça ao responsável pelo estabelecimento para atribuir seus serviços. | Ask the person in charge of the business to assign your services. | Pide al responsable del establecimiento que te asigne tus servicios. |

Reused unchanged: `common.{back,customer,noShop,priceOnRequest}`, `customers.notFound`, `book.{stepOf,notes,notesTooLong}`, `book.summary.{professional,service,duration,price,date,time}`, `bookingType.chooseOtherTime`, `examples.notes`.
Removed in Task 4: `owner.appointmentForm.*` (`pt:831`, `es:831`, `en:832`), `professionalBook.*` (`pt:375`, `es:375`, `en:376`), `professional.agenda.bookNoEmailHint` (`pt:1337`, `es:1337`, `en:1338`). Check `professional.agenda.{bookConfirm,bookError,bookSuccess}` (`pt:1333,1336,1339`, `es:1333,1336,1339`, `en:1334,1337,1340`) with `grep` before removing. Keep `professional.agenda.{book,bookPhone,bookCustomerName,bookEmail}`.

---

## 2. `StaffBookingFlow.tsx`

Props: `{ adapter: StaffBookingAdapter; onDone: () => void; presets: BookingPresets }`. Routes pass `key={`${generation}-${presets.customerId ?? ""}`}` from `useFreshOnFocus()`.

**State:** `reschedule` (`false`), `trail` (`[steps[0]]`), `addingCustomer` (`false`), `categoryId` (`null`), `selectedCustomer` (`PickedCustomer | null`), `selectedServiceId` (`null`), `selectedProfessionalServiceId` (`null`), `localDate` (`presets.localDate ?? today`), `startsAt` (`presets.startsAt`), `confirmedAt` (`null`), `needsConfirmation` (`string[] | null`), `notes` (`""`), `agreedPrice` (`""`), `agreedDuration` (`""`), `error` (`string | null`), `inFlight` ref (`false`).

**Derived:** `slotPreset = presets.startsAt !== null && !reschedule`; `steps = staffBookSteps({ customerKnown: presets.customerId !== null, hasProfessional: adapter.hasProfessionalStep, slotPreset })`; `step = trail[trail.length - 1]`; `activeChoices` = `adapter.choices` filtered by `fitsBefore(presets.startsAt, presets.until, c.durationMinutes)` when `slotPreset`; `serviceOptions` = deduped by `serviceId` with **base** metadata (label `${name} · ${baseDurationMinutes} min · ${priceText(t, basePriceCents, basePriceOnRequest)}`); `professionalOptions` (owner) = `activeChoices` for `selectedServiceId` (shows ` · ${durationMinutes} min · ${priceText(...)}` **only** when effective duration, price or `priceOnRequest` differs from base, §0.1 Q3); `choice` = match by `selectedProfessionalServiceId`; `onRequest = choice ? choice.priceOnRequest || choice.priceCents === null : false`; `agreed = onRequest ? parseAgreedPrice(agreedPrice, agreedDuration, choice?.durationMinutes ?? 30) : null`; `notesTooLong = notes.trim().length > MAX_BOOKING_NOTES_LENGTH`; `customerName = adapter.presetCustomer.customer?.fullName ?? selectedCustomer?.name ?? ""`; `cards = categoryCards(serviceOptions, (o) => o.serviceId, adapter.categories)`; `inCategory = step === "service" && cards.length > 0 && categoryId !== null`; `view = step === "service" && cards.length > 0 && categoryId === null ? "category" : step`; `flow = visibleFlow(steps, cards.length > 0)`.

**Screen layout** (`Screen edges={["top", "left", "right"]}` › `KeyboardAwareScrollView bottomOffset={24} className="flex-1" keyboardShouldPersistTaps="handled"` › `max-w-[420px] gap-4 p-5`):
- **Preset guard** (`presets.customerId && !adapter.presetCustomer.customer`): `ScreenHeader` (`staffBook.confirm`) + `SkeletonBlock` (`testIDs.loading`) / `ErrorRetry` (`testIDs.retry`) / `EmptyState common.noShop` / `EmptyState customers.notFound` (`testIDs.presetNotFound`). Never falls back to picker.
- **Empty state** (`adapter.emptyState !== null`): `ScreenHeader` (`staffBook.confirm`) + `adapter.emptyState`.
- **Flow header:** `ScreenHeader` (`staffBook.titles.${view}`), `StepBar`, `StepError` (`testIDs.error`), `SkeletonBlock` (`adapter.isLoading`), `ErrorRetry` (`adapter.loadError`), `EmptyState common.noShop` (`adapter.noShop`), `OverrideDialog`.
- **Steps:** `customer` (`CustomerPicker`); `category`/`service` (if `slotPreset && !adapter.isLoading && adapter.choices.length > 0 && activeChoices.length === 0`: `EmptyState staffBook.noFit` + `Button bookingType.chooseOtherTime` `testIDs.otherTime`; else `SkeletonBlock` if `adapter.loadingCategories`, else `CategoryCards` or `RadioBlock` `testIDs.services`); `professional` (`RadioBlock` `testIDs.professionals`); `date` (`DateStep staff`); `time` (`TimeStep staff`); `review` (`<Card testID={testIDs.summary} variant="flat">` rows: `common.customer`, `[book.summary.professional]` owner only §0.8, `service`, `duration`, `price`, `date`, `time`; `"Alterar data e hora"` if `slotPreset`; `AgreedPriceFields` if `onRequest`; multiline `<Input label={t("book.notes")} error={notesTooLong ? t("book.notesTooLong") : undefined} testID={testIDs.notes} />`; `<Button disabled={!startsAt || booking.isPending || notesTooLong || (onRequest && agreed === null)} label={t("staffBook.confirm")} testID={testIDs.confirm} />`).

**Transitions:**

| From | Action | To | Cleared / Side effect |
| --- | --- | --- | --- |
| `customer` | Open `"Novo cliente"` | `customer` (`addingCustomer = true`) | — |
| `customer` (`adding`) | Arrow / Android / web Back / `"Escolher da lista"` | `customer` (`addingCustomer = false`) | — |
| `customer` | Pick or create customer | `service` (or `category`) | Sets `selectedCustomer`, `addingCustomer = false`, `categoryId = null` |
| `category` | Tap category card | `service` (`categoryId = id`) | If previous service not in category: clears `selectedServiceId`, `selectedProfessionalServiceId`, and (if `!slotPreset`) `startsAt` |
| `service` (`inCategory`) | Arrow / Android / web Back / `StepBar("category")` | `category` | Clears `categoryId = null` |
| `service` (zero fit) | Tap `"Escolher outro horário"` | `service` (all choices) | `reschedule = true`, `startsAt = null`, `error = null` |
| `service` | Tap service (owner) | `professional` | Sets `selectedServiceId`; clears `selectedProfessionalServiceId`, `startsAt` (if `!slotPreset`), `error = null` |
| `service` | Tap service (pro) | `review` if `slotPreset` else `date` | Sets `selectedServiceId`, `selectedProfessionalServiceId`, `agreedPrice = ""`, `agreedDuration = String(durationMinutes)`; clears `startsAt` (if `!slotPreset`), `error = null` |
| `professional` | Tap professional | `review` if `slotPreset` else `date` | Sets `selectedProfessionalServiceId`, `agreedPrice = ""`, `agreedDuration = String(durationMinutes)`; clears `startsAt` (if `!slotPreset`), `error = null` |
| `date` | Pick date / Continue | `date` / `time` | On pick: sets `localDate`, `startsAt = null`, `error = null` |
| `time` | Select slot or confirm `TimeStep` override | `time` (or `review` via `onContinue`) | Sets `startsAt`, `confirmedAt = confirmed ? value : null`, `error = null` |
| `review` | Tap `"Alterar data e hora"` | `date` | `reschedule = true`, `startsAt = null`, `error = null` |
| `review` | Edit agreed price / duration | `review` | `confirmationCovers(override, agreed)` returns `false` when `durationMinutes !== null` |
| `review` | Notes > 500 chars (trimmed) | `review` | Shows `book.notesTooLong` on `<Input>`, disables Confirm, `confirm()` exits before `inFlight` |
| `review` | Same-frame 2nd tap on Confirm | `review` | Blocked by `inFlight.current === true` |
| `review` | `BookingConfirmationError` | `review` + `OverrideDialog` | `inFlight.current = false`, keeps `startsAt`, sets `needsConfirmation = error.reasons` |
| `OverrideDialog` | Tap Confirm | `review` (re-submits) | Closes dialog, sets `confirmedAt = startsAt`, calls `confirm(true)` |
| `review` | Refused (other error) | `date` if `slotPreset` else `time` | `inFlight.current = false`, invalidates `["available-slots"]` + `["professional-slots"]`, `startsAt = null`, `reschedule = true` (if `slotPreset`), shows `StepError` |
| `review` | Succeeds | `adapter.agendaPath` | `inFlight.current` **stays locked** (§0.6); `invalidateAgendaEffects(qc, customerId)` + `extraInvalidationKeys`; `onDone()`; navigates `{ pathname: adapter.agendaPath, params: { booked: "1", date: chosen?.localDate ?? localDate } }` |
| Any (`trail.length > 1`) | Arrow / Android / web Back | Previous step | Pops `trail` via `useStepBack(addingCustomer || inCategory || trail.length > 1, goBack)` |
| First step | Arrow / Android / web Back | Parent route | Lets Back through to `useBack()` (`parents.ts:79,101`) |
| Hidden tab | Leave & focus again | First step | `useFreshOnFocus` bumps `generation` → remount via `key` |

---

## 3. Tasks in Order (Small & Green at Each End)

### Task 1 — Contracts, pure step logic, and `staffBook.*` texts (old flows untouched)
- **Write first (`tests/unit/staff-booking-flow.test.ts`):** `staffBookSteps` for all 8 `(hasProfessional, customerKnown, slotPreset)` combinations; `visibleFlow` with and without categories (no `"confirm"` step).
- **Change:** Create `staff-book/types.ts` and `staff-book/flow.ts` (1.1–1.2). Add `staffBook.*` (1.5) to `pt.ts`, `en.ts`, `es.ts` (do **not** delete old keys yet). Reuse `MAX_BOOKING_NOTES_LENGTH` in `app/(customer)/(tabs)/book/review.tsx:38`.
- **Existing tests changed:** none (`locale-parity.test.ts` checks parity).
- **Done when:** `npx tsc --noEmit`, `npx eslint .`, and `npx jest --maxWorkers=2 tests/unit/staff-booking-flow.test.ts tests/unit/locale-parity.test.ts` pass.

### Task 2 — Shared component & both adapters (old routes untouched)
- **Write first (append to `tests/unit/staff-booking-flow.test.ts`):**
  - Double-tap guard (both roles): two same-frame presses call `book` once; `inFlight` stays locked after success.
  - Notes: pro passes trimmed `notes` to `bookAsProfessional`; >500 chars shows `book.notesTooLong` on field, disables Confirm, does not call `book`.
  - Owner service step shows `name · baseDurationMinutes min · price` (`A combinar` when `priceOnRequest`); pro step shows override only when it differs; review `<Card>` shows effective Duration + Price (and hides `Profissional` for pro).
  - Owner with 0 active pros shows `staffBook.noProfessionals` + `owner-assign-services` (→ `/professionals`); active pros with 0 services shows `staffBook.noServicesOwner`.
  - Pro preset `?customerId=` unavailable (`CUSTOMER_UNAVAILABLE`) shows `customers.notFound` (never picker); network error shows `ErrorRetry` (single card); `from=new-client` reads `["picked-customer-name", id]` without calling `getMyClient`.
  - Both roles call `invalidateAgendaEffects(qc, customerId)` + `extraInvalidationKeys` and navigate with `{ booked: "1", date: chosen.localDate }`.
  - `owner-book-error` clears on next time or date pick.
- **Change:** Create `use-owner-booking-adapter.ts`, `use-professional-booking-adapter.ts`, `StaffBookingFlow.tsx` (1.3–1.4, 2).
- **Existing tests changed:** none.
- **Done when:** `npx tsc --noEmit`, `npx eslint .`, and `npx jest --maxWorkers=2 tests/unit/staff-booking-flow.test.ts` pass.

### Task 3 — Switch routes & callers; run existing tests of BOTH old flows against the shared flow
- **Change:**
  - Rewrite `app/(owner)/appointment-form.tsx` and `app/(professional)/professional-book.tsx` as thin wrappers (~15 lines each) passing `adapter`, `onDone={restart}`, `presets`, and `key={`${generation}-${presets.customerId ?? ""}`}`.
  - `app/(owner)/agenda.tsx:76,86-91`: replace `created` with `booked` → `t("staffBook.booked")`, clear `{ booked: undefined }` (§0.5). Leave `recurrence-manual.tsx:36` / `monthly-customers.tsx:62` / `professional-recurrence-manual.tsx:34` / `my-profile/recurrence.tsx:46` untouched.
  - `src/features/appointments/ProfessionalAgenda.tsx:133`: `t("professional.agenda.bookSuccess")` → `t("staffBook.booked")` (§0.2).
  - `src/features/customers/CustomerPicker.tsx:73,77,92`, `src/features/customers/NewCustomerForm.tsx:64`, `app/(professional)/clients/new.tsx:97`: switch to `staffBook.*`.
- **Existing tests changing (file, line today, why):**
  - Step count drops phantom `"confirm"` (§0.1 Q1, `of 7`→`of 6`, `of 8`→`of 7`): `tests/unit/owner-appointment-form-steps.test.ts:59,83,88,137,156`; `tests/unit/book-type-owner-service.test.ts:88,95,99,101,103,105,107,109,112`; `tests/e2e/owner-appointment-form.web.spec.ts:83,101,106,110,114,119,144,147,149,171,185,192,206,227,273,276,281`; `tests/e2e/staff-override.web.spec.ts:90,194,196,199,201`.
  - Success toast unified (§0.2): `tests/unit/professional-agenda-booking.test.ts:162` (`"Atendimento agendado."`→`"Agendamento criado."`); `tests/e2e/professional-booking.web.spec.ts:102`, `tests/e2e/booking-type.web.spec.ts:75,154`, `tests/e2e/professional-clients.web.spec.ts:167` (`"Appointment booked."`→`"Appointment created."`). Owner e2e keeps `"Appointment created."`.
  - Owner refusal uses `StepError`: `tests/e2e/owner-appointment-form.web.spec.ts:170` (assert `owner-book-error`).
  - Owner mocks missing `durationMinutes`/`priceCents` (avoid `undefined min` / stray `A combinar`): `tests/unit/owner-appointment-form-steps.test.ts:27`, `tests/unit/owner-appointment-form-reset.test.ts:41`, `tests/unit/owner-appointment-form-new-customer.test.ts:45`, `tests/unit/book-type-owner-service.test.ts:35`, `tests/unit/staff-override-owner-flow.test.ts:35`, `tests/unit/hardware-back-flows.test.ts:30` (and optionally `priceCents` in `tests/unit/owner-customer-presets.test.ts:124,194`).
  - *Do not touch* `tests/e2e/manual-recurrence-steps.web.spec.ts:122,191` or `tests/e2e/booking.web.spec.ts:111,118` (other flows).
- **Done when:** `npx tsc --noEmit`, `npx eslint .`, full `npx jest --maxWorkers=2`, and Section 4 Playwright specs pass (old files still on disk for comparison).

### Task 4 — Delete old flow files & dead keys
- **Change:** Delete `src/features/appointments/professional-book/{ProfessionalBookFlow.tsx,flow.ts}` and `tests/unit/professional-book-flow.test.ts`. Remove `owner.appointmentForm.*`, `professionalBook.*`, `professional.agenda.bookNoEmailHint` from `pt.ts`, `en.ts`, `es.ts` (and `professional.agenda.{bookConfirm,bookError,bookSuccess}` only if `grep` shows zero refs).
- **Done when:** `npx tsc --noEmit`, `npx eslint .`, full `npx jest --maxWorkers=2`, and Section 4 Playwright specs pass.

---

## 4. Manual Comparison & Playwright Files

**Compare by hand (old vs new, phone + web):**
- Owner service step shows `name · duration · price` (`A combinar` if on request); professional step shows override only when it differs.
- Review `<Card variant="flat">` matches for both roles (Duration + Price + Notes); owner shows `Profissional`, pro hides it (§0.8).
- Owner booking on a future day jumps `/agenda` to that day and shows `"Agendamento criado."` / `"Appointment created."`.
- Pro booking with notes passes `notes` to `book_appointment` and shows `"Agendamento criado."` / `"Appointment created."` on `/my-agenda`.
- Owner refusal shows red `StepError` pinned above times and clears on next time/date pick.
- Back (arrow, Android hardware, web browser) through inline new customer, categories, steps, and exit to parent route.
- Hidden tab resets on refocus; switching `/customer-detail?id=a` → `b` resets.
- Pro reload on `/professional-book?customerId=<not-mine>&from=new-client` shows `"Cliente não encontrado"` and Back goes to `/clients/new` (§0.4).

**Playwright files to run:** `tests/e2e/owner-appointment-form.web.spec.ts`, `professional-booking.web.spec.ts`, `booking-type.web.spec.ts`, `professional-clients.web.spec.ts`, `staff-override.web.spec.ts`, `owner-agenda.web.spec.ts`. (Add checks: pro `notes` payload + `/my-agenda` future `date`; owner future `date` jump + summary price/duration.)

---

## 5. Where the Spec Does Not Hold in the Code

1. **Q4 reversal (§0.2 vs §6, §8, §9):** Spec §6, §8, §9 use `"Atendimento agendado."` / `"Appointment booked."` and change owner tests. **§0.2 wins**: `"Agendamento criado."` / `"Appointment created."` / `"Cita creada."` — owner tests stay, **pro** tests change (`professional-agenda-booking.test.ts:162`, `professional-booking.web.spec.ts:102`, `booking-type.web.spec.ts:75,154`, `professional-clients.web.spec.ts:167`).
2. **No shared 500-char booking notes constant (§0.3):** `app/(customer)/(tabs)/book/review.tsx:38` uses inline `z.string().trim().max(500)`. `MAX_NOTE_LENGTH` (`src/features/clients/api.ts:26`) is for *client* notes. Define `MAX_BOOKING_NOTES_LENGTH = 500` in `staff-book/types.ts` and share with `book/review.tsx:38`. (`book.notesTooLong` already exists at `pt:249, es:249, en:250`; `Input.tsx:24` accepts `error?: string`.)
3. **`inFlight` reset (§0.6 vs §2):** Spec §2 says reset "in `onError` (and on unmount/restart)". **§0.6 wins**: reset only in `onError`; leave locked after `onSuccess` until remount.
4. **Adapter missing `categories`, base service metadata, and `testIDs` map:** For pro, `shopId` is `null` (for `CustomerPicker`), so `StaffBookingFlow` cannot call `useServiceCategories(adapter.shopId)` — adapter returns `categories` directly. `StaffBookingOption` needs `baseDurationMinutes`/`basePriceCents`/`basePriceOnRequest` so owner's service step does not show the first professional's override. Added `STAFF_BOOK_TEST_IDS` because owner/pro IDs differ structurally.
5. **Owner return param (§0.5 vs §2):** Spec §2 left `agenda.tsx` compatibility open. **§0.5 wins**: `agenda.tsx:76,86-91` drops `created` and reads `booked` only (note: spec wrote `:89`, param destructure is `:76`).
6. **Test lines missing/wrong in Spec §8:** `tests/e2e/staff-override.web.spec.ts:90,194,196,199,201` (`Step X of 7`) and `tests/unit/professional-agenda-booking.test.ts:162` were omitted; `tests/unit/book-type-owner-service.test.ts` lines are `88,95,99,101,103,105,107,109,112` (not `88,97,101,103,105,107,109,111,114`), and its `listOwnerServices` mock is `:35`. Six owner unit tests omit `durationMinutes`/`priceCents` (Task 3).
7. **Dead keys:** `professional.agenda.bookNoEmailHint` is unused (`pt:1337, es:1337, en:1338`). `professional.agenda.{bookConfirm,bookError,bookSuccess}` (`pt:1333,1336,1339`) also become unused after Task 3; verify with `grep` before removing in Task 4.
8. **Owner `noShop` outside preset guard:** `app/(owner)/appointment-form.tsx:282` rendered bare `<Text>`; shared flow renders `<EmptyState title={t("common.noShop")} />` in both places.
9. **Owner empty-state button testID:** Spec §4 splits `noProfessionals` vs `noServicesOwner`, while §8–9 keep one testID `owner-assign-services` for both (pointing to `/professionals`).
10. **Verified matching:** `book_appointment` accepts `notes` (`0110_staff_override_rpcs.sql:189-214`); `list_my_professional_services` lacks `price_on_request` (`0026_professional_functions_and_rls.sql:165-173`); `get_my_customer` raises `P0007 CUSTOMER_UNAVAILABLE` (`0037_professional_clients.sql:123-125`); `retryQuery` skips `CUSTOMER_UNAVAILABLE` (`domain-errors.ts:121`); `parents.ts:79` maps `from=new-client` to `/clients/new`; `Screen.tsx:31,42` enforces one `ErrorRetry` via `ScreenErrorsContext`.
