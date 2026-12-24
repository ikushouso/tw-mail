import { lookup, split } from "./engine.js?v=1c29b14600";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const memo = {};
const get = f => (memo[f] ??= fetch(`data/${f}`).then(r => { if (!r.ok) throw Error(r.status); return r.json(); }).catch(e => { delete memo[f]; throw e; }));
const loadCity = s => get(`zip/${s}.json`);
const boxes = z => esc(z.slice(0, 3)) + (z.length > 3 ? `<em>${esc(z.slice(3))}</em>` : "");
const gmap = m => `https://www.google.com/maps/search/?api=1&query=${m[8] ? encodeURIComponent(m[3] + m[4] + m[5]) : m[0] + "," + m[1]}`;
const KIND = { 局: "郵局", 限普: "限時、普通", 普: "普通", 限: "限時" };
let toastT;
function toast(t) { const e = $("toast"); e.textContent = t; e.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (e.hidden = true), 1800); }
async function copy(t) {
  try { await navigator.clipboard.writeText(t); toast("已複製"); }
  catch { toast("無法自動複製，請長按文字選取"); }
}
document.addEventListener("click", e => { const b = e.target.closest("[data-copy]"); if (b) copy(b.dataset.copy); });

// ---------- 查地址 ----------
let last = [];
const copyBtn = t => `<button type="button" data-copy="${esc(t)}">複製</button>`;
const line = (label, t, extra = "") => `<div class="line"><p><small>${label}</small>${esc(t)}${extra}</p>${copyBtn(t)}</div>`;
const chips = (list, f) => `<div class="chips">${list.map(x => `<button type="button" data-fix="${esc(f(x))}" data-from="@">${esc(x.road ?? x)}</button>`).join("")}</div>`;

function card(r) {
  const from = esc(r.input), ch = (l, f) => chips(l, f).replaceAll('data-from="@"', `data-from="${from}"`);
  let h = `<article class="res"><h2>${from}</h2>`;
  if (r.status === "no-city") return h + `<p class="note">看不出是哪個縣市，請補上，例如「台北市」。</p></article>`;
  if (r.status === "which-city") return h + `<p class="note">好幾個縣市都有這個區，是哪一個？</p>${ch(r.candidates, c => c + r.input)}</article>`;
  if (r.status === "which-area") return h + `<p class="note">${esc(r.city)}有好幾區都有這條路，是哪一區？</p>${ch(r.areas, a => r.city + a + r.rest)}</article>`;
  if (r.status === "no-area") return h + `<p class="note">在${esc(r.city)}找不到這條路，請確認路名，或補上鄉鎮市區。</p></article>`;
  const s = r.six?.main, o = r.five?.main;
  h += `<div class="zips"><div class="zip"><span>${s ? "3+3 郵遞區號" : "目前只能確定前 3 碼"}</span><b>${boxes(s ? s.zip : r.zip3)}</b></div>`;
  if (s) h += `<div class="zip old"><span>3+2 舊碼</span><b>${o ? boxes(o.zip) : "無資料"}</b></div>`;
  h += "</div>";
  if (/按址/.test(s?.note)) h += `<p class="note">這裡不按址投遞：郵差不會送到門牌，通常要到郵局或公用信箱領取。</p>`;
  if (s?.bulk) h += `<p class="note">這是「${esc(s.bulk)}」的專用碼。</p>`;
  for (const n of r.notes) h += `<p class="note">${esc(n)}</p>`;
  if (r.status === "no-road") h += `<p class="note">${esc(r.city + r.area)}的官方資料裡沒有這條路。${r.suggest.length ? "你要找的是不是：" : "請確認路名；只寫前 3 碼也能寄。"}</p>${ch(r.suggest, x => x.text)}`;
  if (r.status === "need-number") h += `<p class="note">這條路分成好幾段投遞，補上門牌號碼才能確定後 3 碼。</p>`;
  if (r.status === "no-range") h += `<p class="note">官方資料沒有涵蓋這個門牌，請對照下方整條路的分段。</p>`;
  if (s) h += line("郵遞區號＋中文", `${s.zip} ${r.chinese}`);
  if (r.english) h += line("英文地址", r.english, r.sureEnglish ? "" : `<small class="warn">「${esc(r.unresolved.join("、"))}」不在中華郵政的英譯對照表，這部分是推測的拼音，寄出前請再確認。</small>`);
  const others = r.six?.others || [];
  if (others.length) h += `<details><summary>同門牌的其他區號（${others.length}）</summary><table>${others.slice(0, 40).map(x => `<tr><td>${x.zip}</td><td>${esc(x.bulk || "一般投遞段")}<br><span class="dim">${esc(x.scope)}</span></td></tr>`).join("")}</table></details>`;
  if (r.six) h += `<details${s ? "" : " open"}><summary>${esc(r.road)}全部分段（${r.six.rules.length}）</summary><table>${r.six.rules.slice(0, 200).map(x => `<tr><td>${x.zip}</td><td>${esc(x.scope)}${x.bulk ? `<br><span class="dim">${esc(x.bulk)}</span>` : ""}</td></tr>`).join("")}</table></details>`;
  if (r.area) h += `<div class="mbx" data-c="${esc(r.city)}" data-a="${esc(r.area)}" data-r="${esc(r.road || "")}" data-n="${r.addr?.path[0]?.n || 0}"></div>`;
  return h + "</article>";
}
const plain = s => s.normalize("NFKC").replace(/臺/g, "台").replace(/([一二三四五六七八九十])段/g, (_, c) => "一二三四五六七八九十".indexOf(c) + 1 + "段");
async function fillMailboxes() {
  const els = [...document.querySelectorAll(".mbx")].slice(0, 20);
  if (!els.length) return;
  let M; try { M = await get("mailboxes.json"); } catch { return; }
  for (const e of els) {
    const { c, a, r, n } = e.dataset, A = M.filter(m => m[3] === c && m[4] === a);
    const road = r ? A.filter(m => plain(m[5]).startsWith(r)) : [];
    const no = m => +(plain(m[5]).slice(r.length).match(/^\D{0,2}(\d+)/)?.[1] || 1e5);
    const L = road.sort((x, y) => Math.abs(no(x) - n) - Math.abs(no(y) - n)).slice(0, 3);
    if (!A.length) continue;
    e.innerHTML = `<details><summary>${L.length ? `${esc(r)}上的郵筒（${road.length}）` : `${esc(a)}的郵筒（${A.length}）`}</summary>${L.map(item).join("")}<button type="button" data-go="${esc([c, a, L[0] && !L[0][8] ? L[0].slice(0, 2) : ""].join("|"))}">在地圖上看</button></details>`;
  }
}
const item = m => `<div class="item">${m[2] === "局" ? ENV : `<span class="mb k-${esc(m[2])}"></span>`}<button type="button" ${m[8] ? "" : `data-at="${m[0]},${m[1]}"`}>${esc((/^\d/.test(m[5]) ? m[6] : "") + m[5] || m[6])}<br><span class="dim">${m[8] ? "座標待確認・" : ""}${esc(m[3] + m[4])}・${m[2] === "局" ? esc(today(m[9])) : KIND[m[2]] || "信筒"}${m.d != null ? "・" + (m.d < 1000 ? Math.round(m.d / 10) * 10 + " 公尺" : (m.d / 1000).toFixed(1) + " 公里") : ""}</span></button><a href="${gmap(m)}" target="_blank" rel="noopener">導航</a></div>`;

