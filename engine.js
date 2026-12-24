// 地址解析與郵遞區號比對。純函式，瀏覽器與 Node 都能用。
import { parse, translate } from "./vendor/menpai.js";

const CN = "零一二三四五六七八九";
const cn = s => {
  if (/^\d+$/.test(s)) return s;
  s = s.replace(/廿/g, "二十").replace(/[〇○]/g, "零");
  if (!/[十百]/.test(s)) return [...s].map(c => CN.indexOf(c)).join("");
  let n = 0, d = 0;
  for (const c of s) {
    if (c === "百") { n += (d || 1) * 100; d = 0; }
    else if (c === "十") { n += (d || 1) * 10; d = 0; }
    else d = CN.indexOf(c);
  }
  return String(n + d);
};
const NUM = "零〇○一二三四五六七八九十百廿";

/** 全形轉半形、去空白標點、台臺統一、段號轉數字。路名資料也用同一套規則建檔。 */
export function norm(s) {
  return s.normalize("NFKC").replace(/[\s,，。、;；]/g, "").replace(/臺/g, "台").replace(/[‐‑–—−~～]/g, "-")
    .replace(new RegExp(`([${NUM}]+)段`, "g"), (_, a) => cn(a) + "段")
    .replace(/(^|[^\d零一二三四五六七八九十])([1-9])(?=[路街])/g, (_, a, b) => a + CN[b]);
}

// ---------- 門牌：巷弄號樓 ----------
export function parseTail(t) {
  t = t.replace(new RegExp(`([${NUM}]+)(?=[巷弄衖號樓之鄰室]|$)`, "g"), (_, a) => cn(a));
  t = t.replace(/^\d+鄰/, "");
  const path = [];
  let m;
  while ((m = t.match(/^[^\d]{0,2}?(\d+)(?:[-之](\d+))?(巷|弄|衖)/))) {
    path.push({ u: m[3], n: +m[1], s: +(m[2] || 0) });
    t = t.slice(m[0].length);
  }
  m = t.match(/^\D{0,2}?(\d+)(?:[-之](\d+))?號(?:[之-](\d+)(?!樓|F))?/) || t.match(/^(\d+)(?:[-之](\d+))?(?=$|\D)(?!樓|F|室)/i);
  if (m) {
    path.push({ u: "號", n: +m[1], s: +(m[2] || m[3] || 0) });
    t = t.slice(m[0].length);
  }
  const f = t.match(/(地下|B)?(\d+)?(?:樓|F|層)/i);
  let floor = null;
  if (f && (f[1] || f[2])) floor = f[1] ? -(+f[2] || 1) : +f[2];
  else if ((m = t.match(/B(\d)/i))) floor = -m[1];
  return { path, floor };
}

