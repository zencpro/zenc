jest.mock("expo-image-picker", () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock("expo-image-manipulator", () => ({ manipulateAsync: jest.fn(), SaveFormat: { JPEG: "jpeg", PNG: "png" } }));

import * as ImageManipulator from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";

import { pickShopLogo } from "../../src/features/shops/pick-photo";

const picked = (width: number, height: number) => jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({ assets: [{ height, uri: "file://logo.png", width }], canceled: false } as never);
// A file of exactly this many bytes, each one telling which call produced it.
const file = (bytes: number, mark: number) => ({ base64: Buffer.alloc(bytes, mark).toString("base64") });
const produced = () => jest.mocked(ImageManipulator.manipulateAsync).mock.calls.map(([, actions]) => actions);
const MB = 1024 * 1024;

describe("pickShopLogo", () => {
  beforeEach(() => jest.resetAllMocks());

  it("keeps the proportions with the largest side at 1024, as a PNG, with no editor and no crop", async () => {
    picked(3000, 1000);
    jest.mocked(ImageManipulator.manipulateAsync).mockResolvedValue(file(500, 7) as never);

    const logo = await pickShopLogo();

    expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledWith({ allowsEditing: false, mediaTypes: ["images"] });
    expect(produced()).toEqual([[{ resize: { width: 1024 } }]]);
    expect(ImageManipulator.manipulateAsync).toHaveBeenCalledWith("file://logo.png", expect.anything(), { base64: true, format: "png" });
    expect(new Uint8Array(logo as ArrayBuffer)).toEqual(new Uint8Array(500).fill(7));
  });

  it("limits the height of a tall one and never enlarges a small one", async () => {
    picked(500, 2000);
    jest.mocked(ImageManipulator.manipulateAsync).mockResolvedValue(file(500, 1) as never);
    await pickShopLogo();
    picked(300, 120);
    await pickShopLogo();

    expect(produced()).toEqual([[{ resize: { height: 1024 } }], []]);
  });

  it("makes a PNG over the limit smaller until it fits, instead of refusing it", async () => {
    picked(2000, 1000);
    jest.mocked(ImageManipulator.manipulateAsync).mockResolvedValueOnce(file(3 * MB, 1) as never).mockResolvedValueOnce(file(MB, 2) as never);

    const logo = await pickShopLogo();

    expect(produced()).toEqual([[{ resize: { width: 1024 } }], [{ resize: { width: 768 } }]]);
    expect((logo as ArrayBuffer).byteLength).toBe(MB);
  });

  it("gives up only when nothing reasonable fits, or nothing came out", async () => {
    picked(2000, 2000);
    jest.mocked(ImageManipulator.manipulateAsync).mockResolvedValue(file(3 * MB, 1) as never);
    await expect(pickShopLogo()).resolves.toBe("invalid");
    jest.mocked(ImageManipulator.manipulateAsync).mockResolvedValue({ base64: "" } as never);
    await expect(pickShopLogo()).resolves.toBe("invalid");
  });

  it("answers null when the owner cancels", async () => {
    jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({ assets: null, canceled: true } as never);

    await expect(pickShopLogo()).resolves.toBeNull();
  });
});
