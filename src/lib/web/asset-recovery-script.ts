// Inlined in <head> before Expo's headNodes/bodyNodes (app/+html.tsx). Pure ES5, no innerHTML, cannot throw.
export const ASSET_RECOVERY_SCRIPT = `(function () {
  try {
    var RELOAD_KEY = "zenc.assetReloadAt";
    var LANG_KEY = "zenc.language";
    var WINDOW_MS = 60000;
    var handled = false, waitingBody = false;
    var TEXTS = {
      pt: ["Não foi possível carregar a página", "O site acabou de ser atualizado ou houve uma falha de conexão.", "Recarregar"],
      en: ["Could not load the page", "The site was just updated or there was a connection issue.", "Reload"],
      es: ["No se pudo cargar la página", "El sitio acaba de actualizarse o hubo un problema de conexión.", "Recargar"]
    };

    function pickLang() {
      var stored = "";
      try { stored = window.localStorage.getItem(LANG_KEY) || ""; } catch (_e) {}
      if (stored === "pt" || stored === "en" || stored === "es") return stored;
      var nav = "";
      try { nav = String((window.navigator && window.navigator.language) || "").toLowerCase(); } catch (_e) {}
      var base = nav.split("-")[0].split("_")[0];
      return base === "en" || base === "es" ? base : "pt";
    }

    function renderFallback() {
      try {
        if (window.__zencBooted === true || !document.body || document.getElementById("zenc-asset-recovery")) return;
        var lang = pickLang();
        if (document.documentElement) document.documentElement.lang = lang;
        var copy = TEXTS[lang];
        var box = document.createElement("div");
        box.id = "zenc-asset-recovery";
        box.setAttribute("role", "alert");
        box.style.cssText = "position:fixed;top:0;right:0;bottom:0;left:0;z-index:2147483647;background:#F7F3EE;color:#171412;display:flex;align-items:center;justify-content:center;padding:24px;font-family:system-ui,-apple-system,sans-serif;text-align:center;";
        var card = document.createElement("div");
        card.style.cssText = "max-width:360px;width:100%;";
        var title = document.createElement("h1");
        title.textContent = copy[0];
        title.style.cssText = "font-size:20px;line-height:28px;margin:0 0 8px;font-weight:700;";
        var body = document.createElement("p");
        body.textContent = copy[1];
        body.style.cssText = "font-size:15px;line-height:22px;margin:0 0 20px;color:#564A3D;";
        var btn = document.createElement("button");
        btn.type = "button";
        btn.textContent = copy[2];
        btn.style.cssText = "min-height:44px;padding:0 24px;border-radius:9999px;border:0;background:#171412;color:#FFFFFF;font-size:15px;font-weight:600;cursor:pointer;";
        btn.onclick = function () { try { window.location.reload(); } catch (_e) {} };
        card.appendChild(title); card.appendChild(body); card.appendChild(btn);
        box.appendChild(card);
        while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
        document.body.appendChild(box);
      } catch (_e) {}
    }

    function showFallback() {
      if (document.body) { renderFallback(); return; }
      if (waitingBody || !document.addEventListener) return;
      waitingBody = true;
      document.addEventListener("DOMContentLoaded", renderFallback);
    }

    function isOurExpoScript(raw) {
      if (!raw) return false;
      var s = String(raw);
      if (s.indexOf("/_expo/") === 0) return true;
      var origin = "";
      try {
        if (window.location && window.location.protocol && window.location.host) {
          origin = window.location.protocol + "//" + window.location.host;
        }
      } catch (_e) {}
      if (!origin) return false;
      return s.indexOf(origin + "/_expo/") === 0;
    }

    function shouldRecover(event) {
      if (!event || window.__zencBooted === true) return false;
      var target = event.target;
      var src = target && target.tagName === "SCRIPT" ? target.src : "";
      if (isOurExpoScript(src)) return true;
      if (!isOurExpoScript(event.filename)) return false;
      var err = event.error;
      var msg = event.message ? String(event.message) : "";
      var isSyntax = !err || !err.name || err.name === "SyntaxError";
      return isSyntax && msg.indexOf("<") !== -1 && !/json/i.test(msg);
    }

    window.addEventListener("error", function (event) {
      try {
        if (handled || !shouldRecover(event)) return;
        handled = true;
        var now = Date.now();
        var reloaded = false;
        try {
          var s = window.sessionStorage;
          var prev = Number(s.getItem(RELOAD_KEY) || 0);
          if (!prev || now - prev > WINDOW_MS || prev > now) {
            var stamp = String(now);
            s.setItem(RELOAD_KEY, stamp);
            if (s.getItem(RELOAD_KEY) === stamp) {
              window.location.reload();
              reloaded = true;
            }
          }
        } catch (_e) {}
        if (!reloaded) showFallback();
      } catch (_e) {}
    }, true);
  } catch (_e) {}
})();`;
