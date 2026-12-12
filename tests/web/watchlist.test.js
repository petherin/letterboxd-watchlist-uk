import test from "node:test";
import assert from "node:assert";
import zlib from "node:zlib";
import { parseCSV, parseWatchlist, readZipText, readWatchlistFile } from "../../docs/js/watchlist.js";

const CSV =
  'Date,Name,Year,Letterboxd URI\r\n2024-01-01,Heat,1995,https://boxd.it/aaa\r\n2024-01-02,"Hello, ""World""",,https://boxd.it/bbb\r\n2024-01-03,,2000,x\r\n';

test("parseCSV handles quotes, escaped quotes, newlines in quotes, CRLF, BOM and blank lines", () => {
  assert.deepStrictEqual(parseCSV('﻿a,b\r\n"x, ""y""","line1\nline2"\n\n'), [
    ["a", "b"],
    ['x, "y"', "line1\nline2"],
  ]);
});

test("parseWatchlist handles quotes, missing years and empty names", () => {
  assert.deepStrictEqual(parseWatchlist(CSV), [
    { title: "Heat", year: 1995, uri: "https://boxd.it/aaa" },
    { title: 'Hello, "World"', year: null, uri: "https://boxd.it/bbb" },
  ]);
  assert.deepStrictEqual(parseWatchlist(""), []);
});

test("parseWatchlist rejects other CSVs", () => {
  assert.throws(() => parseWatchlist("a,b\n1,2\n"), /Name column/);
});

// Minimal zip writer (method 0 = stored, 8 = deflate) so no binary fixtures are needed.
function makeZip(entries, method) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const [name, content] of entries) {
    const raw = Buffer.from(content);
    const nameBytes = Buffer.from(name);
    const data = method === 8 ? zlib.deflateRawSync(raw) : raw;
    const crc = zlib.crc32 ? zlib.crc32(raw) : 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4); entry.writeUInt16LE(20, 6); entry.writeUInt16LE(method, 10);
    entry.writeUInt32LE(crc, 16); entry.writeUInt32LE(data.length, 20); entry.writeUInt32LE(raw.length, 24);
    entry.writeUInt16LE(nameBytes.length, 28); entry.writeUInt32LE(offset, 42);
    parts.push(local, nameBytes, data);
    central.push(entry, nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  const out = Buffer.concat([...parts, directory, end]);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
}

test("readZipText reads deflated and stored entries", async () => {
  for (const method of [8, 0]) {
    const zip = makeZip([["ratings.csv", "x,y\n"], ["watchlist.csv", CSV]], method);
    assert.strictEqual(parseWatchlist(await readZipText(zip)).length, 2, "method " + method);
  }
});

test("readZipText gives clear errors", async () => {
  await assert.rejects(readZipText(makeZip([["ratings.csv", "x"]], 0)), /No watchlist.csv/);
  await assert.rejects(readZipText(new TextEncoder().encode("not a zip at all, just some text bytes").buffer), /Not a valid zip/);
});

test("readWatchlistFile accepts a zip or a csv, and rejects empty lists", async () => {
  const csvFile = { name: "watchlist-x.csv", type: "text/csv", text: async () => CSV };
  assert.strictEqual((await readWatchlistFile(csvFile)).length, 2);

  const zip = makeZip([["watchlist.csv", CSV]], 8);
  const zipFile = { name: "letterboxd-x.zip", type: "application/zip", arrayBuffer: async () => zip };
  assert.strictEqual((await readWatchlistFile(zipFile)).length, 2);

  const empty = { name: "watchlist.csv", type: "", text: async () => "Date,Name,Year,Letterboxd URI\n" };
  await assert.rejects(readWatchlistFile(empty), /No films found/);
});