let run = 0;
async function search() {
  const me = ++run, L = $("q").value.split(/\n/).map(s => s.trim()).filter(Boolean).slice(0, 300);
  try { localStorage.setItem("q", $("q").value); } catch {}
  if (!L.length) { $("out").innerHTML = ""; $("copyall").hidden = true; return; }
  try {
    const index = await get("index.json"), R = [];
    for (const q of L) R.push(await lookup(q, index, loadCity));
    if (me !== run) return;
    last = R;
    $("out").innerHTML = R.map(card).join("");
    $("copyall").hidden = R.length < 2;
    fillMailboxes();
  } catch (e) { console.error(e); $("out").innerHTML = `<p class="note">資料沒有載入成功，請檢查網路後再按一次查詢。</p>`; }
}
$("f").addEventListener("submit", e => { e.preventDefault(); search(); });
$("q").addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing && !$("q").value.includes("\n")) { e.preventDefault(); search(); } });
$("clr").onclick = () => { $("q").value = ""; search(); $("q").focus(); };
$("copyall").onclick = () => copy(["原地址\t3+3\t3+2\t英文地址", ...last.map(r => [r.input, r.six?.main?.zip || r.zip3 || "", r.six?.main && r.five?.main?.zip || "", r.english || ""].join("\t"))].join("\n"));
$("out").addEventListener("click", e => {
  const b = e.target.closest("[data-fix]");
  if (b) { $("q").value = $("q").value.split("\n").map(x => (x.trim() === b.dataset.from ? b.dataset.fix : x)).join("\n"); search(); }
});
document.addEventListener("click", async e => {
  const g = e.target.closest("[data-go]"), p = e.target.closest("[data-at]");
  if (!g && !p) return;
  if (location.hash !== "#mailbox") location.hash = "mailbox";
  await showMap();
  if (g) { const [c, a, ll] = g.dataset.go.split("|"); setFilter(c, a); if (ll) map.setView(ll.split(","), 17); }
  else {
    const ll = p.dataset.at.split(",").map(Number), m = M.find(x => x[0] === ll[0] && x[1] === ll[1]);
    lb.style.transition = "none"; setSheet(false); fitMap(); lb.style.transition = "";
    map.setView(ll, Math.max(map.getZoom(), 17), { animate: false });
    if (m) { if (!shown.includes(m)) setFilter("", ""); openAt(m); }
  }
});

// ---------- 行政區圖形 ----------
let townsP;
const towns = () => (townsP ??= get("towns.json").then(T => {
  const { scale: [sx, sy], translate: [tx, ty] } = T.transform;
  const arcs = T.arcs.map(a => { let x = 0, y = 0; return a.map(([dx, dy]) => [(y += dy) * sy + ty, (x += dx) * sx + tx]); });
  const ring = r => r.flatMap((i, n) => { const a = i < 0 ? [...arcs[~i]].reverse() : arcs[i]; return n ? a.slice(1) : a; });
  // 每段線屬於哪些縣市：只有一邊是海岸，兩邊不同縣市是縣界
  const side = arcs.map(() => []);
  for (const t of T.towns) for (const i of t.arcs.flat(2)) side[i < 0 ? ~i : i].push(t.n[0]);
  const out = T.towns.map(t => {
    const poly = (t.type === "Polygon" ? [t.arcs] : t.arcs).map(p => p.map(ring));
    // 標籤放在最大一塊的中心
    const big = poly.map(p => L.latLngBounds(p[0])).sort((a, b) => area(b) - area(a))[0];
    return { key: t.n.join("/"), city: t.n[0], name: t.n[1], poly, big };
  });
  out.coast = arcs.filter((_, i) => side[i].length === 1);
  out.county = arcs.filter((_, i) => side[i].length > 1 && side[i][0] !== side[i][1]);
  return out;
}).catch(e => { townsP = null; throw e; }));
const area = b => (b.getNorth() - b.getSouth()) * (b.getEast() - b.getWest());
const dark = () => getComputedStyle(document.body).colorScheme === "dark" || document.documentElement.dataset.theme === "dark" || (document.documentElement.dataset.theme !== "light" && matchMedia("(prefers-color-scheme:dark)").matches);

// 縮小或飛行途中，畫布一旦蓋不滿畫面（或放大太多而模糊）就立刻重畫
function keepDrawn(m, rd) {
  m.on("zoom", () => {
    if (!rd._drawFirst || !rd._bounds || m._animatingZoom || m.getContainer().classList.contains("flying")) return;
    const k = m.getZoomScale(m.getZoom(), rd._zoom), half = m.getSize().divideBy(2), z = m.getZoom();
    // 畫布目前在畫面上的範圍
    const c = m.project(m.getCenter(), z), d = m.project(rd._center, z), size = rd._bounds.getSize().multiplyBy(k / 2);
    const gap = d.subtract(c);
    if (k < 2.2 && size.x - Math.abs(gap.x) >= half.x && size.y - Math.abs(gap.y) >= half.y) return;
    rd._onZoomEnd(); rd._update();
  });
}

