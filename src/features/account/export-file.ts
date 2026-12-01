import { Platform } from "react-native";

type ExportFile = { content: string; filename: string; mimeType: string };

// iOS needs the type identifier of the file to offer the right apps; Android uses the mime type.
const UTI: Record<string, string> = {
  "application/json": "public.json",
  "text/calendar": "public.calendar-event",
  "text/csv": "public.comma-separated-values-text",
};

// Web downloads the file; native writes it to the cache and opens the share sheet with the file itself (sharing the text as a message would send the
// CSV or JSON as a text message instead of a file).
export async function saveExportFile(file: ExportFile) {
  if (Platform.OS !== "web") {
    // Native modules are required lazily so the web bundle never loads them (a dynamic import() is not supported by Jest here).
    /* eslint-disable @typescript-eslint/no-require-imports */
    const { File, Paths } = require("expo-file-system") as typeof import("expo-file-system");
    const Sharing = require("expo-sharing") as typeof import("expo-sharing");
    /* eslint-enable @typescript-eslint/no-require-imports */
    const mimeType = file.mimeType.split(";")[0].trim();
    const target = new File(Paths.cache, file.filename);

    target.create({ overwrite: true });
    await target.write(file.content);
    await Sharing.shareAsync(target.uri, { UTI: UTI[mimeType], mimeType });
    return;
  }

  const url = URL.createObjectURL(new Blob([file.content], { type: file.mimeType }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = file.filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
