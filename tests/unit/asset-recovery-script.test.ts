import vm from "vm";

import { ASSET_RECOVERY_SCRIPT } from "../../src/lib/web/asset-recovery-script";

type FakeElement = {
  appendChild: (child: FakeElement) => FakeElement;
  attributes: Record<string, string>;
  children: FakeElement[];
  readonly firstChild: FakeElement | null;
  id: string;
  onclick: (() => void) | null;
  removeChild: (child: FakeElement) => FakeElement;
  setAttribute: (name: string, value: string) => void;
  style: { cssText: string };
  tagName: string;
  textContent: string;
  type: string;
};

function makeElement(tagName: string): FakeElement {
  const node: FakeElement = {
    appendChild(child) {
      node.children.push(child);
      return child;
    },
    attributes: {},
    children: [],
    get firstChild() {
      return node.children[0] ?? null;
    },
    id: "",
    onclick: null,
    removeChild(child) {
      const index = node.children.indexOf(child);
      if (index !== -1) node.children.splice(index, 1);
      return child;
    },
    setAttribute(name, value) {
      node.attributes[name] = value;
    },
    style: { cssText: "" },
    tagName: tagName.toUpperCase(),
    textContent: "",
    type: "",
  };
  return node;
}

function findById(node: FakeElement | null, id: string): FakeElement | null {
  if (!node) return null;
  if (node.id === id) return node;
  for (const child of node.children) {
    const match = findById(child, id);
    if (match) return match;
  }
  return null;
}

function makeStorage(initial: Record<string, string> = {}) {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    getItem: jest.fn((key: string) => data.get(key) ?? null),
    setItem: jest.fn((key: string, value: string) => {
      data.set(key, String(value));
    }),
  };
}

type SetupOptions = {
  body?: FakeElement | null;
  booted?: boolean;
  docLang?: string;
  localStorage?: { getItem: (key: string) => string | null; setItem: (key: string, value: string) => void };
  location?: { host?: string; protocol?: string; reload: jest.Mock };
  navLanguage?: string;
  now?: number;
  reload?: jest.Mock;
  sessionStorage?: { getItem: (key: string) => string | null; setItem: (key: string, value: string) => void };
};

function runScript(options: SetupOptions = {}) {
  let errorListener: ((event: unknown) => void) | null = null;
  let errorCapture: boolean | undefined;
  const docListeners: Record<string, Array<() => void>> = {};
  const body = options.body === undefined ? makeElement("body") : options.body;
  const reload = options.reload ?? jest.fn();
  const sessionStorage = options.sessionStorage ?? makeStorage();
  const localStorage = options.localStorage ?? makeStorage();
  const document: {
    addEventListener: jest.Mock;
    body: FakeElement | null;
    createElement: jest.Mock;
    documentElement: { lang: string };
    getElementById: jest.Mock;
  } = {
    addEventListener: jest.fn((type: string, listener: () => void) => {
      docListeners[type] = docListeners[type] ?? [];
      docListeners[type].push(listener);
    }),
    body,
    createElement: jest.fn((tag: string) => makeElement(tag)),
    documentElement: { lang: options.docLang ?? "" },
    getElementById: jest.fn((id: string): FakeElement | null => findById(document.body, id)),
  };
  const window: Record<string, unknown> = {
    addEventListener: jest.fn((type: string, listener: (event: unknown) => void, capture?: boolean) => {
      if (type === "error") {
        errorListener = listener;
        errorCapture = capture;
      }
    }),
    localStorage,
    location: options.location ?? { host: "shop.example.test", protocol: "https:", reload },
    navigator: { language: options.navLanguage ?? "pt-BR" },
    sessionStorage,
  };
  if (options.booted) window.__zencBooted = true;

  const now = options.now ?? 1_000_000;
  vm.runInNewContext(ASSET_RECOVERY_SCRIPT, {
    Date: { now: () => now },
    document,
    window,
  });

  return {
    docListeners,
    document,
    errorCapture,
    fireError(event: unknown) {
      errorListener?.(event);
    },
    localStorage,
    reload,
    sessionStorage,
    window,
  };
}

