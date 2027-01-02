import { fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { Platform } from "react-native";

import { MenuBlock } from "../../src/components/domain/MenuBlock";
import { useBookForMe } from "../../src/features/shops/use-book-for-me";
import i18n from "../../src/i18n";

const mockPush = jest.fn();
const mockOpenHub = jest.fn();
const ME = { active: true, id: "me", name: "Ana" };
const COLLEAGUE = { active: true, id: "bia", name: "Bia" };
type Team = { data?: { id: string }[]; isError?: boolean };
let mockTeam: Team = {};
let mockWorkPlace: { professionalId: string | null } | undefined;
let mockShop: { id: string; name: string; selfBooking?: boolean } | null = null;
let mockSetupPending = false;

jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock("@tanstack/react-query", () => ({ ...jest.requireActual("@tanstack/react-query"), useQuery: () => mockTeam }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ supabase: {} }) }));
jest.mock("../../src/features/shops/use-open-hub", () => ({ useOpenHub: () => mockOpenHub }));
jest.mock("../../src/features/shops/my-shop", () => ({ useMyWorkPlace: () => ({ data: mockWorkPlace }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useOptionalCurrentShop: () => ({ shop: mockShop }) }));
jest.mock("../../src/features/setup/use-setup-pending", () => ({ useSetupPending: () => mockSetupPending }));

function Host() {
  const { item, popup } = useBookForMe();

  return React.createElement(React.Fragment, null, item ? React.createElement(MenuBlock, { items: [item] }) : null, popup);
}
const open = async () => {
  const view = await render(React.createElement(Host));
  await fireEvent.press(view.getByTestId("menu-book-for-me"));

  return view;
};

describe("Agendar para mim", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    jest.replaceProperty(Platform, "OS", "web");
    mockTeam = { data: [ME, COLLEAGUE] };
    mockWorkPlace = { professionalId: "me" };
    mockShop = { id: "s1", name: "Barbearia do Zé" };
    mockSetupPending = false;
  });
  afterEach(() => jest.restoreAllMocks());

  it("asks where, with the business by its own name", async () => {
    const view = await open();

    expect(view.getByText("Onde você quer agendar?")).toBeTruthy();
    expect(view.getByText("Barbearia do Zé")).toBeTruthy();
    expect(view.getByText("Onde você trabalha")).toBeTruthy();
    expect(view.getByText("Em outro estabelecimento")).toBeTruthy();
    expect(mockPush).not.toHaveBeenCalled();
    expect(mockOpenHub).not.toHaveBeenCalled();
  });

  it("the own business starts the booking and closes the window", async () => {
    const view = await open();
    await fireEvent.press(view.getByTestId("menu-book-here"));

    expect(mockPush).toHaveBeenCalledWith("/book");
    expect(view.queryByTestId("book-for-me-popup")).toBeNull();
  });

  it("another business opens the hub and closes the window", async () => {
    const view = await open();
    await fireEvent.press(view.getByTestId("menu-book-elsewhere"));

    expect(mockOpenHub).toHaveBeenCalledTimes(1);
    expect(mockPush).not.toHaveBeenCalled();
    expect(view.queryByTestId("book-for-me-popup")).toBeNull();
  });

  it.each(["book-for-me-popup-close", "book-for-me-popup-backdrop"])("%s closes it and goes nowhere", async (testID) => {
    const view = await open();
    await fireEvent.press(view.getByTestId(testID));

    expect(view.queryByTestId("book-for-me-popup")).toBeNull();
    expect(mockPush).not.toHaveBeenCalled();
    expect(mockOpenHub).not.toHaveBeenCalled();
  });

  const nobody: [string, () => void][] = [
    ["only oneself on the team", () => { mockTeam = { data: [ME] }; }],
    ["an empty team", () => { mockTeam = { data: [] }; }],
    ["online booking off", () => { mockShop = { id: "s1", name: "Barbearia do Zé", selfBooking: false }; }],
    ["the setup not finished", () => { mockSetupPending = true; }],
    ["no business loaded", () => { mockShop = null; }],
  ];
  const unknown: [string, () => void][] = [
    ["the team still loading", () => { mockTeam = {}; }],
    ["the team failed", () => { mockTeam = { isError: true }; }],
    ["who oneself is still unknown", () => { mockWorkPlace = undefined; }],
  ];

  it.each(nobody)("web, %s: no window, the hub", async (_name, arrange) => {
    arrange();
    const view = await open();

    expect(view.queryByTestId("book-for-me-popup")).toBeNull();
    expect(mockOpenHub).toHaveBeenCalledTimes(1);
  });

  it.each(unknown)("web, %s: the window", async (_name, arrange) => {
    arrange();

    expect((await open()).getByTestId("book-for-me-popup")).toBeTruthy();
  });

  it("an owner who does not serve books with anybody of the team", async () => {
    mockWorkPlace = { professionalId: null };
    mockTeam = { data: [COLLEAGUE] };

    expect((await open()).getByTestId("book-for-me-popup")).toBeTruthy();
  });

  it("the installed app goes straight to the booking", async () => {
    jest.replaceProperty(Platform, "OS", "android");
    const view = await open();

    expect(mockPush).toHaveBeenCalledWith("/book");
    expect(view.queryByTestId("book-for-me-popup")).toBeNull();
    expect(mockOpenHub).not.toHaveBeenCalled();
  });

  it.each([...nobody, ...unknown])("the installed app, %s: no row", async (_name, arrange) => {
    jest.replaceProperty(Platform, "OS", "android");
    arrange();

    expect((await render(React.createElement(Host))).queryByTestId("menu-book-for-me")).toBeNull();
  });
});