// ---------- 找郵筒、郵局 ----------
let map, ready, M = [], me = null, land, popup;
const COLOR = { 局: "#e08a00", 限: "#d9363d", 限普: "#d9363d", 普: "#13935f" };
const group3 = m => (m[2] === "局" ? "局" : m[2].includes("限") ? "限" : "普");
const show = { 局: true, 限: true, 普: true };
const framed = (() => { try { return self !== top; } catch { return true; } })();
const DAY = "一二三四五六日";
const week = h => { // 相同的日子合併：週一至五 08:30–17:30
  const o = [];
  h.forEach((t, i) => { const l = o.at(-1); if (l && l.t === t && l.b === i - 1) l.b = i; else o.push({ t, a: i, b: i }); });
  return o.filter(x => x.t).map(x => `週${DAY[x.a]}${x.b > x.a ? "至" + DAY[x.b] : ""} ${x.t}`);
};
const today = o => { const t = o.h[(new Date(Date.now() + 288e5).getUTCDay() + 6) % 7]; return t ? `今天 ${t}` : "今天休息"; };
function showMap() { return (ready ??= initMap().catch(e => { ready = null; console.error(e); $("mn").textContent = "地圖資料沒有載入成功，請重新整理。"; })); }
async function initMap() {
  if (!map) {
    map = L.map("map", { zoomControl: false, renderer: L.canvas({ padding: .5, tolerance: 9 }), minZoom: 6, maxZoom: 19 }).setView([23.75, 120.95], 7);
    map.attributionControl.setPrefix("");
    if (!framed) L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).once("tileload", () => { map.tiled = true; land?.remove(); }).addTo(map); // 內嵌預覽會擋外部圖磚，此時只畫行政區
  }
  const [idx, boxes, offices, T] = await Promise.all([get("index.json"), get("mailboxes.json"), get("offices.json").catch(() => []), towns()]);
  for (const o of offices) for (const k of ["h", "b"]) if (o[9][k]) o[9][k] = o[9][k].map(t => t.replace(/(\d–\d\d:\d\d)(?=\d)/g, "$1、")); // 中午休息，分兩段
  M = [...boxes, ...offices];
  land = L.layerGroup(T.map(t => L.polygon(t.poly, { interactive: false, smoothFactor: .5 })));
  if (!map.tiled) land.addTo(map);
  dots = new Dots().addTo(map); pins = L.layerGroup().addTo(map);
  paintMap();
  $("mc").innerHTML = `<option value="">全部縣市</option>` + idx.cities.map(c => `<option>${esc(c[0])}</option>`).join("");
  cityChanged(); filter(false);
  map.on("moveend", () => { drawPins(); drawList(); });
  map.on("zoom", () => { if (near !== (near = map.getZoom() >= PIN)) drawPins(); }); // 捏放途中就換成圖案
  map.on("click", e => { const m = dots.at(e.containerPoint); if (m) map.getZoom() < 12 ? map.setView([m[0], m[1]], 14) : openAt(m); });
  map.on("mousemove", e => { map.getContainer().style.cursor = dots.at(e.containerPoint) ? "pointer" : ""; });
  keepDrawn(map, map.options.renderer);
  if (!framed && navigator.geolocation) $("near").hidden = false;
}
function paintMap() { land?.eachLayer(l => l.setStyle({ weight: 1, color: dark() ? "#35433c" : "#c5d0ca", fillColor: dark() ? "#18201c" : "#ffffff", fillOpacity: 1 })); }
function cityChanged(a = "") {
  const c = $("mc").value, n = {};
  for (const m of M) if (m[3] === c) n[m[4]] = (n[m[4]] || 0) + 1;
  $("ma").innerHTML = `<option value="">${c ? "全區" : "先選縣市"}</option>` + Object.keys(n).map(k => `<option value="${esc(k)}">${esc(k)}（${n[k]}）</option>`).join("");
  $("ma").disabled = !c; $("ma").value = a;
}

