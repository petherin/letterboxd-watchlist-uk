/* UI for Watchlist UK. Kept in its own file so the page can use a strict Content-Security-Policy. */
(() => {
  const C = window.WatchlistCore;
  const $ = (id) => document.getElementById(id);
  const KEY = "wl-uk-key", CACHE = "wl-uk-cache";
  const safeGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const safeSet = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
  const safeDel = (k) => { try { localStorage.removeItem(k); } catch {} };

  $("key").value = safeGet(KEY) || "";

  const FILMS = "wl-uk-films";
  const loadFilms = () => {
    try {
      const v = JSON.parse(safeGet(FILMS) || "null");
      return v && Array.isArray(v.films) && v.films.length ? v : null;
    } catch { return null; }
  };
  function showSaved() {
    const v = loadFilms(), el = $("saved");
    el.hidden = !v;
    if (v) el.textContent = `Using your saved watchlist: ${v.films.length} films (saved ${new Date(v.savedAt).toLocaleDateString("en-GB")}). Choose a new file to replace it.`;
  }
  showSaved();

  // The deploy workflow replaces the placeholder in the HTML with e.g. "v12 · a1b2c3d · 12 Dec 2026 20:15 UTC".
  const ver = $("version");
  ver.textContent = /^v\d/.test(ver.textContent.trim()) ? "Version " + ver.textContent.trim() : "Version: dev (local)";

  $("forget").onclick = () => {
    safeDel(KEY); safeDel(CACHE); safeDel(FILMS); $("key").value = ""; showSaved();
    $("error").textContent = ""; $("summary").textContent = "Saved key and cache cleared."; $("results").replaceChildren();
  };

  let shareText = "";
  $("share").onclick = async () => {
    try { await navigator.share({ title: "Watchlist UK", text: shareText }); }
    catch (ex) { if (ex && ex.name !== "AbortError") $("error").textContent = "Couldn't open the share sheet. Try Copy as text."; }
  };
  $("copy").onclick = async () => {
    const btn = $("copy");
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(shareText);
      else {
        const ta = document.createElement("textarea");
        ta.value = shareText; document.body.appendChild(ta); ta.select();
        const ok = document.execCommand("copy"); ta.remove();
        if (!ok) throw new Error("copy failed");
      }
      btn.textContent = "Copied!";
    } catch { btn.textContent = "Couldn't copy"; }
    setTimeout(() => { btn.textContent = "Copy as text"; }, 2000);
  };

  function addLink(parent, href, text, cls) {
    const a = document.createElement("a");
    a.href = href; a.textContent = text; a.target = "_blank"; a.rel = "noopener noreferrer";
    if (cls) a.className = cls;
    parent.appendChild(a);
    return a;
  }

  function render(rows, total, region) {
    const out = $("results");
    out.replaceChildren();
    const available = rows.filter((r) => r.services && r.services.length);
    const missing = rows.filter((r) => r.services === null);
    $("summary").textContent = `${available.length} of ${total} films are included on your services.`;
    shareText = C.formatResultsText(rows, total, region);
    $("share").hidden = !navigator.share;
    $("actions").hidden = false;

    // service === null for the "not matched" group
    const group = (title, items, service) => {
      const d = document.createElement("details");
      d.open = true;
      const s = document.createElement("summary");
      s.textContent = title;
      const n = document.createElement("span"); n.className = "n"; n.textContent = items.length;
      s.appendChild(n); d.appendChild(s);
      const ul = document.createElement("ul");
      for (const { film: f, link, details } of items) {
        const li = document.createElement("li");
        const label = f.year ? `${f.title} (${f.year})` : f.title;
        const direct = service ? C.serviceDirectUrl(service, f.title, region) : null;
        const search = service ? C.serviceSearchUrl(service, f.title, region) : null;
        const main = direct || search;
        if (main) addLink(li, main, label, "main");
        else li.appendChild(document.createTextNode(label));
        const meta = document.createElement("div");
        meta.className = "links";
        const why = service && (details || []).find((d) => d.service === service);
        if (why) {
          const label = { flatrate: "subscription", free: "free", ads: "free with ads" }[why.bucket] || why.bucket;
          const t = document.createElement("div");
          t.textContent = `TMDB lists: ${why.provider} (${label})`;
          meta.appendChild(t);
        }
        if (direct && search) {
          addLink(meta, search, C.serviceSearchLabel(service));
          meta.appendChild(document.createTextNode(" · "));
        }
        if (link) addLink(meta, link, "Where to watch");
        if (/^https:\/\//.test(f.uri || "")) {
          if (meta.childNodes.length) meta.appendChild(document.createTextNode(" · "));
          addLink(meta, f.uri, "Letterboxd");
        }
        if (meta.childNodes.length) li.appendChild(meta);
        ul.appendChild(li);
      }
      d.appendChild(ul); out.appendChild(d);
    };

    for (const service of Object.keys(C.SERVICES)) {
      const items = available.filter((r) => r.services.includes(service))
        .sort((a, b) => a.film.title.localeCompare(b.film.title));
      if (items.length) group(service, items, service);
    }
    if (missing.length) { group("Not matched on TMDB", missing, null); out.lastChild.open = false; }
  }

  $("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = $("error"), bar = $("bar"), go = $("go");
    err.textContent = ""; $("summary").textContent = ""; $("results").replaceChildren(); $("actions").hidden = true;
    go.disabled = true; bar.hidden = false; bar.removeAttribute("value");
    try {
      const token = $("key").value.trim();
      const region = ($("region").value.trim() || "GB").toUpperCase();
      const file = $("file").files[0];
      safeSet(KEY, token);

      let films;
      if (file) {
        const isZip = /\.zip$/i.test(file.name) || file.type === "application/zip";
        const text = isZip ? await C.readZipText(await file.arrayBuffer()) : await file.text();
        films = C.parseWatchlist(text);
        if (!films.length) throw new Error("No films found in that file.");
        safeSet(FILMS, JSON.stringify({ savedAt: Date.now(), films }));
        showSaved();
      } else {
        const saved = loadFilms();
        if (!saved) throw new Error("Choose your Letterboxd export first.");
        films = saved.films;
      }

      let cache; try { cache = JSON.parse(safeGet(CACHE) || "null") || undefined; } catch { cache = undefined; }
      const client = new C.TMDB(token, { cache, onSave: () => safeSet(CACHE, JSON.stringify(client.cache)) });

      bar.max = films.length; bar.value = 0;
      const rows = await C.checkFilms(films, client, region, C.SERVICES, (done, total) => {
        bar.value = done; $("summary").textContent = `Checking ${done} / ${total}…`;
      });
      render(rows, films.length, region);
    } catch (ex) {
      err.textContent = ex.message || String(ex);
      $("summary").textContent = "";
    } finally {
      go.disabled = false; bar.hidden = true;
    }
  });

  // Saved key + saved watchlist: check straight away (lookups are cached, so refreshes are quick).
  if ($("key").value.trim() && loadFilms()) $("form").requestSubmit();
})();
