import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor, within } from "@testing-library/react-native";
import * as ImageManipulator from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import React from "react";

import CustomerAccountScreen from "../../app/(customer)/me/account";
import OwnerAccountScreen from "../../app/(owner)/owner-profile/account";
import ProfessionalAccountScreen from "../../app/(professional)/my-profile/account";
import { changeEmail, updateMyProfile, uploadMyAvatar } from "../../src/features/account/api";
import { AccountDetailsScreen } from "../../src/features/account/AccountDetailsScreen";
import type { AccountDetailsProps, AccountDraft } from "../../src/features/account/AccountDetailsScreen";
import { listMyCustomers } from "../../src/features/customers/api";
import { getMyProfessionalProfile, updateMyProfessionalProfile } from "../../src/features/professionals/api";
import i18n from "../../src/i18n";

const mockGetPublicUrl = jest.fn(() => ({ data: { publicUrl: "https://cdn.example.com/u1/avatar-1.jpg" } }));
const mockSupabase = { storage: { from: () => ({ getPublicUrl: mockGetPublicUrl }) } };
let mockSession: { user: { email: string; id: string } } | null = { user: { email: "ana@example.com", id: "u1" } };
const mockBack = jest.fn();
let mockProfileState: { data?: Record<string, unknown> | null; error?: unknown; isLoading?: boolean; refetch?: jest.Mock } = {};

jest.mock("expo-router", () => jest.requireActual("./band-mocks").createBandRouterMock());
jest.mock("expo-image-picker", () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock("expo-image-manipulator", () => ({ manipulateAsync: jest.fn(), SaveFormat: { JPEG: "jpeg" } }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => mockBack }));
jest.mock("../../src/features/notifications/use-unread", () => jest.requireActual("./band-mocks").defaultUnreadMock);
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({ profile: { role: "professional", userId: "u1" }, session: mockSession, supabase: mockSupabase }),
}));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({
  useCurrentShop: () => ({ shop: { id: "shop1" } }),
}));
jest.mock("../../src/features/account/use-my-profile", () => ({ useMyProfile: () => mockProfileState }));
jest.mock("../../src/features/account/api", () => ({
  ...jest.requireActual("../../src/features/account/api"),
  changeEmail: jest.fn(),
  updateMyProfile: jest.fn(),
  uploadMyAvatar: jest.fn(),
}));
jest.mock("../../src/features/professionals/api", () => ({
  getMyProfessionalProfile: jest.fn(),
  updateMyProfessionalProfile: jest.fn(),
}));
jest.mock("../../src/features/customers/api", () => ({ listMyCustomers: jest.fn() }));

// Valid JPEG size (> 100 bytes, < 2 MB).
const VALID_BASE64 = Buffer.alloc(1500, 1).toString("base64");
const TINY_BASE64 = Buffer.alloc(14, 1).toString("base64");

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => { resolve = res; });

  return { promise, resolve };
}

function makeClient() {
  return new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
}

function wrap(element: React.ReactElement, client = makeClient()) {
  return React.createElement(QueryClientProvider, { client }, element);
}

function baseProps(overrides: Partial<AccountDetailsProps> = {}): AccountDetailsProps {
  return {
    avatarName: "Ana Souza",
    avatarPath: "u1/old.jpg",
    avatarUri: "https://cdn.example.com/u1/old.jpg",
    invalidateKeys: [["my-profile"]],
    isLoading: false,
    loadError: null,
    onRetry: jest.fn(),
    onSave: jest.fn().mockResolvedValue(undefined),
    ready: true,
    role: "owner",
    savedMessageKey: "profile.saved",
    saveErrorKey: "profile.saveError",
    stored: { fullName: "Ana Souza", nickname: "Ana" },
    testPrefix: "owner",
    ...overrides,
  };
}

function treeContainsTestID(node: unknown, target: string): boolean {
  if (!node || typeof node !== "object") return false;
  const element = node as { children?: unknown[]; props?: { testID?: string } };

  if (element.props?.testID === target) return true;

  return Array.isArray(element.children) && element.children.some((child) => treeContainsTestID(child, target));
}