// 遠看是小點，拉近變大，再近換成郵筒、郵局圖案。
// 小點畫在自己的畫布上：捏放、雙擊、飛行途中，每一格都照當下的比例重畫，大小跟著慢慢變，不等放手。
const PIN = 16;
let dots, pins, shown = [], lost = [], near = false;
const SIZE = [[8, 1], [9, 1.7], [11, 2.1], [12, 2.6], [13, 3.2], [14, 4.8], [15, 6], [16, 7]]; // [縮放, 半徑]，中間按比例
const radius = z => { const i = SIZE.findIndex(s => s[0] > z); if (i < 1) return i ? 7 : 1; const [a, r] = SIZE[i - 1], [b, q] = SIZE[i]; return r + (q - r) * (z - a) / (b - a); };
const unit = x => Math.max(0, Math.min(1, x));
const Dots = L.Layer.extend({
  onAdd(m) {
    const pane = m.getPane("dots") || m.createPane("dots"); pane.style.zIndex = 450;
    this.c = L.DomUtil.create("canvas", "", pane); this.list ??= []; this.stamps = {}; this.draw();
  },
  onRemove() { this.c.remove(); this.run = null; },
  getEvents() { return { move: this.draw, resize: this.draw, zoomanim: this.glide }; },
  set(L1) { // 後面的畫在上面
    this.list = L1.map(m => { const p = L.CRS.EPSG3857.latLngToPoint(L.latLng(m[0], m[1]), 0); return { x: p.x, y: p.y, k: group3(m), m }; });
    if (this._map) this.draw();
  },
  // 畫面座標 = 世界座標 × 倍率 + 位移：[倍率, 位移 x, 位移 y]
  now() { const m = this._map, o = m.layerPointToContainerPoint(m.getPixelOrigin().multiplyBy(-1)); return [2 ** m.getZoom(), o.x, o.y]; },
  draw() { if (!this._map._animatingZoom) { this.run = null; this.paint(this.now()); } },
  glide(ev) { // 和底圖的縮放動畫同步：0.25 秒，cubic-bezier(0,0,.25,1)
    const m = this._map, a = this.now(), h = m.getSize().divideBy(2), p = m.project(ev.center, ev.zoom), b = [2 ** ev.zoom, h.x - p.x, h.y - p.y], t0 = performance.now(), run = (this.run = {});
    const step = () => {
      if (this.run !== run || !this._map) return;
      const t = Math.min(1, (performance.now() - t0) / 250);
      let lo = 0, hi = 1;
      for (let i = 0; i < 14; i++) { const s = (lo + hi) / 2; s * s * (.75 + .25 * s) < t ? (lo = s) : (hi = s); }
      const e = hi * hi * (3 - 2 * hi);
      this.paint(a.map((v, i) => v + (b[i] - v) * e));
      if (t < 1) requestAnimationFrame(step);
    };
    step();
  },
  paint([k, ox, oy]) { // 全台近七千點，直接寫像素，手機上每一格也只要幾毫秒
    const m = this._map, c = this.c, g = c.getContext("2d"), { x: w, y: h } = m.getSize(), z = Math.log2(k), far = z < PIN;
    const d = Math.min(devicePixelRatio || 1, 2, Math.sqrt(4e6 / (w * h || 1))), W = Math.round(w * d), H = Math.round(h * d);
    if (!W || !H) return;
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; c.style.width = w + "px"; c.style.height = h + "px"; this.img = null; }
    L.DomUtil.setPosition(c, m.containerPointToLayerPoint([0, 0]));
    if (!far) { if (this.img) { g.clearRect(0, 0, W, H); this.img = null; } return; }
    this.img ??= g.createImageData(W, H);
    const px = new Uint32Array(this.img.data.buffer), S = {}; px.fill(0);
    for (const t of ["普", "限", "局"]) S[t] = this.stamp(t, radius(z), d);
    for (const p of this.list) {
      const { n, a } = S[p.k], x = Math.round((p.x * k + ox) * d) - n, y = Math.round((p.y * k + oy) * d) - n, e = 2 * n;
      if (x <= -e || y <= -e || x >= W || y >= H) continue;
      for (let j = Math.max(0, -y), je = Math.min(e, H - y); j < je; j++) for (let i = Math.max(0, -x), ie = Math.min(e, W - x), o = (y + j) * W + x, q = j * e; i < ie; i++) {
        const v = a[q + i], t = v >>> 24;
        if (t > 170 || t > px[o + i] >>> 24) px[o + i] = v;
      }
    }
    g.putImageData(this.img, 0, 0);
  },
  stamp(t, r, d) { // 每種顏色先畫好一顆，再蓋章
    const s = (this.stamps[t] ??= { g: document.createElement("canvas").getContext("2d", { willReadFrequently: true }) });
    if (s.r === r && s.d === d) return s;
    const { g } = s, R = r + (t === "局" ? unit(r - 2.2) : 0), edge = unit((r - 2.4) / .8), n = Math.ceil((R + 1) * d);
    g.canvas.width = g.canvas.height = 2 * n; g.setTransform(d, 0, 0, d, n, n);
    g.beginPath(); g.arc(0, 0, R, 0, 7); g.globalAlpha = .9; g.fillStyle = COLOR[t]; g.fill();
    if (edge) { g.globalAlpha = 1; g.lineWidth = edge; g.strokeStyle = "#fff"; g.stroke(); }
    return Object.assign(s, { r, d, n, a: new Uint32Array(g.getImageData(0, 0, 2 * n, 2 * n).data.buffer) });
  },
  at(p) { // 點到哪一顆：最近的那顆，手指可以差一點
    if (this._map.getZoom() >= PIN) return null;
    const [k, ox, oy] = this.now(); let hit = null, best = (radius(Math.log2(k)) + 9) ** 2;
    for (const q of this.list) { const e = (q.x * k + ox - p.x) ** 2 + (q.y * k + oy - p.y) ** 2; if (e <= best) { best = e; hit = q.m; } }
    return hit;
  }
});
function drawPins() {
  pins.clearLayers();
  if (map.getZoom() < PIN) return;
  const b = map.getBounds().pad(.2);
  for (const m of shown) if (b.contains([m[0], m[1]])) {
    const o = m[2] === "局";
    L.marker([m[0], m[1]], { title: m[5], zIndexOffset: o ? 500 : 0, icon: L.divIcon({ className: o ? "po" : `mb k-${m[2]}`, html: o ? ENV : "", iconSize: o ? [28, 24] : [18, 22], iconAnchor: o ? [14, 24] : [9, 22] }) }).on("click", () => openAt(m)).addTo(pins);
  }
}
const ENV = `<svg viewBox="0 0 28 24" width="28" height="24" aria-hidden="true"><path d="M2 9L14 1l12 8v14H2z" fill="#e08a00" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/><rect x="7" y="11" width="14" height="8.500" rx="1" fill="#fff"/><path d="M7.500 12l6.500 4 6.500-4" fill="none" stroke="#e08a00" stroke-width="1.5"/></svg>`;
function info(m) {
  const nav = `<a href="${gmap(m)}" target="_blank" rel="noopener">用 Google 地圖導航</a>`, where = esc((m[7] ? m[7] + " " : "") + m[3] + m[4]);
  if (m[2] !== "局") return `<b>${esc(m[5] || m[6])}</b><br>${where}<br>${KIND[m[2]] || ""}<br>${nav}`;
  const o = m[9], w = week(o.h), bk = o.b && week(o.b);
  return `<b>${esc(m[5])}</b><br>${where}${esc(m[6])}${w.length ? `<br>${bk ? "郵務：" : ""}${w.map(esc).join("<br>")}` : ""}${bk ? `<br>儲匯：${bk.map(esc).join("<br>")}` : ""}${o.n ? `<br><span class="dim">${o.n.split(/<br ?\/?>/).filter(Boolean).map(esc).join("<br>")}</span>` : ""}${o.tel ? `<br>${esc(o.tel)}` : ""}<br>${nav}`;
}
function openAt(m) { popup = L.popup({ offset: [0, map.getZoom() >= PIN ? -16 : -2], autoPanPaddingTopLeft: [12, 120], maxWidth: 270 }).setLatLng([m[0], m[1]]).setContent(info(m)).openOn(map); }

