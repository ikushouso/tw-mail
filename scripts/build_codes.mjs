// 由 data/zip 產生 codes.json（一碼一碼縮用），並替每個郵筒補上 3+3 碼。build_data.py 之後執行。
import fs from "node:fs";
import { lookup } from "../engine.js";
const D = new URL("../data/", import.meta.url);
const read = f => JSON.parse(fs.readFileSync(new URL(f, D), "utf8"));
const write = (f, a) => fs.writeFileSync(new URL(f, D), "[\n" + a.map(r => JSON.stringify(r)).join(",\n") + "\n]\n");
const index = read("index.json"), cache = {};
const load = async s => (cache[s] ??= read(`zip/${s}.json`));

const by = {};
for (const [city, slug] of index.cities)
  for (const [area, , roads] of await load(slug))
    for (const [a, b] of Object.values(roads)) {
      for (const [k, text] of [["six", a], ["five", b]])
        for (const item of text ? text.split(";") : []) {
          const zip = item.slice(0, item.indexOf(":")), z3 = zip.slice(0, 3), end = zip.slice(3);
          const o = (by[z3] ??= { areas: {}, six: {}, five: {} });
          (o.areas[city + "/" + area] ??= 0), o.areas[city + "/" + area]++;
          const bulk = k === "six" ? item.includes("|") : +end <= 40;
          o[k][end] = o[k][end] === 0 || !bulk ? 0 : 1; // 0 一般投遞段、1 專用碼
        }
    }
// 一個 zip3 只留主要行政區，濾掉原始檔零星誤植
write("codes.json", Object.keys(by).sort().map(z => {
  const o = by[z], mx = Math.max(...Object.values(o.areas));
  const list = (k, f) => Object.keys(o[k]).filter(e => o[k][e] === f).sort().join("");
  return [z, Object.keys(o.areas).filter(a => o.areas[a] > mx / 50 || o.areas[a] > 20), list("six", 0), list("six", 1), list("five", 0), list("five", 1)];
}));

// 郵筒座標是否落在自己的行政區（容許 300 公尺）。來源座標有些是錯的，標記後不畫在錯的地方。
const T = read("towns.json"), { scale: [sx, sy], translate: [tx, ty] } = T.transform;
const arcs = T.arcs.map(a => { let x = 0, y = 0; return a.map(([dx, dy]) => [(x += dx) * sx + tx, (y += dy) * sy + ty]); });
const rings = {};
for (const t of T.towns) rings[t.n.join("")] = (t.type === "Polygon" ? [t.arcs] : t.arcs).flat().map(r => r.flatMap(i => (i < 0 ? [...arcs[~i]].reverse() : arcs[i])));
function away(rs, la, ln) { // 公尺，0 表示在內
  let inside = false, best = Infinity;
  const kx = 111320 * Math.cos(la * Math.PI / 180), ky = 110574;
  for (const r of rs) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [x1, y1] = r[i], [x2, y2] = r[j];
    if (y1 > la !== y2 > la && ln < ((x2 - x1) * (la - y1)) / (y2 - y1) + x1) inside = !inside;
    const ax = (x1 - ln) * kx, ay = (y1 - la) * ky, bx = (x2 - x1) * kx, by = (y2 - y1) * ky, q = bx * bx + by * by;
    const t = q ? Math.max(0, Math.min(1, -(ax * bx + ay * by) / q)) : 0;
    best = Math.min(best, Math.hypot(ax + t * bx, ay + t * by));
  }
  return inside ? 0 : best;
}
const M = read("mailboxes.json");
let ok = 0, off = 0, far = [];
for (const m of M) {
  const r = await lookup(m[3] + m[4] + m[5].replace(/[(（].*$/, ""), index, load);
  m[7] = r.six?.main && r.addr.path.length ? r.six.main.zip : "";
  if (m[7]) ok++;
  const rs = rings[m[3] + m[4]], d = rs ? away(rs, m[0], m[1]) : 0;
  m[8] = d > 300 ? 1 : 0;
  if (m[8]) { off++; far.push([Math.round(d), m[3] + m[4] + m[5]]); }
}
write("mailboxes.json", M);
console.log("zip3", Object.keys(by).length, "郵筒有 3+3 碼", ok, "/", M.length, "座標不在所屬行政區", off);
if (process.argv.includes("-v")) console.log(far.sort((a, b) => b[0] - a[0]).filter((_, i) => i % Math.ceil(far.length / 25) === 0));