type Fiber = { memoizedProps?: Record<string, unknown>; return?: Fiber | null };

// Calls what the screen gave to the Button, twice in one frame: the Button has a lock of its own, which would hide a missing guard in the screen.
async function pressTwiceSameFrame(instance: unknown) {
  let fiber = (instance as { unstable_fiber?: Fiber | null }).unstable_fiber;
  while (fiber && !(typeof fiber.memoizedProps?.label === "string" && typeof fiber.memoizedProps.onPress === "function")) fiber = fiber.return;
  const press = fiber?.memoizedProps?.onPress as (() => void) | undefined;
  if (!press) throw new Error("No Button found");
  await act(async () => {
    press();
    press();
  });
}

describe("AccountDetailsScreen and role account adapters", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  beforeEach(() => {
    jest.clearAllMocks();
    mockSession = { user: { email: "ana@example.com", id: "u1" } };
    mockProfileState = {
      data: { avatarPath: "u1/old.jpg", avatarUrl: "https://cdn.example.com/u1/old.jpg", fullName: "Ana Souza", nickname: "Ana", phone: "11988887777" },
      error: null,
      isLoading: false,
      refetch: jest.fn(),
    };
    jest.mocked(getMyProfessionalProfile).mockResolvedValue({
      avatarUrl: "https://cdn.example.com/pro.jpg",
      bio: "Bio inicial",
      compensation: { commissionPercent: 40, type: "commission" },
      id: "p1",
      name: "Bia Pro",
      shopId: "shop1",
    });
    jest.mocked(listMyCustomers).mockResolvedValue([]);
    jest.mocked(updateMyProfessionalProfile).mockResolvedValue(undefined);
    jest.mocked(updateMyProfile).mockResolvedValue(undefined);
    jest.mocked(uploadMyAvatar).mockResolvedValue("u1/avatar-1.jpg");
    jest.mocked(changeEmail).mockResolvedValue(undefined);
    jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({
      assets: [{ uri: "file:///photo.jpg" }],
      canceled: false,
    } as never);
    jest.mocked(ImageManipulator.manipulateAsync).mockResolvedValue({
      base64: VALID_BASE64,
      uri: "file:///small.jpg",
    } as never);
  });

  it("loading shows skeleton at size 96 and disables Save", async () => {
    const view = await render(wrap(React.createElement(AccountDetailsScreen, baseProps({ isLoading: true, ready: false }))));

    const avatarSkeleton = view.getByTestId("account-avatar-skeleton", { includeHiddenElements: true });
    expect(avatarSkeleton).toBeTruthy();
    expect(avatarSkeleton.props.style).toEqual(expect.arrayContaining([expect.objectContaining({ height: 96, width: 96 })]));
    expect(view.getByTestId("profile-fields-skeleton", { includeHiddenElements: true })).toBeTruthy();
    expect(view.getByTestId("owner-save").props.accessibilityState?.disabled).toBe(true);
  });

  it("avatar uses default size 96", async () => {
    const view = await render(wrap(React.createElement(AccountDetailsScreen, baseProps())));

    expect(view.getByTestId("account-avatar-image").props.style).toMatchObject({ height: 96, width: 96 });
  });

  it("load error renders ErrorRetry with shared profile.loadError and calls onRetry", async () => {
    const onRetry = jest.fn();
    const view = await render(wrap(React.createElement(AccountDetailsScreen, baseProps({ loadError: new Error("boom"), onRetry }))));

    expect(view.getByTestId("account-retry")).toBeTruthy();
    expect(view.getByText(i18n.t("profile.loadError"))).toBeTruthy();
    await fireEvent.press(view.getByText("Tentar de novo"));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("disables photo avatar and button while record is not ready or photo is uploading", async () => {
    const notReady = await render(wrap(React.createElement(AccountDetailsScreen, baseProps({ isLoading: false, ready: false }))));

    expect(notReady.getByTestId("account-avatar").props.accessibilityState?.disabled).toBe(true);
    expect(notReady.getByTestId("account-change-photo").props.accessibilityState?.disabled).toBe(true);
    await fireEvent.press(notReady.getByTestId("account-avatar"));
    await fireEvent.press(notReady.getByTestId("account-change-photo"));
    expect(uploadMyAvatar).not.toHaveBeenCalled();
    await notReady.unmount();

    const uploadGate = deferred<string>();
    jest.mocked(uploadMyAvatar).mockReturnValueOnce(uploadGate.promise);
    const uploading = await render(wrap(React.createElement(AccountDetailsScreen, baseProps())));

    await fireEvent.press(uploading.getByTestId("account-avatar"));
    await waitFor(() => expect(uploadMyAvatar).toHaveBeenCalledTimes(1));
    // React Query tells the screen a moment after the call starts.
    await waitFor(() => expect(uploading.getByTestId("account-avatar").props.accessibilityState?.disabled).toBe(true));
    expect(uploading.getByTestId("account-change-photo").props.accessibilityState?.disabled).toBe(true);

    await act(async () => {
      uploadGate.resolve("u1/avatar-1.jpg");
      await uploadGate.promise;
    });
  });

  it("disables photo when professional record failed to load and never calls updateMyProfessionalProfile", async () => {
    jest.mocked(getMyProfessionalProfile).mockRejectedValueOnce(new Error("pro load failed"));
    const view = await render(wrap(React.createElement(ProfessionalAccountScreen)));

    await waitFor(() => expect(view.getByTestId("account-retry")).toBeTruthy());
    expect(view.getByTestId("account-avatar").props.accessibilityState?.disabled).toBe(true);
    expect(view.getByTestId("account-change-photo").props.accessibilityState?.disabled).toBe(true);
    await fireEvent.press(view.getByTestId("account-avatar"));
    await fireEvent.press(view.getByTestId("account-change-photo"));
    expect(uploadMyAvatar).not.toHaveBeenCalled();
    expect(updateMyProfessionalProfile).not.toHaveBeenCalled();
  });

  it.each([
    ["owner", "owner-full-name", { fullName: "Ana Souza", nickname: "Ana" }, { fullName: "Ana Nova", nickname: "N" }, "Ana Digitada"],
    ["professional", "professional-bio", { bio: "Bio A", fullName: "Bia Pro" }, { bio: "Bio B", fullName: "Bia Pro" }, "Minha bio"],
    ["customer", "profile-name", { fullName: "Ana Souza", nickname: "Ana", phone: "11988887777" }, { fullName: "Ana Nova", nickname: "N", phone: "11977776666" }, "Ana Digitada"],
  ] as const)("late server data never overwrites typing (%s)", async (role, fieldId, firstStored, nextStored, typedValue) => {
    const prefix = role === "customer" ? "profile" : role;
    const client = makeClient();
    const view = await render(wrap(React.createElement(AccountDetailsScreen, baseProps({ role, stored: firstStored, testPrefix: prefix })), client));

    await fireEvent.changeText(view.getByTestId(fieldId), typedValue);
    await view.rerender(wrap(React.createElement(AccountDetailsScreen, baseProps({ role, stored: nextStored, testPrefix: prefix })), client));

    expect(view.getByTestId(fieldId).props.value).toBe(typedValue);
  });

  it("save waits for invalidations before clearing typed, and keeps fields edited while save runs", async () => {
    const client = makeClient();
    const invalidateGate = deferred<void>();
    const invalidateSpy = jest.spyOn(client, "invalidateQueries").mockReturnValue(invalidateGate.promise);
    const onSave = jest.fn().mockResolvedValue(undefined);
    const view = await render(wrap(React.createElement(AccountDetailsScreen, baseProps({ onSave, stored: { fullName: "Ana Old", nickname: "A" } })), client));

    await fireEvent.changeText(view.getByTestId("owner-full-name"), "Ana Edited");
    await fireEvent.changeText(view.getByTestId("owner-nickname"), "Nick Sent");
    await fireEvent.press(view.getByTestId("owner-save"));
    await waitFor(() => expect(invalidateSpy).toHaveBeenCalledTimes(1));

    // User edits fullName again while refetch is still pending; nickname stays at the sent value.
    await fireEvent.changeText(view.getByTestId("owner-full-name"), "Ana Newer");
    await view.rerender(wrap(React.createElement(AccountDetailsScreen, baseProps({ onSave, stored: { fullName: "Ana Server", nickname: "Server Nick" } })), client));
    expect(view.getByTestId("owner-full-name").props.value).toBe("Ana Newer");
    expect(view.getByTestId("owner-nickname").props.value).toBe("Nick Sent");

    await act(async () => {
      invalidateGate.resolve();
      await invalidateGate.promise;
    });

    await waitFor(() => expect(view.getByTestId("owner-nickname").props.value).toBe("Server Nick"));
    expect(view.getByTestId("owner-full-name").props.value).toBe("Ana Newer");
  });

  it("ignores double tap and same-frame Enter submit", async () => {
    const saveGate = deferred<void>();
    const onSave = jest.fn<Promise<void>, [AccountDraft]>(() => saveGate.promise);
    const view = await render(wrap(React.createElement(AccountDetailsScreen, baseProps({ onSave, role: "customer", stored: { fullName: "Ana", nickname: "", phone: "11988887777" }, testPrefix: "profile" }))));

    const phoneInput = view.getByTestId("profile-phone");
    const submitEditing = phoneInput.props.onSubmitEditing as () => void;

    await act(async () => {
      submitEditing();
      submitEditing();
    });
    expect(onSave).toHaveBeenCalledTimes(1);
    await act(async () => {
      saveGate.resolve();
      await saveGate.promise;
    });

    const saveGate2 = deferred<void>();
    onSave.mockReturnValueOnce(saveGate2.promise);
    const saveButton = view.getByTestId("profile-save");

    await pressTwiceSameFrame(saveButton);
    expect(onSave).toHaveBeenCalledTimes(2);
    await act(async () => {
      saveGate2.resolve();
      await saveGate2.promise;
    });
    await waitFor(() => expect(view.getByText(i18n.t("profile.saved"))).toBeTruthy());
  });

  it.each([
    ["owner", "owner-save"],
    ["professional", "professional-save"],
    ["customer", "profile-save"],
  ] as const)("Save button labeled Salvar renders inside profile-fields-card above account-email-card (%s)", async (role, saveId) => {
    const prefix = role === "customer" ? "profile" : role;
    const view = await render(wrap(React.createElement(AccountDetailsScreen, baseProps({ role, stored: { bio: "Bio", fullName: "Ana", nickname: "A", phone: "11988887777" }, testPrefix: prefix }))));

    const fieldsCard = view.getByTestId("profile-fields-card");
    expect(treeContainsTestID(fieldsCard, saveId)).toBe(true);
    expect(view.getByText("Salvar")).toBeTruthy();

    const json = JSON.stringify(view.toJSON());
    expect(json.indexOf("profile-fields-card")).toBeLessThan(json.indexOf("account-email-card"));
  });

  it("owner save disables when fullName is blank, saves via updateMyProfile, and invalidates profile and claimed-record keys", async () => {
    const client = makeClient();
    const invalidateSpy = jest.spyOn(client, "invalidateQueries");
    const view = await render(wrap(React.createElement(OwnerAccountScreen), client));

    await fireEvent.changeText(view.getByTestId("owner-full-name"), "   ");
    expect(view.getByTestId("owner-save").props.accessibilityState?.disabled).toBe(true);

    await fireEvent.changeText(view.getByTestId("owner-full-name"), "Olivia Owner");
    await fireEvent.changeText(view.getByTestId("owner-nickname"), "Liv");
    await fireEvent.changeText(view.getByTestId("owner-phone"), "11977776666");
    await fireEvent.press(view.getByTestId("owner-save"));

    await waitFor(() => expect(updateMyProfile).toHaveBeenCalledWith(mockSupabase, { fullName: "Olivia Owner", nickname: "Liv", phone: "11977776666" }));
    for (const key of ["my-profile", "my-appointments", "my-packages", "my-recurrence-requests", "my-customers", "notifications", "notifications-unread"]) {
      await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [key] }));
    }
  });

  it("professional name is read-only and editing only bio skips updateMyProfile", async () => {
    const client = makeClient();
    const invalidateSpy = jest.spyOn(client, "invalidateQueries");
    const view = await render(wrap(React.createElement(ProfessionalAccountScreen), client));

    await waitFor(() => expect(view.getByTestId("professional-name").props.children).toBe("Bia Pro"));
    expect(view.getByTestId("professional-name").props.onChangeText).toBeUndefined();

    await fireEvent.changeText(view.getByTestId("professional-bio"), "Nova bio");
    await fireEvent.press(view.getByTestId("professional-save"));

    await waitFor(() => expect(updateMyProfessionalProfile).toHaveBeenCalledWith(mockSupabase, {
      avatarUrl: "https://cdn.example.com/pro.jpg",
      bio: "Nova bio",
    }));
    expect(updateMyProfile).not.toHaveBeenCalled();
    await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["my-professional-profile"] }));
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["my-profile"] });
  });

  it("professional phone change calls updateMyProfile with account name before updateMyProfessionalProfile", async () => {
    const order: string[] = [];
    jest.mocked(updateMyProfile).mockImplementationOnce(async () => { order.push("profile"); });
    jest.mocked(updateMyProfessionalProfile).mockImplementationOnce(async () => { order.push("professional"); });
    const view = await render(wrap(React.createElement(ProfessionalAccountScreen)));

    await waitFor(() => expect(view.getByTestId("professional-phone").props.value).toBe("(11) 98888-7777"));
    await fireEvent.changeText(view.getByTestId("professional-phone"), "11966665555");
    await fireEvent.press(view.getByTestId("professional-save"));

    await waitFor(() => expect(updateMyProfile).toHaveBeenCalledWith(mockSupabase, {
      fullName: "Ana Souza",
      nickname: "Ana",
      phone: "11966665555",
    }));
    await waitFor(() => expect(order).toEqual(["profile", "professional"]));
  });

  it("professional aborts bio update when updateMyProfile fails with PHONE_TAKEN", async () => {
    const client = makeClient();
    const invalidateSpy = jest.spyOn(client, "invalidateQueries");
    jest.mocked(updateMyProfile).mockRejectedValueOnce(new Error("PHONE_TAKEN"));
    const view = await render(wrap(React.createElement(ProfessionalAccountScreen), client));

    await waitFor(() => expect(view.getByTestId("professional-phone").props.value).toBe("(11) 98888-7777"));
    await fireEvent.changeText(view.getByTestId("professional-bio"), "Bio nova");
    await fireEvent.changeText(view.getByTestId("professional-phone"), "11955554444");
    await fireEvent.press(view.getByTestId("professional-save"));

    await waitFor(() => expect(updateMyProfile).toHaveBeenCalledTimes(1));
    expect(updateMyProfessionalProfile).not.toHaveBeenCalled();
    expect(invalidateSpy).not.toHaveBeenCalled();
  });

  it("professional still invalidates profile and claimed-record keys when updateMyProfile succeeds and bio update fails", async () => {
    const client = makeClient();
    const invalidateSpy = jest.spyOn(client, "invalidateQueries");
    jest.mocked(updateMyProfessionalProfile).mockRejectedValueOnce(new Error("bio failed"));
    const view = await render(wrap(React.createElement(ProfessionalAccountScreen), client));

    await waitFor(() => expect(view.getByTestId("professional-phone").props.value).toBe("(11) 98888-7777"));
    await fireEvent.changeText(view.getByTestId("professional-phone"), "11955554444");
    await fireEvent.press(view.getByTestId("professional-save"));

    await waitFor(() => expect(updateMyProfessionalProfile).toHaveBeenCalledTimes(1));
    for (const key of ["my-profile", "my-appointments", "my-packages", "my-recurrence-requests", "my-customers", "notifications", "notifications-unread"]) {
      await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [key] }));
    }
  });

  it.each([
    ["owner", "owner-phone", "owner-save"],
    ["professional", "professional-phone", "professional-save"],
    ["customer", "profile-phone", "profile-save"],
  ] as const)("renders private phone hint only for staff and blocks invalid phone (%s)", async (role, phoneId, saveId) => {
    const onSave = jest.fn().mockResolvedValue(undefined);
    const prefix = role === "customer" ? "profile" : role;
    const view = await render(wrap(React.createElement(AccountDetailsScreen, baseProps({ onSave, role, stored: { bio: "Bio", fullName: "Ana", nickname: "A", phone: "11988887777" }, testPrefix: prefix }))));

    expect(view.getByTestId(phoneId)).toBeTruthy();
    if (role === "customer") expect(view.queryByText(i18n.t("profile.account.phonePrivateHint"))).toBeNull();
    else expect(view.getByText(i18n.t("profile.account.phonePrivateHint"))).toBeTruthy();

    await fireEvent.changeText(view.getByTestId(phoneId), "810000");
    await fireEvent.press(view.getByTestId(saveId));
    expect(view.getByText(i18n.t("auth.validation.phone"))).toBeTruthy();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("professional avatar upload calls onAvatarUploaded with server bio and invalidates both keys", async () => {
    const client = makeClient();
    const invalidateSpy = jest.spyOn(client, "invalidateQueries");
    const view = await render(wrap(React.createElement(ProfessionalAccountScreen), client));

    await waitFor(() => expect(view.getByTestId("professional-bio").props.value).toBe("Bio inicial"));
    await fireEvent.changeText(view.getByTestId("professional-bio"), "Rascunho não salvo");
    await fireEvent.press(view.getByTestId("account-avatar"));

    await waitFor(() => expect(uploadMyAvatar).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(updateMyProfessionalProfile).toHaveBeenCalledWith(mockSupabase, {
      avatarUrl: "https://cdn.example.com/u1/avatar-1.jpg",
      bio: "Bio inicial",
    }));
    await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["my-profile"] }));
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["my-professional-profile"] });
  });

  it("invalidates my-profile and shows error when photo uploaded but professional card update fails", async () => {
    jest.mocked(updateMyProfessionalProfile).mockRejectedValueOnce(new Error("card sync failed"));
    const client = makeClient();
    const invalidateSpy = jest.spyOn(client, "invalidateQueries");
    const view = await render(wrap(React.createElement(ProfessionalAccountScreen), client));

    await waitFor(() => expect(view.getByTestId("professional-name").props.children).toBe("Bia Pro"));
    await fireEvent.press(view.getByTestId("account-avatar"));

    await waitFor(() => expect(view.getByText(i18n.t("profile.account.photoError"))).toBeTruthy());
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["my-profile"] });
  });

  it("invalid avatar size shows photoInvalid and does not upload", async () => {
    jest.mocked(ImageManipulator.manipulateAsync).mockResolvedValueOnce({ base64: TINY_BASE64, uri: "file:///tiny.jpg" } as never);
    const view = await render(wrap(React.createElement(ProfessionalAccountScreen)));

    await waitFor(() => expect(view.getByTestId("professional-name").props.children).toBe("Bia Pro"));
    await fireEvent.press(view.getByTestId("account-avatar"));

    await waitFor(() => expect(view.getByText(i18n.t("profile.account.photoInvalid"))).toBeTruthy());
    expect(uploadMyAvatar).not.toHaveBeenCalled();
    expect(updateMyProfessionalProfile).not.toHaveBeenCalled();
  });

  it("customer phone uses shop fallback only when account lacks phone, preserves odd stored number, validates edits, and invalidates both keys", async () => {
    mockProfileState = { ...mockProfileState, data: { ...mockProfileState.data, fullName: "Ana Conta", phone: null } };
    jest.mocked(listMyCustomers).mockResolvedValue([{ fullName: "Ana Loja", phone: "8133334444" } as never]);
    const view = await render(wrap(React.createElement(CustomerAccountScreen)));

    await waitFor(() => expect(view.getByTestId("profile-phone").props.value).toBe("(81) 3333-4444"));
    expect(view.getByTestId("profile-name").props.value).toBe("Ana Conta");
    await view.unmount();

    // When account already has a phone, shop record does not overwrite it.
    mockProfileState = { ...mockProfileState, data: { ...mockProfileState.data, fullName: "Ana Conta", phone: "11999990000" } };
    const view2 = await render(wrap(React.createElement(CustomerAccountScreen)));

    await waitFor(() => expect(view2.getByTestId("profile-phone").props.value).toBe("(11) 99999-0000"));
    await view2.unmount();

    // Odd stored number sent back unchanged succeeds; edited invalid number shows error without calling onSave.
    mockProfileState = { ...mockProfileState, data: { ...mockProfileState.data, fullName: "Ana Conta", phone: "14155550100" } };
    const client = makeClient();
    const invalidateSpy = jest.spyOn(client, "invalidateQueries");
    const view3 = await render(wrap(React.createElement(CustomerAccountScreen), client));

    await fireEvent.press(view3.getByTestId("profile-save"));
    await waitFor(() => expect(updateMyProfile).toHaveBeenCalledWith(mockSupabase, { fullName: "Ana Conta", nickname: "Ana", phone: "14155550100" }));
    await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["my-customers"] }));
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["my-profile"] });

    jest.mocked(updateMyProfile).mockClear();
    await fireEvent.changeText(view3.getByTestId("profile-phone"), "810000");
    await fireEvent.press(view3.getByTestId("profile-save"));
    expect(view3.getByText(i18n.t("auth.validation.phone"))).toBeTruthy();
    expect(updateMyProfile).not.toHaveBeenCalled();
  });

  it("email card validates address, disables send button when invalid, shows emailSent and closes form on success", async () => {
    const view = await render(wrap(React.createElement(AccountDetailsScreen, baseProps())));

    await fireEvent.press(view.getByTestId("account-change-email"));
    await fireEvent.changeText(view.getByTestId("account-new-email"), "not-an-email");
    expect(view.getByText(i18n.t("profile.account.emailInvalid"))).toBeTruthy();
    expect(view.getByTestId("account-send-link").props.accessibilityState?.disabled).toBe(true);

    await fireEvent.changeText(view.getByTestId("account-new-email"), "nova@example.com");
    expect(view.getByTestId("account-send-link").props.accessibilityState?.disabled).toBeFalsy();
    await fireEvent.press(view.getByTestId("account-send-link"));

    await waitFor(() => expect(changeEmail).toHaveBeenCalledWith(mockSupabase, "nova@example.com"));
    await waitFor(() => expect(view.getByText(i18n.t("profile.account.emailSent", { email: "nova@example.com" }))).toBeTruthy());
    expect(view.queryByTestId("account-new-email")).toBeNull();
  });

  it("renders the dark band with a single back button and never shows sign-in", async () => {
    mockSession = null;
    const view = await render(wrap(React.createElement(AccountDetailsScreen, baseProps())));

    const band = view.getByTestId("shop-hub-band");
    expect(view.getAllByTestId("back")).toHaveLength(1);
    expect(within(band).queryByTestId("visitor-sign-in")).toBeNull();
    await fireEvent.press(within(band).getByTestId("back"));
    expect(mockBack).toHaveBeenCalledTimes(1);
  });
});