function filter(move = true) {
  const c = $("mc").value, a = $("ma").value, q = plain($("mq").value.trim());
  const ok = M.filter(m => show[group3(m)] && (!c || m[3] === c) && (!a || m[4] === a) && (!q || plain(m[3] + m[4] + m[6] + m[5]).includes(q)));
  shown = ok.filter(m => !m[8]); lost = ok.filter(m => m[8]);
  // 普通 → 限時 → 郵局，重要的畫在上面
  dots.set([...shown].sort((x, y) => "普限局".indexOf(group3(x)) - "普限局".indexOf(group3(y))));
  drawPins();
  $("mn").textContent = ok.length ? `符合 ${shown.length.toLocaleString()} 處${lost.length ? `，另有 ${lost.length} 處座標有誤，沒畫在地圖上` : ""}` : "沒有符合的，換個條件試試";
  $("mf").classList.toggle("on", !!c);
  if (move && shown.length) map.fitBounds(L.latLngBounds(shown.map(m => [m[0], m[1]])).pad(.03), { maxZoom: 17, paddingTopLeft: [10, 110], paddingBottomRight: [10, 20] });
  drawList();
}
function setFilter(c, a) { $("mc").value = c; cityChanged(a); $("mq").value = ""; for (const k in show) show[k] = true; chipsOn(); filter(!!c); }
function chipsOn() { document.querySelectorAll("#kinds button").forEach(b => b.setAttribute("aria-pressed", show[b.dataset.k])); }
function drawList() {
  if (!dots) return;
  const o = me || map.getCenter();
  const N = shown.map(m => [m, map.distance(o, [m[0], m[1]])]).sort((a, b) => a[1] - b[1]).slice(0, 15).map(([m, d]) => { m = [...m]; m.d = d; return m; });
  $("lh").textContent = (me ? "離我最近" : "離地圖中心最近") + (N[0] ? `：${N[0][5] || N[0][6]}` : "");
  $("list").innerHTML = N.map(item).join("") + ($("mc").value || $("mq").value ? lost.slice(0, 20).map(item).join("") : "");
}
$("kinds").onclick = e => { const b = e.target.closest("[data-k]"); if (!b || !M.length) return; show[b.dataset.k] = !show[b.dataset.k]; chipsOn(); filter(false); };
$("mf").onclick = () => { const h = ($("fbox").hidden = !$("fbox").hidden); $("mf").setAttribute("aria-expanded", !h); };
// 下方清單：點標題開關，也能用手指拖。清單捲到最上面再往下拉就會關。
const sheet = $("boxl"), lb = $("lb");
const fitMap = () => map?.invalidateSize({ pan: false });
function setSheet(open) {
  lb.style.height = ""; sheet.classList.remove("drag"); sheet.classList.toggle("open", open);
  $("lt").setAttribute("aria-expanded", open);
  if (!open) lb.scrollTop = 0;
  setTimeout(fitMap, 280);
}
let pull = null, pulledAt = 0;
sheet.addEventListener("touchstart", e => {
  pull = null;
  if (e.touches.length > 1 || innerWidth >= 900) return;
  const head = $("lt").contains(e.target);
  if (!head && lb.scrollTop > 0) return;
  pull = { y: e.touches[0].clientY, x: e.touches[0].clientX, head, h: lb.offsetHeight, on: false, v: 0, last: e.touches[0].clientY, t: e.timeStamp };
}, { passive: true });
sheet.addEventListener("touchmove", e => {
  if (!pull) return;
  const { clientX: x, clientY: y } = e.touches[0], dy = y - pull.y;
  if (!pull.on) {
    if (Math.abs(dy) < 6) return;
    if (Math.abs(x - pull.x) > Math.abs(dy) || (!pull.head && dy < 0)) { pull = null; return; } // 橫滑，或往上捲清單
    pull.on = true; pull.y = y; sheet.classList.add("drag");
  }
  if (e.cancelable) e.preventDefault();
  const dt = e.timeStamp - pull.t;
  if (dt > 0) pull.v = .6 * ((y - pull.last) / dt) + .4 * pull.v;
  pull.last = y; pull.t = e.timeStamp;
  lb.style.height = Math.max(0, Math.min(innerHeight * .42, pull.h - (y - pull.y))) + "px";
}, { passive: false });
const drop = e => {
  const p = pull; pull = null;
  if (!p?.on) return;
  pulledAt = Date.now();
  const h = lb.offsetHeight, full = innerHeight * .42, v = e.timeStamp - p.t > 90 ? 0 : p.v;
  const open = v > .35 ? false : v < -.35 ? true : p.h > full / 2 ? h > full * .7 : h > full * .3;
  sheet.classList.remove("drag"); void lb.offsetHeight; // 從放手的高度接著動畫
  setSheet(open);
};
sheet.addEventListener("touchend", drop); sheet.addEventListener("touchcancel", drop);
$("lt").onclick = () => { if (Date.now() - pulledAt > 400) setSheet(!sheet.classList.contains("open")); };
$("mc").onchange = () => { me = null; cityChanged(); filter(); };
$("ma").onchange = () => { me = null; filter(); };
let mqT; $("mq").oninput = () => { clearTimeout(mqT); mqT = setTimeout(() => M.length && filter(), 350); };
// 位置只留在記憶體裡，不存檔也不送出。已經允許定位的人，一打開就先讀好；還沒允許的，等按下按鈕才問。
let dot, here = null, hereAt = 0, asking = null;
const locate = () => (asking ??= new Promise((ok, no) => navigator.geolocation.getCurrentPosition(p => {
  here = L.latLng(p.coords.latitude, p.coords.longitude); hereAt = Date.now(); ok(here);
}, no, { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 })).finally(() => (asking = null)));
async function preload() {
  if (framed || !navigator.geolocation || document.hidden || Date.now() - hereAt < 60000) return;
  try { if ((await navigator.permissions.query({ name: "geolocation" })).state === "granted") await locate(); } catch {}
}
preload();
document.addEventListener("visibilitychange", preload);
const calm = matchMedia("(prefers-reduced-motion:reduce)");
function putDot(ll) {
  if (dot) dot.setLatLng(ll);
  else dot = L.marker(ll, { interactive: false, keyboard: false, zIndexOffset: 1000, icon: L.divIcon({ className: "here", iconSize: [18, 18] }) }).addTo(map);
}
function flyHome(ll) {
  me = ll; putDot(ll); map.closePopup();
  const z = Math.max(map.getZoom(), 16);
  if (calm.matches) { map.setView(ll, z); return; }
  // 飛行途中先淡掉行政區圖形（小點自己會跟著變）
  const box = map.getContainer(), end = () => box.classList.remove("flying");
  if (z - map.getZoom() > 1) box.classList.add("flying");
  map.once("moveend", end); setTimeout(end, 3500);
  map.flyTo(ll, z, { duration: Math.min(2.4, .8 + (z - map.getZoom()) * .17) });
}
$("near").onclick = async () => {
  if (!M.length) return;
  if ($("mc").value || $("mq").value) { $("mc").value = ""; $("mq").value = ""; cityChanged(); filter(false); }
  map.off("dragstart", forget); map.once("dragstart", forget);
  const old = here;
  if (old) flyHome(old); else $("near").textContent = "定位中…";
  if (old && Date.now() - hereAt < 20000) return;
  try {
    const ll = await locate();
    if (!old) flyHome(ll);
    else if (me && map.distance(old, ll) > 25) { // 背景更新後位置有變，平移過去
      const go = () => { if (me) { me = ll; putDot(ll); map.panTo(ll, { duration: .6 }); } };
      map.getContainer().classList.contains("flying") ? map.once("moveend", () => setTimeout(go, 50)) : go();
    }
  } catch { if (!old) toast("拿不到你的位置，請允許瀏覽器定位"); }
  $("near").textContent = "離我最近";
};
function forget() { me = null; }

// ---------- 淺色、深色 ----------
$("theme").onclick = () => {
  const t = dark() ? "light" : "dark";
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem("theme", t); } catch {}
  document.querySelector("meta[name=theme-color]").content = t === "dark" ? "#121715" : "#ffffff";
  paintMap(); if (G) drawGame();
};

