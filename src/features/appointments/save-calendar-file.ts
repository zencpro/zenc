import { saveExportFile } from "../account/export-file";

export const saveCalendarFile = (filename: string, content: string) => saveExportFile({ content, filename, mimeType: "text/calendar" });
