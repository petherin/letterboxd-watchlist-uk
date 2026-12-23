// Drawing the results. Film titles and links are only ever inserted as text or as vetted https links, never as HTML.

import { groupByService, sortRows, alsoOn, filmFacts } from "./results.js?v=__BUILD__";
import { serviceLinks, posterUrl } from "./links.js?v=__BUILD__";
import { SERVICE_NOTES } from "./services.js?v=__BUILD__";

const BUCKET_LABELS = { flatrate: "subscription", free: "free", ads: "free with ads" };

const isHttps = (url) => /^https:\/\//.test(url || "");
const filmLabel = (film) => (film.year ? `${film.title} (${film.year})` : film.title);

/** Make an element: el("li", "main", child, "text", ...). */
function el(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

/** A link that opens in a new tab. */
function anchor(href, text, className) {
  const a = el("a", className, text);
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  return a;
}

/** [a, b, c] -> [a, " · ", b, " · ", c] */
const separatedByDots = (nodes) => nodes.flatMap((node, i) => (i === 0 ? [node] : [" · ", node]));

/** The poster as a small image, or an empty box of the same size so titles line up. Never fails the page if the image won't load. */
function thumbnail(poster) {
  const url = posterUrl(poster);
  if (!url) return el("div", "thumb");
  const img = el("img", "thumb");
  img.src = url;
  img.alt = "";
  img.width = 46;
  img.height = 69;
  img.loading = "lazy";
  img.addEventListener("error", () => img.replaceWith(el("div", "thumb")));
  return img;
}

/** One film: its title (linking to the service), what TMDB said, and small links underneath. */
function filmRow(row, service) {
  const { film, link, details } = row;
  const links = service ? serviceLinks(service, film.title) : null;
  const body = el("div", "body", links ? anchor(links.main, filmLabel(film), "main") : filmLabel(film));
  const facts = filmFacts(row);
  if (facts.length > 0) body.append(el("div", "facts", facts.join(" · ")));
  if (row.overview) body.append(el("details", "synopsis", el("summary", "", "Synopsis"), el("p", "", row.overview))); // collapsed until tapped
  const item = el("li", "film", thumbnail(row.poster), body);

  const others = service ? alsoOn(row, service) : [];
  if (others.length > 0) item.classList.add("dup");

  const meta = el("div", "links");
  if (others.length > 0) meta.append(el("div", "dup-note", `Duplicate: also on ${others.join(", ")}`));
  const why = service ? details.find((d) => d.service === service) : null;
  if (why) meta.append(el("div", "", `TMDB lists: ${why.provider} (${BUCKET_LABELS[why.bucket] || why.bucket})`));

  const smallLinks = [
    links && links.fallback && anchor(links.fallback.url, links.fallback.label),
    link && anchor(link, "Where to watch"),
    isHttps(film.uri) && anchor(film.uri, "Letterboxd"),
  ].filter(Boolean);
  meta.append(...separatedByDots(smallLinks));

  if (meta.childNodes.length > 0) body.append(meta);
  return item;
}

const SORTS = { title: "Title", runtime: "Runtime" };

/** "Sort by: Title | Runtime" buttons which reorder this group's list. The rows are moved, not redrawn, so open synopses stay open. */
function sortControls(service, list, rows) {
  const items = new Map(rows.map((row) => [row, filmRow(row, service)]));
  list.append(...items.values()); // rows arrive sorted by title
  const buttons = Object.entries(SORTS).map(([by, label]) => {
    const button = el("button", "", label);
    button.type = "button";
    button.setAttribute("aria-pressed", String(by === "title"));
    button.addEventListener("click", () => {
      list.append(...sortRows(rows, by).map((row) => items.get(row)));
      for (const other of buttons) other.setAttribute("aria-pressed", String(other === button));
    });
    return button;
  });
  const bar = el("div", "sort", el("span", "", "Sort by"), ...buttons);
  bar.setAttribute("role", "group");
  bar.setAttribute("aria-label", `Sort ${service} films`);
  return bar;
}

/** A collapsible group of films. `service` is null for films with no service (the "not matched" group). */
function section(title, rows, service, { open = true } = {}) {
  const box = el("details");
  box.open = open;
  box.append(el("summary", "", title, el("span", "n", String(rows.length))));
  if (service && SERVICE_NOTES[service]) box.append(el("p", "note", SERVICE_NOTES[service]));
  const list = el("ul", "");
  if (service && rows.length > 1) box.append(sortControls(service, list, rows));
  else list.append(...rows.map((row) => filmRow(row, service)));
  box.append(list);
  return box;
}

/** Replace the contents of `container` with the results: one group per service, then films TMDB couldn't match. */
export function renderResults(container, rows) {
  const sections = groupByService(rows).map(({ service, items }) => section(service, items, service));
  const notFound = rows.filter((row) => !row.found);
  if (notFound.length > 0) sections.push(section("Not matched on TMDB", notFound, null, { open: false }));
  container.replaceChildren(...sections);
}
