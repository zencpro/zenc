import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";

const ROOT = join(__dirname, "..", "..");

const SKIP_ROUTES = new Set(["app/legal.tsx", "app/index.tsx"]);
const ALLOW_NO_BAND = new Set(["src/features/hub/HubScreen.tsx"]);
const ALLOW_TOP_EDGE = new Set(["src/components/ui/Screen.tsx", "src/features/hub/HubScreen.tsx"]);
const BAND_IMPL_FILES = new Set([
  "src/components/domain/AppBand.tsx",
  "src/components/domain/BandScreen.tsx",
  "src/components/domain/TabScreen.tsx",
]);
const BAND_TAGS = new Set(["AppBand", "AppBandFrame", "BandScreen", "TabScreen"]);
const WRAPPER_TAGS = new Set(["BandScreen", "TabScreen"]);

type FsAdapter = {
  exists: (file: string) => boolean;
  read: (file: string) => string;
};

type JsxTag = {
  attrs: string;
  kind: "close" | "open" | "self";
  name: string;
};

function stripComments(source: string): string {
  let out = "";
  let i = 0;
  let quote: string | null = null;

  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];

    if (quote) {
      out += ch;
      if (ch === "\\" && i + 1 < source.length) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      i += 1;
      continue;
    }

    if (ch === "\"" || ch === "'" || ch === "`") {
      quote = ch;
      out += ch;
      i += 1;
      continue;
    }

    if (ch === "/" && next === "/") {
      while (i < source.length && source[i] !== "\n") i += 1;
      continue;
    }

    if (ch === "/" && next === "*") {
      i += 2;
      while (i < source.length && !(source[i] === "*" && source[i + 1] === "/")) i += 1;
      i += 2;
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

function resolveModule(fromFile: string, specifier: string, exists: (file: string) => boolean): string | null {
  if (!specifier.startsWith(".")) return null;
  const base = posix.normalize(posix.join(posix.dirname(fromFile), specifier));
  const candidates = [base, `${base}.tsx`, `${base}.ts`, `${base}/index.tsx`, `${base}/index.ts`];

  for (const candidate of candidates) {
    if (exists(candidate)) return candidate;
  }

  return null;
}

function findReExportTarget(code: string, fromFile: string, exists: (file: string) => boolean): string | null {
  const match = code.match(/export\s+\{\s*(?:[A-Za-z0-9_]+\s+as\s+)?default\s*\}\s+from\s+["']([^"']+)["']/);
  if (!match) return null;

  return resolveModule(fromFile, match[1], exists);
}

type ImportRef = {
  exported: string;
  file: string;
};

function parseLocalImports(code: string, fromFile: string, exists: (file: string) => boolean): Map<string, ImportRef> {
  const map = new Map<string, ImportRef>();
  const pattern = /import\s+(?!type\s)([\s\S]*?)\s+from\s+["']([^"']+)["']/g;

  for (const match of code.matchAll(pattern)) {
    const clause = match[1].trim();
    const target = resolveModule(fromFile, match[2], exists);
    if (!target) continue;

    const namedMatch = clause.match(/\{([^}]+)\}/);
    if (namedMatch) {
      for (const raw of namedMatch[1].split(",")) {
        const cleaned = raw.trim().replace(/^type\s+/, "");
        if (!cleaned) continue;
        const asMatch = cleaned.match(/^([A-Za-z0-9_]+)\s+as\s+([A-Za-z0-9_]+)$/);
        if (asMatch) map.set(asMatch[2], { exported: asMatch[1], file: target });
        else map.set(cleaned, { exported: cleaned, file: target });
      }
    }

    const defaultPart = clause.replace(/\{[^}]*\}/, "").replace(",", "").trim();
    if (/^[A-Z][A-Za-z0-9_]*$/.test(defaultPart)) {
      map.set(defaultPart, { exported: "default", file: target });
    }
  }

  return map;
}