// ---------- 縮區號 ----------
let gcoast, gcounty, gtile, tileOK = false, glab, labs = [], hitSet = new Set(), gm, gshape, gdots, code = "", G, gT, gLast = "";
const sys = () => +$("gsys").value;
const chunk = (s, n) => s.match(new RegExp(`.{${n}}`, "g")) || [];
function zipsOf(r) { const n = sys() - 3, i = n === 3 ? 2 : 4; return [chunk(r[i], n), chunk(r[i + 1], n)]; }
function count(p) {
  let a = 0, b = 0;
  for (const r of G) {
    if (!(p.length <= 3 ? r[0].startsWith(p) : p.startsWith(r[0]))) continue;
    const [x, y] = zipsOf(r), e = p.slice(3);
    a += e ? x.filter(z => z.startsWith(e)).length : x.length; b += e ? y.filter(z => z.startsWith(e)).length : y.length;
  }
  return [a, b];
}
let gready;
function showGame() { return (gready ??= initGame().catch(e => { gready = null; console.error(e); $("say").textContent = "資料沒有載入成功，請重新整理。"; })); }
async function initGame() {
  gm ??= L.map("gmap", { renderer: L.canvas({ padding: .5 }), zoomControl: false, zoomSnap: .25, minZoom: 5, maxZoom: 17, attributionControl: true }).setView([23.8, 121], 7);
  if (!framed && !gtile) gtile = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).on("tileload", () => { if (!tileOK) { tileOK = true; paint(); } });
  gm.attributionControl.setPrefix("");
  gm.off("moveend", gnames).on("moveend", gnames).off("zoomend", thin).on("zoomend", thin);
  [G, gT] = await Promise.all([get("codes.json"), towns(), get("index.json")]);
  gshape = {};
  for (const t of gT) gshape[t.key] = L.polygon(t.poly, { smoothFactor: .5 }).addTo(gm).on("click", () => {
    const z = G.find(r => r[1].includes(t.key))?.[0]; // 點地圖也能縮
    if (!z || code.startsWith(z)) return;
    rolling = null; // 每點一次多縮一碼；點到範圍外就換到那邊同樣的層級
    code = z.slice(0, z.startsWith(code) ? code.length + 1 : Math.min(code.length, 3)); drawGame();
  });
  gcounty = L.polyline(gT.county, { interactive: false, smoothFactor: .5 });
  gcoast = L.polyline(gT.coast, { interactive: false, smoothFactor: .5 });
  gdots = L.layerGroup().addTo(gm); glab = L.layerGroup().addTo(gm);
  while (code && !count(code).some(Boolean)) code = code.slice(0, -1);
  keepDrawn(gm, gm.options.renderer);
  drawGame();
}
// 街道粗細：碼數越少、看得越遠就越細；4 碼時太密，不分虛實線
let streetLines = [];
function thin() {
  const z = gm.getZoom(), few = code.length === sys(), many = code.length === 4;
  let w = z < 12.5 ? .8 : z < 13.5 ? 1.1 : z < 14.5 ? 1.7 : z < 15.5 ? 2.4 : 3.2;
  w = few ? Math.max(2.2, w * 1.3) : many ? w : Math.max(1.1, w * 1.15);
  for (const l of streetLines) {
    if (l.spot) l.setStyle({ weight: many ? 1 : 1.5 }).setRadius(few ? 5 : many ? 2.5 : 3.5);
    else l.setStyle({ weight: w, opacity: many ? .8 : .9, dashArray: l.whole || many ? null : `${(w * 1.6).toFixed(1)} ${(w * 2 + 1.5).toFixed(1)}` });
  }
}
function paint() {
  // 沒輸入：只有輪廓；1 碼：縣市界；2 碼起：鄉鎮市區界
  const dk = dark(), lv = Math.min(code.length, 3), deep = lv === 3 && tileOK;
  const on = lv ? (dk ? "#1f5a40" : "#bfead5") : dk ? "#1a3a2b" : "#e3f4eb", off = dk ? "#151c19" : "#ffffff";
  for (const t of gT) {
    const hit = hitSet.has(t.key), fill = hit ? on : off;
    gshape[t.key].setStyle(lv < 2 ? { weight: 1, color: fill, fillColor: fill, fillOpacity: 1 } // 邊線同底色，看不出鄉鎮
      : hit ? { weight: 1.2, color: dk ? "#4fb988" : "#3aa377", fillColor: on, fillOpacity: code.length > 3 ? .3 : deep ? .4 : .9 }
      : { weight: .7, color: dk ? "#2b3832" : "#d3dcd7", fillColor: off, fillOpacity: deep ? .1 : 1 });
  }
  gcounty.setStyle({ weight: lv === 1 ? 1.2 : 1.4, color: dk ? "#4d6b5d" : "#8fb3a2" });
  gcoast.setStyle({ weight: 1.2, color: dk ? "#4d6b5d" : "#8fb3a2" });
  lv === 1 || lv === 2 ? gcounty.addTo(gm) : gcounty.remove();
  lv < 3 ? gcoast.addTo(gm) : gcoast.remove();
}
// 地名標籤：會重疊的就不放
function gnames() {
  if (!glab) return;
  glab.clearLayers();
  const used = [], top = $("gcard").offsetHeight + 18, size = gm.getSize();
  for (const [ll, name] of labs) {
    const p = gm.latLngToContainerPoint(ll), w = name.length * 7 + 4;
    // 上、下、右、左依序試，都會重疊才不放
    for (const [dx, dy] of [[0, -13], [0, 14], [w + 9, 0], [-w - 9, 0]]) {
      const x = p.x + dx, y = p.y + dy;
      if (y < top || y > size.y - 12 || x < w || x > size.x - w) continue;
      if (used.some(q => Math.abs(q[0] - x) < w + q[2] && Math.abs(q[1] - y) < 18)) continue;
      used.push([x, y, w]);
      L.marker(ll, { interactive: false, keyboard: false, icon: L.divIcon({ className: "tl", html: `<span>${esc(name)}</span>`, iconSize: [0, 0], iconAnchor: [-dx, -dy] }) }).addTo(glab);
      break;
    }
  }
}
async function drawGame() {
  const me = code, n = sys();
  if (location.hash.startsWith("#narrow")) history.replaceState(null, "", "#narrow" + (code ? "-" + code : ""));
  $("boxes").innerHTML = Array.from({ length: n }, (_, i) => `<i class="${i === code.length ? "now" : code[i] ? "f" : ""}">${code[i] || ""}</i>`).join("");
  const next = [...Array(10).keys()].map(d => count(code + d)), sum = next.map(x => x[0] + x[1]), full = code.length === n;
  $("pad").innerHTML = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map(d => `<button type="button" data-d="${d}" ${full || !sum[d] ? "disabled" : ""}>${d}<small>${full ? "" : sum[d].toLocaleString()}</small></button>`).join("");
  $("back").disabled = $("reset").disabled = !code;
  const rows = G.filter(r => r[0].startsWith(code.slice(0, 3))), on = new Set(rows.flatMap(r => r[1])), [a, b] = count(code);
  const names = [...on].map(k => k.split("/")), cities = [...new Set(names.map(x => x[0]))];
  const where = code.length < 3 ? (cities.length > 8 ? `${cities.length} 個縣市` : cities.join("、")) + `，${on.size} 個鄉鎮市區` : names.map(x => x.join("")).join("、");
  $("say").innerHTML = full ? `<b>${esc(code.slice(0, 3))} ${esc(code.slice(3))}</b><br><strong>${esc(where)}</strong>`
    : `${code ? `${esc(code)} 開頭有` : "全台灣有"} <b>${(a + b).toLocaleString()}</b> 個郵遞區號<br><span class="dim">${esc(where)}</span><br><span class="tag">一般 ${a.toLocaleString()}</span>${b ? `<span class="tag r">機關大樓專用 ${b.toLocaleString()}</span>` : ""}`;
  hitSet = on; paint();
  if (gtile) code.length >= 3 ? gtile.addTo(gm) : gtile.remove();
  let box = null;
  const hitT = gT.filter(t => on.has(t.key));
  for (const t of hitT) { const bb = code.length === 3 || rows.length === 1 ? gshape[t.key].getBounds() : t.big; box = box ? box.extend(bb) : L.latLngBounds(bb.getSouthWest(), bb.getNorthEast()); }
  if (code.length < 2) { // 縣市名放在該縣市符合範圍的中間；一開始不標
    const c = {};
    for (const t of code ? hitT : []) { const w = area(t.big), p = t.big.getCenter(), o = (c[t.city] ??= [0, 0, 0]); o[0] += p.lat * w; o[1] += p.lng * w; o[2] += w; }
    labs = Object.entries(c).sort((x, y) => y[1][2] - x[1][2]).map(([n, [y, x, w]]) => [L.latLng(y / w, x / w), n]);
  } else labs = [...hitT].sort((x, y) => area(y.big) - area(x.big)).map(t => [t.big.getCenter(), t.name]);
  gdots.clearLayers(); streetLines = []; $("glist").innerHTML = "";
  gm.invalidateSize({ pan: false });
  const fly = (b, z = 16) => { if (gLast === (gLast = b.toBBoxString() + code.length)) return gnames(); glab.clearLayers(); gm.flyToBounds(b, { duration: matchMedia("(prefers-reduced-motion:reduce)").matches ? 0 : .8, paddingTopLeft: [18, Math.min($("gcard").offsetHeight, gm.getSize().y * .44) + 20], paddingBottomRight: [18, 24], maxZoom: z }); };
  if (box && code.length <= 3) fly(box);
  if (code.length < 3) return;
  let S, citiesD;
  try {
    const idx = await get("index.json");
    [S, ...citiesD] = await Promise.all([streets(code.slice(0, 3)), ...cities.map(c => loadCity(idx.cities.find(x => x[0] === c)[1]))]);
  } catch { $("glist").innerHTML = `<p class="note">路段資料沒有載入成功，請退一碼再試。</p>`; return; }
  if (me !== code || n !== sys()) return;
  const dk = dark();
  for (const g of S.values()) if (g.lines.length) L.polyline(g.lines, { weight: 1, color: dk ? "#3f5048" : "#a9bab1", opacity: .8, interactive: false, smoothFactor: 1.5 }).addTo(gdots);
  if (code.length === 3) return;

  const hits = [], k = n === 6 ? 0 : 1;
  citiesD.forEach((D, i) => D.forEach(([ar, , R]) => {
    const key = cities[i] + "/" + ar;
    if (!on.has(key)) return;
    for (const [road, t] of Object.entries(R)) for (const x of split(t[k])) if (x.zip.startsWith(code)) {
      // 規則點名巷弄就描那條巷，沒有再退回整條路
      const ln = x.scope.match(/^\d+巷(\d+弄)?/)?.[0];
      let at = ln && S.has(key + road + ln) ? key + road + ln : key + road, full = x.scope === (at === key + road ? "全" : ln + "全");
      if (!S.has(at)) { at = key + road.replace(/\d+段$/, ""); full = false; }
      if (!S.has(at)) for (let q = road.length - 1; q > 2; q--) if (/[路街道段]$/.test(road.slice(0, q)) && S.has(key + road.slice(0, q))) { at = key + road.slice(0, q); break; } // 「中興路2段日新巷」退回中興路2段
      hits.push({ ...x, road: (on.size > 1 ? ar : "") + road, at: S.has(at) ? at : "", full });
    }
  }));
  hits.sort((x, y) => x.zip - y.zip);
  const draw = new Map();
  for (const h of hits) if (h.at) draw.set(h.at, draw.get(h.at) || h.full);
  let B = null; const tags = [];
  for (const [at, whole] of [...draw].sort((x, y) => x[1] - y[1])) {
    const g = S.get(at), c = dk ? "#62cf9b" : "#0b7a4e";
    if (g.lines.length) { const l = L.polyline(g.lines, { color: c, interactive: false, smoothFactor: 1 }); l.whole = whole; streetLines.push(l); }
    if (g.point) { const l = L.circleMarker(g.point, { radius: 6, color: dk ? "#121715" : "#fff", weight: 2, fillColor: c, fillOpacity: 1, ...(g.guess && { color: c, fillColor: dk ? "#121715" : "#fff" }), interactive: false }); l.spot = true; streetLines.push(l); }
    B = B ? B.extend(g.b) : L.latLngBounds(g.b.getSouthWest(), g.b.getNorthEast());
    tags.push([g.mid, g.name, g.len]);
  }
  thin(); for (const l of streetLines) l.addTo(gdots);
  if (tags.length) labs = tags.sort((x, y) => y[2] - x[2]).slice(0, code.length === 4 ? 10 : 60);
  const lost = new Set(hits.filter(h => !h.at).map(h => h.road)).size;
  if (code.length > 4 || !draw.size) $("say").insertAdjacentHTML("beforeend", draw.size
    ? `<br><span class="dim">${[...draw.values()].some(v => !v) ? "實線是整條，虛線是只有部分門牌" : "線是街道"}${[...draw.keys()].some(k => S.get(k).point && !S.get(k).guess) ? "，圓點是地名位置" : ""}${[...draw.keys()].some(k => S.get(k).guess) ? "，空心圓是推估的大略位置" : ""}${lost ? `。另有 ${lost} 個名稱地圖上查不到` : ""}</span>`
    : `<br><span class="dim">這些名稱在街道地圖資料裡都找不到，只能標出整個鄉鎮市區</span>`);
  $("glist").innerHTML = `<table>${hits.slice(0, 120).map(h => `<tr${h.at ? ` data-z="${esc(h.at)}"` : ""}>${full ? "" : `<td>${h.zip}</td>`}<td>${esc(h.road)} <span class="dim">${esc(h.scope)}${!h.at ? "・未標出" : S.get(h.at).guess ? "・大略位置" : ""}</span>${h.bulk ? `<br><span style="color:var(--red)">${esc(h.bulk)}</span>` : ""}${/按址/.test(h.note) ? `<br><span class="dim">不按址投遞</span>` : ""}</td></tr>`).join("")}</table>${hits.length > 120 ? `<p class="dim">只列前 120 筆，再輸入一碼可以縮小。</p>` : ""}`;
  fly(B || box);
}
// 街道：每個前三碼一個檔
const streetMemo = {};
const streets = z => (streetMemo[z] ??= get(`streets/${z}.json`).then(rows => new Map(rows.map(([area3, name, L0, guess]) => {
  const L1 = L0.map(q => { let y = 0, x = 0; const o = []; for (let i = 0; i < q.length; i += 2) o.push([(y += q[i]) / 1e5, (x += q[i + 1]) / 1e5]); return o; });
  const lines = L1.filter(l => l.length > 1), b = L.latLngBounds(L1.flat());
  const long = l => l.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) : 0), 0);
  const big = lines.map(l => [long(l), l]).sort((p, q) => q[0] - p[0])[0];
  return [area3 + name, { name, guess: !!guess, lines, point: lines.length ? null : L1[0][0], b, len: big ? big[0] : 0, mid: L.latLng(big ? big[1][big[1].length >> 1] : L1[0][0]) }];
}))).catch(e => { delete streetMemo[z]; if (e.message === "404") return new Map(); throw e; }));
$("glist").onclick = async e => { const t = e.target.closest("[data-z]"); if (t) { const g = (await streets(code.slice(0, 3))).get(t.dataset.z); if (g) { gLast = ""; gm.flyToBounds(g.b.pad(.2), { duration: .6, maxZoom: 17, paddingTopLeft: [18, $("gcard").offsetHeight + 16], paddingBottomRight: [18, 24] }); } } };
const press = d => { if (G && code.length < sys() && count(code + d).some(Boolean)) { code += d; drawGame(); } };
$("pad").onclick = e => { const b = e.target.closest("[data-d]"); if (b) press(b.dataset.d); };
$("back").onclick = () => { code = code.slice(0, -1); drawGame(); };
$("reset").onclick = () => { code = ""; drawGame(); };
$("gsys").onchange = () => { if (!G) return; code = code.slice(0, 3); drawGame(); };
let rolling;
$("rand").onclick = async () => {
  if (!G) return;
  const my = (rolling = {}), all = G.flatMap(r => zipsOf(r).flat().map(e => r[0] + e)), z = all[Math.floor(Math.random() * all.length)];
  code = ""; drawGame();
  for (const d of z) { await new Promise(r => setTimeout(r, 900)); if (rolling !== my || !location.hash.startsWith("#narrow")) return; code += d; drawGame(); }
};
for (const id of ["back", "reset", "pad", "gsys"]) $(id).addEventListener("click", () => (rolling = null), true);
addEventListener("keydown", e => {
  if (!location.hash.startsWith("#narrow") || e.ctrlKey || e.metaKey || e.altKey || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
  if (/^\d$/.test(e.key)) { rolling = null; press(e.key); } else if (e.key === "Backspace") { rolling = null; $("back").click(); }
});

new ResizeObserver(() => { if (!$("mailbox").hidden) map?.invalidateSize({ pan: false }); if (!$("narrow").hidden) gm?.invalidateSize({ pan: false }); }).observe(document.querySelector("main"));

// ---------- 分頁 ----------
function route() {
  const [, tab, num] = location.hash.match(/^#(mailbox|narrow)(?:-(\d{1,6}))?$/) || [], v = tab || "address";
  if (num && num !== code) { code = num; if (num.length > sys()) $("gsys").value = "6"; if (G) drawGame(); }
  for (const s of ["address", "mailbox", "narrow"]) $(s).hidden = s !== v;
  document.querySelectorAll("nav a").forEach(a => (a.hash === "#" + v ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  document.querySelector("footer").hidden = v !== "address";
  if (v === "mailbox") { showMap(); map?.invalidateSize(); }
  if (v === "narrow") { showGame(); gm?.invalidateSize(); }
}
addEventListener("hashchange", () => { route(); scrollTo(0, 0); });
try { const q = localStorage.getItem("q"); if (q) $("q").value = q; } catch {}
route(); search();
get("index.json").then(i => ($("ver").textContent = `3+3 資料 ${i.zip6Date}，郵筒資料 ${i.mailboxDate}（${i.mailboxes.toLocaleString()} 處）${i.offices ? `，郵局資料 ${i.officeDate}（${i.offices.toLocaleString()} 處）` : ""}。`)).catch(() => {});
if ("serviceWorker" in navigator && !framed) navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).catch(() => {});

// ---------- 自動更新 ----------
// 打開或切回來時比對版本，有新版就重新載入。輸入的地址與區號都會保留。
const VERSION = "1c29b14600";
async function checkVersion() {
  if (framed || document.hidden) return;
  try {
    const r = await fetch("version.txt?t=" + Date.now(), { cache: "no-store" }), v = r.ok ? (await r.text()).trim() : "";
    if (!/^\w{10}$/.test(v) || v === VERSION || sessionStorage.getItem("tried") === v) return;
    sessionStorage.setItem("tried", v); // 同一版只試一次，避免一直重載
    await Promise.all(["./", "app.js?v=" + v, "engine.js?v=" + v].map(u => fetch(u, { cache: "reload" })));
    if (/INPUT|TEXTAREA/.test(document.activeElement?.tagName)) return addEventListener("focusout", () => location.reload(), { once: true });
    location.reload();
  } catch {}
}
checkVersion();
document.addEventListener("visibilitychange", checkVersion);