function getAlert(body: FakeElement | null) {
  return findById(body, "zenc-asset-recovery");
}

function alertTexts(alert: FakeElement) {
  const card = alert.children[0];
  return {
    body: card.children[1].textContent,
    button: card.children[2],
    title: card.children[0].textContent,
  };
}

describe("ASSET_RECOVERY_SCRIPT", () => {
  it("stays pure ES5 and never uses innerHTML", () => {
    for (const forbidden of ["const ", "let ", "=>", "`", "?.", "??", "inset:", "innerHTML"]) {
      expect(ASSET_RECOVERY_SCRIPT).not.toContain(forbidden);
    }
  });

  it("listens for errors in the capture phase", () => {
    const env = runScript();
    expect(env.errorCapture).toBe(true);
  });

  it("reloads once and records the timestamp on an /_expo/ SyntaxError", () => {
    const env = runScript({ now: 123_456 });

    env.fireError({
      error: { name: "SyntaxError" },
      filename: "https://shop.example.test/_expo/static/js/web/entry-abc.js",
      message: "Uncaught SyntaxError: Unexpected token '<'",
    });

    expect(env.sessionStorage.setItem).toHaveBeenCalledWith("zenc.assetReloadAt", "123456");
    expect(env.reload).toHaveBeenCalledTimes(1);
    expect(getAlert(env.document.body)).toBeNull();
  });

  it("reloads once when an /_expo/ error message reports Unexpected token", () => {
    const env = runScript({ now: 500_000 });

    env.fireError({
      filename: "https://shop.example.test/_expo/static/js/web/entry-abc.js",
      message: "Unexpected token '<'",
    });

    expect(env.reload).toHaveBeenCalledTimes(1);
    expect(env.sessionStorage.setItem).toHaveBeenCalledWith("zenc.assetReloadAt", "500000");
  });

  it("reloads once when an /_expo/ <script> fails to load (404)", () => {
    const env = runScript({ now: 200_000 });

    env.fireError({
      target: { src: "https://shop.example.test/_expo/static/js/web/entry-old.js", tagName: "SCRIPT" },
    });

    expect(env.reload).toHaveBeenCalledTimes(1);
    expect(env.sessionStorage.setItem).toHaveBeenCalledWith("zenc.assetReloadAt", "200000");
  });

  it("skips reload and shows the Portuguese fallback on a second failure within 60 seconds", () => {
    const env = runScript({
      localStorage: makeStorage({ "zenc.language": "pt" }),
      now: 1_060_000,
      sessionStorage: makeStorage({ "zenc.assetReloadAt": "1000000" }),
    });
    env.document.body?.appendChild(makeElement("div"));

    env.fireError({
      target: { src: "https://shop.example.test/_expo/static/js/web/entry-old.js", tagName: "SCRIPT" },
    });

    expect(env.reload).not.toHaveBeenCalled();
    const alert = getAlert(env.document.body);
    expect(alert).not.toBeNull();
    expect(alert?.attributes.role).toBe("alert");
    expect(env.document.body?.children).toHaveLength(1);
    const { body, button, title } = alertTexts(alert!);
    expect(title).toBe("Não foi possível carregar a página");
    expect(body).toBe("O site acabou de ser atualizado ou houve uma falha de conexão.");
    expect(button.textContent).toBe("Recarregar");
    expect(button.type).toBe("button");
    expect(env.document.documentElement.lang).toBe("pt");

    button.onclick?.();
    expect(env.reload).toHaveBeenCalledTimes(1);
  });

  it("picks English and Spanish copy from localStorage or navigator.language", () => {
    const fromStorageEn = runScript({
      localStorage: makeStorage({ "zenc.language": "en" }),
      navLanguage: "pt-BR",
      now: 1_010_000,
      sessionStorage: makeStorage({ "zenc.assetReloadAt": "1000000" }),
    });
    fromStorageEn.fireError({ target: { src: "/_expo/static/js/web/a.js", tagName: "SCRIPT" } });
    expect(alertTexts(getAlert(fromStorageEn.document.body)!).title).toBe("Could not load the page");
    expect(alertTexts(getAlert(fromStorageEn.document.body)!).button.textContent).toBe("Reload");
    expect(fromStorageEn.document.documentElement.lang).toBe("en");

    const fromNavEs = runScript({
      navLanguage: "es-ES",
      now: 1_010_000,
      sessionStorage: makeStorage({ "zenc.assetReloadAt": "1000000" }),
    });
    fromNavEs.fireError({ target: { src: "/_expo/static/js/web/a.js", tagName: "SCRIPT" } });
    expect(alertTexts(getAlert(fromNavEs.document.body)!).title).toBe("No se pudo cargar la página");
    expect(alertTexts(getAlert(fromNavEs.document.body)!).button.textContent).toBe("Recargar");
    expect(fromNavEs.document.documentElement.lang).toBe("es");
  });

  it("reloads again after more than 60 seconds", () => {
    const env = runScript({
      now: 1_060_001,
      sessionStorage: makeStorage({ "zenc.assetReloadAt": "1000000" }),
    });

    env.fireError({ target: { src: "/_expo/static/js/web/entry.js", tagName: "SCRIPT" } });

    expect(env.reload).toHaveBeenCalledTimes(1);
    expect(env.sessionStorage.setItem).toHaveBeenCalledWith("zenc.assetReloadAt", "1060001");
  });

  it("never throws, never reloads, and shows the fallback when sessionStorage throws", () => {
    const throwingStorage = {
      getItem: jest.fn(() => {
        throw new Error("blocked");
      }),
      setItem: jest.fn(() => {
        throw new Error("blocked");
      }),
    };
    const env = runScript({ navLanguage: "en-US", sessionStorage: throwingStorage });

    expect(() => env.fireError({ target: { src: "/_expo/static/js/web/entry.js", tagName: "SCRIPT" } })).not.toThrow();
    expect(env.reload).not.toHaveBeenCalled();
    expect(getAlert(env.document.body)).not.toBeNull();
  });

  it("waits for DOMContentLoaded when document.body is null", () => {
    const env = runScript({
      body: null,
      now: 1_005_000,
      sessionStorage: makeStorage({ "zenc.assetReloadAt": "1000000" }),
    });

    env.fireError({ target: { src: "/_expo/static/js/web/entry.js", tagName: "SCRIPT" } });
    expect(env.docListeners.DOMContentLoaded).toHaveLength(1);

    env.document.body = makeElement("body");
    env.docListeners.DOMContentLoaded[0]();
    expect(getAlert(env.document.body)).not.toBeNull();
  });

  it("ignores errors after the app has booted, non-/_expo/ errors, and non-syntax errors", () => {
    const booted = runScript({ booted: true });
    booted.fireError({ target: { src: "/_expo/static/js/web/entry.js", tagName: "SCRIPT" } });
    expect(booted.reload).not.toHaveBeenCalled();
    expect(getAlert(booted.document.body)).toBeNull();

    const other = runScript();
    other.fireError({ target: { src: "https://cdn.example.test/other.js", tagName: "SCRIPT" } });
    other.fireError({
      error: { name: "SyntaxError" },
      filename: "https://cdn.example.test/other.js",
      message: "Unexpected token '<'",
    });
    other.fireError({
      error: { name: "TypeError" },
      filename: "https://shop.example.test/_expo/static/js/web/entry.js",
      message: "Cannot read properties of undefined",
    });
    expect(other.reload).not.toHaveBeenCalled();
    expect(getAlert(other.document.body)).toBeNull();
  });

  it("handles multiple qualifying errors in one page load only once", () => {
    const env = runScript({ now: 300_000 });

    env.fireError({ target: { src: "/_expo/static/js/web/a.js", tagName: "SCRIPT" } });
    env.fireError({ target: { src: "/_expo/static/js/web/b.js", tagName: "SCRIPT" } });

    expect(env.reload).toHaveBeenCalledTimes(1);
    expect(env.sessionStorage.setItem).toHaveBeenCalledTimes(1);
  });

  it("swallows errors if the fallback reload button throws", () => {
    const env = runScript({
      now: 1_005_000,
      reload: jest.fn(() => {
        throw new Error("denied");
      }),
      sessionStorage: makeStorage({ "zenc.assetReloadAt": "1000000" }),
    });

    env.fireError({ target: { src: "/_expo/static/js/web/entry.js", tagName: "SCRIPT" } });
    const button = alertTexts(getAlert(env.document.body)!).button;
    expect(() => button.onclick?.()).not.toThrow();
  });

  it("does not draw the fallback after DOMContentLoaded when the app booted meanwhile", () => {
    const env = runScript({
      body: null,
      now: 1_005_000,
      sessionStorage: makeStorage({ "zenc.assetReloadAt": "1000000" }),
    });

    env.fireError({ target: { src: "/_expo/static/js/web/entry.js", tagName: "SCRIPT" } });
    env.window.__zencBooted = true;
    env.document.body = makeElement("body");
    const existing = makeElement("div");
    env.document.body.appendChild(existing);
    env.docListeners.DOMContentLoaded[0]();

    expect(getAlert(env.document.body)).toBeNull();
    expect(env.document.body.children).toEqual([existing]);
  });

  it("reloads on Firefox HTML parse errors even without an error object", () => {
    const env = runScript({ now: 400_000 });

    env.fireError({
      filename: "https://shop.example.test/_expo/static/js/web/entry.js",
      message: "SyntaxError: expected expression, got '<'",
    });

    expect(env.reload).toHaveBeenCalledTimes(1);
    expect(env.sessionStorage.setItem).toHaveBeenCalledWith("zenc.assetReloadAt", "400000");
  });

  it("ignores foreign origins, non-prefix /_expo/ paths, non-syntax errors, and JSON.parse errors", () => {
    const env = runScript({ now: 400_000 });

    env.fireError({ target: { src: "https://cdn.example.test/_expo/static/js/web/entry.js", tagName: "SCRIPT" } });
    env.fireError({ target: { src: "https://shop.example.test.evil.test/_expo/static/js/web/entry.js", tagName: "SCRIPT" } });
    env.fireError({ target: { src: "https://shop.example.test/api/x?next=/_expo/entry.js", tagName: "SCRIPT" } });
    env.fireError({
      filename: "https://cdn.example.test/_expo/static/js/web/entry.js",
      message: "Unexpected token '<'",
    });
    env.fireError({
      filename: "https://shop.example.test/assets/_expo/entry.js",
      message: "Unexpected token '<'",
    });
    env.fireError({
      error: { name: "SyntaxError" },
      filename: "https://shop.example.test/_expo/static/js/web/entry.js",
      message: "Unexpected token '<', \"<html>\" is not valid JSON",
    });
    env.fireError({
      filename: "https://shop.example.test/_expo/static/js/web/entry.js",
      message: "Unexpected token '<', \"<html>\" is not valid JSON",
    });
    env.fireError({
      error: { name: "TypeError" },
      filename: "https://shop.example.test/_expo/static/js/web/entry.js",
      message: "Cannot read '<'",
    });

    expect(env.reload).not.toHaveBeenCalled();
    expect(getAlert(env.document.body)).toBeNull();
  });

  it("shows the fallback and does not reload when sessionStorage silently drops writes", () => {
    const forgetfulStorage = {
      getItem: jest.fn(() => null),
      setItem: jest.fn(),
    };
    const env = runScript({ navLanguage: "pt-BR", now: 400_000, sessionStorage: forgetfulStorage });

    env.fireError({ target: { src: "https://shop.example.test/_expo/static/js/web/entry.js", tagName: "SCRIPT" } });

    expect(forgetfulStorage.setItem).toHaveBeenCalledWith("zenc.assetReloadAt", "400000");
    expect(forgetfulStorage.getItem).toHaveBeenCalledTimes(2);
    expect(env.reload).not.toHaveBeenCalled();
    expect(getAlert(env.document.body)).not.toBeNull();
  });
});