function extractDeclarationBody(code: string, exported: string): string | null {
  const patterns = exported === "default"
    ? [/export\s+default\s+function(?:\s+[A-Za-z0-9_]+)?\s*\(/]
    : [
      new RegExp(`export\\s+function\\s+${exported}\\s*\\(`),
      new RegExp(`export\\s+const\\s+${exported}\\b[^=]*=`),
    ];

  for (const pattern of patterns) {
    const match = code.match(pattern);
    if (!match || match.index === undefined) continue;
    const bodyStart = code.indexOf("{", match.index + match[0].length - 1);
    if (bodyStart === -1) continue;
    // Also handle arrow functions returning JSX without braces: export const Foo = () => <View />;
    const arrowIdx = code.indexOf("=>", match.index);
    if (arrowIdx !== -1 && arrowIdx < bodyStart) {
      const semi = code.indexOf(";", arrowIdx);
      return code.slice(match.index, semi === -1 ? code.length : semi + 1);
    }

    let depth = 0;
    let quote: string | null = null;
    for (let i = bodyStart; i < code.length; i += 1) {
      const ch = code[i];
      if (quote) {
        if (ch === "\\") {
          i += 1;
          continue;
        }
        if (ch === quote) quote = null;
        continue;
      }
      if (ch === "\"" || ch === "'" || ch === "`") {
        quote = ch;
        continue;
      }
      if (ch === "{") depth += 1;
      else if (ch === "}") {
        depth -= 1;
        if (depth === 0) return code.slice(match.index, i + 1);
      }
    }
  }

  return null;
}

function extractJsxTags(code: string, trackedNames?: Set<string>): JsxTag[] {
  const tags: JsxTag[] = [];
  let i = 0;

  while (i < code.length) {
    if (code[i] !== "<") {
      i += 1;
      continue;
    }

    const isClose = code[i + 1] === "/";
    const start = isClose ? i + 2 : i + 1;
    let end = start;
    while (end < code.length && /[A-Za-z0-9_.]/.test(code[end])) end += 1;
    const name = code.slice(start, end);

    if (!name || !/^[A-Z]/.test(name)) {
      i += 1;
      continue;
    }
    if (trackedNames && !trackedNames.has(name)) {
      i = end;
      continue;
    }

    if (isClose) {
      const closeEnd = code.indexOf(">", end);
      if (closeEnd === -1) break;
      tags.push({ attrs: "", kind: "close", name });
      i = closeEnd + 1;
      continue;
    }

    const afterName = code[end] ?? "";
    if (!/[\s/>]/.test(afterName)) {
      i = end;
      continue;
    }

    // Walk attributes respecting braces and quoted strings.
    let j = end;
    let braces = 0;
    let quote: string | null = null;
    while (j < code.length) {
      const ch = code[j];
      if (quote) {
        if (ch === "\\") {
          j += 2;
          continue;
        }
        if (ch === quote) quote = null;
        j += 1;
        continue;
      }
      if (ch === "\"" || ch === "'" || ch === "`") {
        quote = ch;
        j += 1;
        continue;
      }
      if (ch === "{") {
        braces += 1;
        j += 1;
        continue;
      }
      if (ch === "}") {
        braces = Math.max(0, braces - 1);
        j += 1;
        continue;
      }
      if (braces === 0 && ch === ">") break;
      j += 1;
    }

    if (j >= code.length) break;
    const rawAttrs = code.slice(end, j);
    const trimmed = rawAttrs.trimEnd();
    const isSelf = trimmed.endsWith("/");
    tags.push({
      attrs: isSelf ? trimmed.slice(0, -1) : rawAttrs,
      kind: isSelf ? "self" : "open",
      name,
    });
    i = j + 1;
  }

  return tags;
}

function fileUsesBand(file: string, fs: FsAdapter, seen = new Set<string>()): boolean {
  if (seen.has(file)) return false;
  seen.add(file);
  if (ALLOW_NO_BAND.has(file)) return true;
  if (!fs.exists(file)) return false;

  const code = stripComments(fs.read(file));
  const reExport = findReExportTarget(code, file, fs.exists);
  if (reExport) return fileUsesBand(reExport, fs, seen);

  const tags = extractJsxTags(code, WRAPPER_TAGS);
  if (tags.some((tag) => tag.kind !== "close")) return true;

  const imports = parseLocalImports(code, file, fs.exists);
  const usedTags = extractJsxTags(code, new Set(imports.keys()));
  for (const tag of usedTags) {
    if (tag.kind === "close") continue;
    const ref = imports.get(tag.name);
    if (ref && fileUsesBand(ref.file, fs, seen)) return true;
  }

  return false;
}

function symbolRendersAnyBand(file: string, exported: string, fs: FsAdapter, seen = new Set<string>()): boolean {
  const key = `${file}#${exported}`;
  if (seen.has(key) || BAND_IMPL_FILES.has(file) || !fs.exists(file)) return false;
  seen.add(key);

  const code = stripComments(fs.read(file));
  const reExport = findReExportTarget(code, file, fs.exists);
  if (reExport && exported === "default") return symbolRendersAnyBand(reExport, "default", fs, seen);

  const scope = extractDeclarationBody(code, exported) ?? code;
  if (extractJsxTags(scope, BAND_TAGS).some((tag) => tag.kind !== "close")) return true;

  const imports = parseLocalImports(code, file, fs.exists);
  const usedTags = extractJsxTags(scope, new Set(imports.keys()));
  for (const tag of usedTags) {
    if (tag.kind === "close") continue;
    const ref = imports.get(tag.name);
    if (ref && symbolRendersAnyBand(ref.file, ref.exported, fs, seen)) return true;
  }

  return false;
}

function findMissingBand(routes: string[], fs: FsAdapter): string[] {
  return routes.filter((route) => {
    if (SKIP_ROUTES.has(route)) return false;
    if (route.endsWith("/_layout.tsx") || route.endsWith("_layout.tsx") || route.endsWith("+html.tsx")) return false;

    return !fileUsesBand(route, fs);
  });
}

function findBadScreenEdges(files: string[], fs: FsAdapter): string[] {
  const issues: string[] = [];
  const screenOnly = new Set(["Screen"]);

  for (const file of files) {
    if (ALLOW_TOP_EDGE.has(file)) continue;
    const code = stripComments(fs.read(file));
    for (const tag of extractJsxTags(code, screenOnly)) {
      if (tag.kind === "close") continue;
      if (!/\bedges\s*=/.test(tag.attrs)) {
        issues.push(`${file}: <Screen> missing edges`);
      } else if (/edges\s*=\s*\{[^}]*["']top["']/.test(tag.attrs)) {
        issues.push(`${file}: <Screen> includes "top" edge`);
      }
    }
  }

  return issues;
}

function findDoubleBands(files: string[], fs: FsAdapter): string[] {
  const issues: string[] = [];

  for (const file of files) {
    if (BAND_IMPL_FILES.has(file)) continue;
    const code = stripComments(fs.read(file));
    const imports = parseLocalImports(code, file, fs.exists);
    const tracked = new Set([...BAND_TAGS, ...imports.keys()]);
    const tags = extractJsxTags(code, tracked);

    const openBands: string[] = [];
    for (const tag of tags) {
      if (tag.kind === "close") {
        if (WRAPPER_TAGS.has(tag.name)) {
          const idx = openBands.lastIndexOf(tag.name);
          if (idx !== -1) openBands.splice(idx, 1);
        }
        continue;
      }

      if (BAND_TAGS.has(tag.name)) {
        if (openBands.length > 0) {
          issues.push(`${file}: <${tag.name}> nested inside <${openBands[openBands.length - 1]}>`);
        }
        if (tag.kind === "open" && WRAPPER_TAGS.has(tag.name)) {
          openBands.push(tag.name);
        }
        continue;
      }

      if (openBands.length > 0) {
        const ref = imports.get(tag.name);
        if (ref && !BAND_IMPL_FILES.has(ref.file) && symbolRendersAnyBand(ref.file, ref.exported, fs)) {
          issues.push(`${file}: <${tag.name}> (${ref.file}) renders a second band inside <${openBands[openBands.length - 1]}>`);
        }
      }
    }
  }

  return issues;
}

function listTsx(dir: string, prefix: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    const rel = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) results.push(...listTsx(full, rel));
    else if (entry.name.endsWith(".tsx")) results.push(rel);
  }

  return results;
}

