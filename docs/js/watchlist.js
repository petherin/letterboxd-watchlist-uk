// Reading a Letterboxd export: the .zip, or just its watchlist.csv.

// ---- CSV ---------------------------------------------------------------

/** Parse CSV text into rows of strings. Handles quoted fields, escaped quotes, commas/newlines in quotes, CRLF and a BOM. */
export function parseCSV(text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  const endField = () => { row.push(field); field = ""; };
  const endRow = () => {
    endField();
    if (row.length > 1 || row[0] !== "") rows.push(row); // skip blank lines
    row = [];
  };

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') { field += '"'; i++; }
      else inQuotes = false;
    } else if (c === '"') inQuotes = true;
    else if (c === ",") endField();
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      endRow();
    } else field += c;
  }
  endRow();
  return rows;
}

/** Turn watchlist.csv text into [{ title, year, uri }]. */
export function parseWatchlist(text) {
  const [header, ...rows] = parseCSV(text);
  if (!header) return [];
  const columns = header.map((h) => h.trim());
  const nameCol = columns.indexOf("Name");
  const yearCol = columns.indexOf("Year");
  const uriCol = columns.indexOf("Letterboxd URI");
  if (nameCol < 0) throw new Error("That doesn't look like a Letterboxd watchlist.csv (no Name column).");

  const films = [];
  for (const row of rows) {
    const title = (row[nameCol] || "").trim();
    if (!title) continue;
    const year = (row[yearCol] || "").trim();
    films.push({
      title,
      year: /^\d+$/.test(year) ? parseInt(year, 10) : null,
      uri: uriCol >= 0 ? (row[uriCol] || "").trim() : "",
    });
  }
  return films;
}

// ---- Zip (just enough to pull watchlist.csv out of the export) ------------

const END_OF_CENTRAL_DIRECTORY = 0x06054b50;
const CENTRAL_DIRECTORY_ENTRY = 0x02014b50;
const STORED = 0;
const DEFLATED = 8;

function findEndOfCentralDirectory(view) {
  const lowest = Math.max(0, view.byteLength - 65557); // 22 bytes + the largest possible comment
  for (let i = view.byteLength - 22; i >= lowest; i--)
    if (view.getUint32(i, true) === END_OF_CENTRAL_DIRECTORY) return i;
  throw new Error("Not a valid zip file.");
}

function* zipEntries(view, buffer) {
  const end = findEndOfCentralDirectory(view);
  const count = view.getUint16(end + 10, true);
  const decoder = new TextDecoder();
  let p = view.getUint32(end + 16, true);
  for (let n = 0; n < count && view.getUint32(p, true) === CENTRAL_DIRECTORY_ENTRY; n++) {
    const nameLength = view.getUint16(p + 28, true);
    const extraLength = view.getUint16(p + 30, true);
    const commentLength = view.getUint16(p + 32, true);
    yield {
      name: decoder.decode(new Uint8Array(buffer, p + 46, nameLength)),
      method: view.getUint16(p + 10, true),
      compressedSize: view.getUint32(p + 20, true),
      localHeaderOffset: view.getUint32(p + 42, true),
    };
    p += 46 + nameLength + extraLength + commentLength;
  }
}

async function readEntryBytes(view, buffer, entry) {
  const at = entry.localHeaderOffset;
  const start = at + 30 + view.getUint16(at + 26, true) + view.getUint16(at + 28, true);
  const data = new Uint8Array(buffer, start, entry.compressedSize);
  if (entry.method === STORED) return data;
  if (entry.method !== DEFLATED) throw new Error("Unsupported zip compression.");
  const inflated = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(inflated).arrayBuffer());
}

/** Read one text file (default: watchlist.csv) out of a zip held in an ArrayBuffer. */
export async function readZipText(buffer, wanted = /(^|\/)watchlist\.csv$/i) {
  const view = new DataView(buffer);
  for (const entry of zipEntries(view, buffer))
    if (wanted.test(entry.name)) return new TextDecoder().decode(await readEntryBytes(view, buffer, entry));
  throw new Error("No watchlist.csv found in that zip.");
}

// ---- Putting it together ----------------------------------------------------

/** Films from a File the user picked: the export .zip or the watchlist .csv. */
export async function readWatchlistFile(file) {
  const isZip = /\.zip$/i.test(file.name) || file.type === "application/zip";
  const text = isZip ? await readZipText(await file.arrayBuffer()) : await file.text();
  const films = parseWatchlist(text);
  if (!films.length) throw new Error("No films found in that file.");
  return films;
}
