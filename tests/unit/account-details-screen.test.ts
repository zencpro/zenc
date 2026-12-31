import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import * as ImageManipulator from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import React from "react";

import CustomerAccountScreen from "../../app/(customer)/me/account";
import OwnerAccountScreen from "../../app/(owner)/owner-profile/account";
import ProfessionalAccountScreen from "../../app/(professional)/my-profile/account";
import { changeEmail, updateMyProfile, updateMyStaffProfile, uploadMyAvatar } from "../../src/features/account/api";
import { AccountDetailsScreen } from "../../src/features/account/AccountDetailsScreen";
import type { AccountDetailsProps, AccountDraft } from "../../src/features/account/AccountDetailsScreen";
import { listMyCustomers } from "../../src/features/customers/api";
import { getMyProfessionalProfile, updateMyProfessionalProfile } from "../../src/features/professionals/api";
import i18n from "../../src/i18n";

const mockGetPublicUrl = jest.fn(() => ({ data: { publicUrl: "https://cdn.example.com/u1/avatar-1.jpg" } }));
const mockSupabase = { storage: { from: () => ({ getPublicUrl: mockGetPublicUrl }) } };
const mockSession = { user: { email: "ana@example.com", id: "u1" } };
let mockProfileState: { data?: Record<string, unknown> | null; error?: unknown; isLoading?: boolean; refetch?: jest.Mock } = {};

jest.mock("expo-image-picker", () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock("expo-image-manipulator", () => ({ manipulateAsync: jest.fn(), SaveFormat: { JPEG: "jpeg" } }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({ profile: { role: "professional", userId: "u1" }, session: mockSession, supabase: mockSupabase }),
}));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({
  useCurrentShop: () => ({ shop: { id: "shop1" } }),
}));
jest.mock("../../src/features/account/use-my-profile", () => ({ useMyProfile: () => mockProfileState }));
jest.mock("../../src/features/account/api", () => ({
  changeEmail: jest.fn(),
  updateMyProfile: jest.fn(),
  updateMyStaffProfile: jest.fn(),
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

describe("AccountDetailsScreen and role account adapters", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  beforeEach(() => {
    jest.clearAllMocks();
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
    jest.mocked(updateMyStaffProfile).mockResolvedValue(undefined);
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

  it("loading shows skeleton and disables Save", async () => {
    const view = await render(wrap(React.createElement(AccountDetailsScreen, baseProps({ isLoading: true, ready: false }))));

    expect(view.getByTestId("account-avatar-skeleton", { includeHiddenElements: true })).toBeTruthy();
    expect(view.getByTestId("profile-fields-skeleton", { includeHiddenElements: true })).toBeTruthy();
    expect(view.getByTestId("owner-save").props.accessibilityState?.disabled).toBe(true);
  });

  it("load error renders ErrorRetry and calls onRetry", async () => {
    const onRetry = jest.fn();
    const view = await render(wrap(React.createElement(AccountDetailsScreen, baseProps({ loadError: new Error("boom"), onRetry }))));

    expect(view.getByTestId("account-retry")).toBeTruthy();
    await fireEvent.press(view.getByText("Tentar de novo"));
    expect(onRetry).toHaveBeenCalledTimes(1);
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

  it("save waits for invalidations before clearing typed", async () => {
    const client = makeClient();
    const invalidateGate = deferred<void>();
    const invalidateSpy = jest.spyOn(client, "invalidateQueries").mockReturnValue(invalidateGate.promise);
    const onSave = jest.fn().mockResolvedValue(undefined);
    const view = await render(wrap(React.createElement(AccountDetailsScreen, baseProps({ onSave, stored: { fullName: "Ana Old", nickname: "A" } })), client));

    await fireEvent.changeText(view.getByTestId("owner-full-name"), "Ana Edited");
    await fireEvent.press(view.getByTestId("owner-save"));
    await waitFor(() => expect(invalidateSpy).toHaveBeenCalledTimes(1));

    // Updated server data arrives while invalidation is still pending: typed text stays.
    await view.rerender(wrap(React.createElement(AccountDetailsScreen, baseProps({ onSave, stored: { fullName: "Ana Server", nickname: "A" } })), client));
    expect(view.getByTestId("owner-full-name").props.value).toBe("Ana Edited");

    await act(async () => {
      invalidateGate.resolve();
      await invalidateGate.promise;
    });

    await waitFor(() => expect(view.getByTestId("owner-full-name").props.value).toBe("Ana Server"));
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

    await act(async () => {
      void fireEvent.press(saveButton);
      void fireEvent.press(saveButton);
    });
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

  it("owner save disables when fullName is blank and invalidates my-profile only", async () => {
    const client = makeClient();
    const invalidateSpy = jest.spyOn(client, "invalidateQueries");
    const view = await render(wrap(React.createElement(OwnerAccountScreen), client));

    await fireEvent.changeText(view.getByTestId("owner-full-name"), "   ");
    expect(view.getByTestId("owner-save").props.accessibilityState?.disabled).toBe(true);

    await fireEvent.changeText(view.getByTestId("owner-full-name"), "Olivia Owner");
    await fireEvent.changeText(view.getByTestId("owner-nickname"), "Liv");
    await fireEvent.press(view.getByTestId("owner-save"));

    await waitFor(() => expect(updateMyStaffProfile).toHaveBeenCalledWith(mockSupabase, { fullName: "Olivia Owner", nickname: "Liv" }));
    await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["my-profile"] }));
    expect(invalidateSpy).toHaveBeenCalledTimes(1);
  });

  it("professional name is read-only and save sends server avatarUrl plus typed bio", async () => {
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
    await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["my-professional-profile"] }));
    expect(invalidateSpy).toHaveBeenCalledTimes(1);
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
});