function makeVirtualFs(files: Record<string, string>): FsAdapter {
  const map = new Map(Object.entries(files));

  return {
    exists: (file) => map.has(file),
    read: (file) => map.get(file) ?? "",
  };
}

const repoFs: FsAdapter = {
  exists: (file) => existsSync(join(ROOT, file)),
  read: (file) => readFileSync(join(ROOT, file), "utf8"),
};

describe("universal band guard", () => {
  it("every route under app/ renders BandScreen or TabScreen (directly, by re-export, or delegated)", () => {
    const routes = listTsx(join(ROOT, "app"), "app");
    expect(findMissingBand(routes, repoFs)).toEqual([]);
  });

  it("no <Screen> outside HubScreen/Screen asks for top edge or omits edges", () => {
    const files = [...listTsx(join(ROOT, "app"), "app"), ...listTsx(join(ROOT, "src"), "src")];
    expect(findBadScreenEdges(files, repoFs)).toEqual([]);
  });

  it("no screen renders a second band directly or through a delegated component", () => {
    const files = [...listTsx(join(ROOT, "app"), "app"), ...listTsx(join(ROOT, "src"), "src")];
    expect(findDoubleBands(files, repoFs)).toEqual([]);
  });

  describe("proves the guard bites on made-up sources", () => {
    it("fails a route with no BandScreen or TabScreen", () => {
      const fs = makeVirtualFs({
        "app/plain.tsx": "export default function Plain() { return <View />; }",
      });
      expect(findMissingBand(["app/plain.tsx"], fs)).toEqual(["app/plain.tsx"]);
    });

    it("follows re-exports and delegated components for missing bands", () => {
      const fs = makeVirtualFs({
        "app/bad-reexport.tsx": 'export { default } from "../src/features/Bad";',
        "app/good-reexport.tsx": 'export { default } from "../src/features/Good";',
        "app/good-delegate.tsx": 'import { Good } from "../src/features/Good";\nexport default function Page() { return <Good />; }',
        "src/features/Bad.tsx": "export default function Bad() { return <View />; }",
        "src/features/Good.tsx": 'export function Good() { return <BandScreen><View /></BandScreen>; }\nexport default Good;',
      });
      expect(findMissingBand(["app/bad-reexport.tsx", "app/good-reexport.tsx", "app/good-delegate.tsx"], fs)).toEqual(["app/bad-reexport.tsx"]);
    });

    it("fails <Screen> asking for top edge or omitting edges, and allows bottom/left/right", () => {
      const fs = makeVirtualFs({
        "app/top.tsx": 'export default function A() { return <Screen edges={["top", "left", "right"]} />; }',
        "app/no-edges.tsx": 'export default function B() { return <Screen className="flex-1" />; }',
        "app/ok.tsx": 'export default function C() { return <Screen edges={["left", "right", "bottom"]} />; }',
      });
      expect(findBadScreenEdges(["app/top.tsx", "app/no-edges.tsx", "app/ok.tsx"], fs)).toEqual([
        'app/top.tsx: <Screen> includes "top" edge',
        "app/no-edges.tsx: <Screen> missing edges",
      ]);
    });

    it("fails direct and delegated second bands inside BandScreen, allows separate branches", () => {
      const fs = makeVirtualFs({
        "app/nested.tsx": "export default function A() { return <BandScreen><BandScreen /></BandScreen>; }",
        "app/nested-app-band.tsx": "export default function B() { return <BandScreen><AppBand /></BandScreen>; }",
        "app/delegated.tsx": 'import { Child } from "../src/Child";\nexport default function C() { return <BandScreen><Child /></BandScreen>; }',
        "app/branches.tsx": "export default function D({ ok }) { if (!ok) return <BandScreen><Text>No</Text></BandScreen>; return <BandScreen><Text>Yes</Text></BandScreen>; }",
        "app/safe-sibling-export.tsx": 'import { SafeNotice } from "../src/Mixed";\nexport default function E() { return <BandScreen><SafeNotice /></BandScreen>; }',
        "app/bad-sibling-export.tsx": 'import { BandGate } from "../src/Mixed";\nexport default function F() { return <BandScreen><BandGate /></BandScreen>; }',
        "src/Child.tsx": "export function Child() { return <BandScreen><Text>Oops</Text></BandScreen>; }",
        "src/Mixed.tsx": "export function SafeNotice() { return <View><Text>Ok</Text></View>; }\nexport function BandGate() { return <BandScreen><Text>Gate</Text></BandScreen>; }",
      });
      expect(findDoubleBands(["app/nested.tsx", "app/nested-app-band.tsx", "app/delegated.tsx", "app/branches.tsx", "app/safe-sibling-export.tsx", "app/bad-sibling-export.tsx"], fs)).toEqual([
        "app/nested.tsx: <BandScreen> nested inside <BandScreen>",
        "app/nested-app-band.tsx: <AppBand> nested inside <BandScreen>",
        "app/delegated.tsx: <Child> (src/Child.tsx) renders a second band inside <BandScreen>",
        "app/bad-sibling-export.tsx: <BandGate> (src/Mixed.tsx) renders a second band inside <BandScreen>",
      ]);
    });
  });
});
