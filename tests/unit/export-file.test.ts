import { Platform, Share } from "react-native";

const mockCreate = jest.fn();
const mockWrite = jest.fn().mockResolvedValue(undefined);
const mockFiles: Array<{ base: unknown; name: string }> = [];
const mockShareAsync = jest.fn().mockResolvedValue(undefined);

jest.mock("expo-file-system", () => ({
  File: class {
    uri: string;
    create = mockCreate;
    write = mockWrite;
    constructor(base: unknown, name: string) {
      mockFiles.push({ base, name });
      this.uri = `file:///cache/${name}`;
    }
  },
  Paths: { cache: "cache-dir" },
}));
jest.mock("expo-sharing", () => ({ shareAsync: (...args: unknown[]) => mockShareAsync(...args) }));

import { saveExportFile } from "../../src/features/account/export-file";

const file = { content: "{}", filename: "data.json", mimeType: "application/json" };

describe("saveExportFile", () => {
  afterEach(() => jest.restoreAllMocks());

  beforeEach(() => { jest.clearAllMocks(); mockFiles.length = 0; });

  it("writes a real file and shares it on native platforms (not the text as a message)", async () => {
    Platform.OS = "ios";
    const share = jest.spyOn(Share, "share");

    await saveExportFile(file);

    expect(share).not.toHaveBeenCalled();
    expect(mockFiles).toEqual([{ base: "cache-dir", name: "data.json" }]);
    expect(mockCreate).toHaveBeenCalledWith({ overwrite: true });
    expect(mockWrite).toHaveBeenCalledWith("{}");
    expect(mockShareAsync).toHaveBeenCalledWith("file:///cache/data.json", { UTI: "public.json", mimeType: "application/json" });
  });

  it.each([
    ["revenue.csv", "text/csv;charset=utf-8", "public.comma-separated-values-text", "text/csv"],
    ["events.ics", "text/calendar", "public.calendar-event", "text/calendar"],
  ])("shares %s with its own type", async (filename, mimeType, uti, type) => {
    Platform.OS = "android";

    await saveExportFile({ content: "x", filename, mimeType });

    expect(mockShareAsync).toHaveBeenCalledWith(`file:///cache/${filename}`, { UTI: uti, mimeType: type });
  });

  it("downloads a Blob through an anchor on web", async () => {
    Platform.OS = "web";
    const click = jest.fn();
    const anchor = { click } as unknown as HTMLAnchorElement;
    (globalThis as { document?: unknown }).document = { createElement: jest.fn(() => anchor) };
    (globalThis as { URL: unknown }).URL = { createObjectURL: jest.fn(() => "blob:1"), revokeObjectURL: jest.fn() };

    await saveExportFile(file);

    expect(anchor.download).toBe("data.json");
    expect(anchor.href).toBe("blob:1");
    expect(click).toHaveBeenCalled();
  });
});