// ---------- 投遞範圍，例如「150巷雙4號至350號」「單100號至120號5樓以上」 ----------
const cache = new Map();
export function parseScope(src) {
  if (cache.has(src)) return cache.get(src);
  const r = _scope(src);
  cache.set(src, r);
  return r;
}
function _scope(src) {
  let s = src.replace(/[(（].*$/, "").replace(/[東西南北]棟$/, ""), m;
  const R = { pre: [], par: null, kind: "all", lo: null, hi: null, unit: null, floor: null };
  if ((m = s.match(/(地下)?(\d+)樓?(?:至(地下)?(\d+)樓|樓(以上|以下)?)$/)) && /[號巷全下上]$/.test(s.slice(0, m.index))) {
    const a = (m[1] ? -1 : 1) * m[2], b = m[4] ? (m[3] ? -1 : 1) * m[4] : a;
    R.floor = m[5] === "以上" ? [a, 999] : m[5] === "以下" ? [-99, a] : [a, b];
    s = s.slice(0, m.index);
  }
  while ((m = s.match(/^(\d+)(?:之(\d+))?(巷|弄)(?=[\d單雙連全])/))) {
    R.pre.push({ u: m[3], n: +m[1], s: +(m[2] || 0) });
    s = s.slice(m[0].length);
  }
  if ((m = s.match(/^[單雙連]/))) { R.par = { 單: 1, 雙: 0, 連: null }[m[0]]; s = s.slice(1); }
  if (s === "全" || s === "") return R;
  s = s.replace(/全$/, "");
  const P = "(\\d+)(?:之(\\d+))?(號|巷|弄)?";
  const ex = /含附號/.test(s);
  s = s.replace(/含附號/g, "");
  const pt = (n, x) => [+n, +(x || 0)];
  if ((m = s.match(/^(\d+)附號$/))) return { ...R, kind: "sub", unit: "號", lo: [+m[1], 1], hi: [+m[1], 1e6] };
  if ((m = s.match(/^(\d+)之(\d+)號及以上附號$/))) return { ...R, kind: "sub", unit: "號", lo: pt(m[1], m[2]), hi: [+m[1], 1e6] };
  if ((m = s.match(/^(\d+)(?:之(\d+))?號?至之(\d+)號$/))) return { ...R, kind: "sub", unit: "號", lo: pt(m[1], m[2]), hi: pt(m[1], m[3]) };
  if ((m = s.match(new RegExp(`^${P}至${P}$`)))) return { ...R, kind: "range", lo: pt(m[1], m[2]), hi: pt(m[4], ex ? 1e6 : m[5]) };
  if ((m = s.match(new RegExp(`^${P}以上$`)))) return { ...R, kind: "ge", lo: pt(m[1], m[2]), hi: [1e9, 0] };
  if ((m = s.match(new RegExp(`^${P}以下$`)))) return { ...R, kind: "le", lo: [0, 0], hi: pt(m[1], ex ? 1e6 : m[2]) };
  if ((m = s.match(new RegExp(`^${P}$`)))) return { ...R, kind: ex ? "sub" : "eq", unit: m[3] || "號", lo: pt(m[1], m[2]), hi: pt(m[1], ex ? 1e6 : m[2]) };
  return null;
}
const cmp = (a, b) => a[0] - b[0] || a[1] - b[1];
const BASE = { all: 0, ge: 20, le: 20, range: 30, sub: 45, eq: 50 };

/** 回傳 null（不符）或 {score, needFloor} */
export function matchScope(R, addr) {
  if (!R) return null;
  const p = addr.path;
  for (let i = 0; i < R.pre.length; i++) {
    const a = p[i], b = R.pre[i];
    if (!a || a.u !== b.u || a.n !== b.n || a.s !== b.s) return null;
  }
  const t = p[R.pre.length];
  let score = R.pre.length * 100 + BASE[R.kind];
  if (R.par !== null) {
    if (!t || t.n % 2 !== R.par) return null;
    score += 5;
  }
  if (R.kind !== "all") {
    if (!t || (R.unit && t.u !== R.unit)) return null;
    const v = [t.n, t.s];
    if (cmp(v, R.lo) < 0) return null;
    if (cmp(v, R.hi) > 0) {
      // 「19號以下」沒寫附號時，19之1號仍寬鬆視為在內，但分數較低
      if (R.hi[1] || t.n !== R.hi[0] || !(R.kind === "le" || R.kind === "range")) return null;
      score -= 8;
    }
    if (R.kind === "range") score += 5 / (1 + R.hi[0] - R.lo[0]);
  }
  let needFloor = false;
  if (R.floor) {
    if (addr.floor === null) needFloor = true;
    else if (addr.floor < R.floor[0] || addr.floor > R.floor[1]) return null;
    else score += 10;
  }
  return { score, needFloor };
}

export const split = t => (t ? t.split(";") : []).map(x => {
  // 「範圍|專用碼名稱」或「範圍^郵局備註」
  const [, zip, scope, k, t] = x.match(/^(\d+):([^|^]*)([|^]?)(.*)$/);
  return { zip, scope, bulk: k === "|" ? t : "", note: k === "^" ? t : "" };
});

/** 在一條路的規則裡挑郵遞區號。main 可能為 null，others 是其他可能。 */
export function pick(text, addr, raw = "") {
  const rules = split(text);
  const uniq = [...new Set(rules.map(r => r.zip))];
  if (uniq.length === 1 && !rules[0].bulk) return { main: rules[0], others: [], rules };
  const hits = [];
  for (const r of rules) {
    const h = matchScope(parseScope(r.scope), addr);
    if (h) hits.push({ ...r, ...h });
  }
  hits.sort((a, b) => b.score - a.score);
  const sure = hits.filter(h => !h.needFloor);
  let main = sure[0] || null;
  const named = hits.find(h => h.bulk && raw.includes(norm(h.bulk)));
  if (named) main = named;
  else if (main?.bulk) {
    const tie = sure.filter(h => h.score > main.score - 1 && h.zip !== main.zip);
    if (tie.length) main = sure.find(h => !h.bulk) || null; // 同門牌有多個專用碼，不替使用者猜
  }
  const seen = new Set(main ? [main.zip] : []);
  const others = hits.filter(h => !seen.has(h.zip) && seen.add(h.zip) && (h.bulk || h.needFloor || !main || main.bulk));
  return { main, others, rules };
}

// ---------- 整個地址 ----------
const longest = (roads, s) => {
  for (let i = Math.min(s.length, 24); i > 0; i--) if (Object.hasOwn(roads, s.slice(0, i))) return s.slice(0, i);
  return null;
};
function findRoad(roads, rest) {
  const tries = [rest], v = rest.match(/^[^\d路街道巷]{1,5}?[村里]/);
  if (v) tries.push(rest.slice(v[0].length).replace(new RegExp(`^[\\d${NUM}]+鄰`), ""));
  let best = null;
  for (const t of tries) {
    const k = longest(roads, t);
    if (k && (!best || k.length > best.road.length)) best = { road: k, tail: t.slice(k.length), village: t === rest ? "" : v[0] };
  }
  return best;
}
function suggest(roads, rest) {
  const stem = (rest.match(/^\D*?(大道|路|街|巷)/) || rest.match(/^\D+/) || [""])[0];
  const core = stem.replace(/(大道|路|街|巷)$/, "");
  if (core.length < 1) return [];
  const K = Object.keys(roads);
  const a = K.filter(k => k.startsWith(stem));
  const b = K.filter(k => !a.includes(k) && core.length > 1 && k.includes(core));
  return [...a, ...b].slice(0, 12);
}

/**
 * @param input 中文地址
 * @param index data/index.json
 * @param loadCity (slug) => Promise<縣市檔>
 */
export async function lookup(input, index, loadCity) {
  const raw = norm(input), res = { input: input.trim(), status: "ok", notes: [] };
  if (!raw) return { ...res, status: "empty" };
  const P = parse(input);
  if (!P.ok) {
    if (P.error.candidates?.length) return { ...res, status: "which-city", candidates: P.error.candidates };
    return { ...res, status: "no-city" };
  }
  const city = P.parts.city;
  const C = index.cities.find(c => c[0] === city);
  if (!C) return { ...res, status: "no-city" };
  const data = await loadCity(C[1]);
  let rest = raw.replace(/^\d{3,6}(?=\D)/, "").replace(/^(台灣省?|中華民國)/, "");
  const cs = norm(city).slice(0, 2);
  // 縣市（含改制前名稱）
  rest = rest.replace(new RegExp(`^(${cs}[縣市]?|\\D{2}[縣市])(?=\\D{2,}|$)`), "");
  for (const w of P.warnings) if (w.code === "city-alias" && w.text) rest = rest.replace(norm(w.text), "");
  let areaName = P.parts.area && data.some(a => a[0] === P.parts.area) ? P.parts.area : null;
  let hit = null, area = null;
  if (areaName) {
    const a = norm(areaName), stem = a.length > 2 ? a.slice(0, -1) : a;
    rest = rest.replace(new RegExp(`^${stem}[鄉鎮市區]?`), "");
    area = data.find(x => x[0] === areaName);
    hit = findRoad(area[2], rest);
  } else {
    // 沒寫區：整個縣市找路名
    const all = data.map(x => ({ x, h: findRoad(x[2], rest) })).filter(o => o.h);
    const L = Math.max(0, ...all.map(o => o.h.road.length));
    let c = all.filter(o => o.h.road.length === L);
    if (c.length > 1) {
      const c2 = c.filter(o => pick(o.x[2][o.h.road][0], parseTail(o.h.tail)).main);
      if (c2.length) c = c2;
    }
    if (!c.length) return { ...res, status: "no-area", city, areas: C[2] };
    if (c.length > 1) return { ...res, status: "which-area", city, rest, areas: c.map(o => o.x[0]) };
    area = c[0].x; hit = c[0].h; areaName = area[0];
    res.notes.push(`沒寫鄉鎮市區，依路名判斷為${areaName}`);
  }
  for (const w of P.warnings) if (/alias/.test(w.code)) res.notes.push(`「${w.text}」已改為「${w.resolved}」`);
  Object.assign(res, { city, area: areaName, zip3: area[1] });
  const base = city + areaName;
  if (!hit) {
    res.status = "no-road";
    res.suggest = suggest(area[2], rest).map(r => ({ road: r, text: base + r + (rest.match(/\d.*$/)?.[0] || "") }));
    res.chinese = base + rest;
  } else {
    const addr = parseTail(hit.tail), [n6, n5] = area[2][hit.road];
    res.road = hit.road; res.addr = addr;
    res.six = pick(n6, addr, raw);
    res.five = pick(n5, addr, raw);
    res.chinese = base + hit.village + hit.road + hit.tail;
    if (!res.six.main) res.status = addr.path.length ? "no-range" : "need-number";
  }
  const z = res.six?.main?.zip || res.zip3;
  const en = translate(z + res.chinese);
  res.english = en.english; res.sureEnglish = en.confidence === "exact"; res.unresolved = en.unresolved;
  return res;
}
