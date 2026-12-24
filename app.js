import { lookup } from "./engine.js";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const memo = {};
const get = f => (memo[f] ??= fetch(`data/${f}`).then(r => { if (!r.ok) throw Error(r.status); return r.json(); }).catch(e => { delete memo[f]; throw e; }));
const loadCity = s => get(`zip/${s}.json`);
const boxes = z => [...z].map(c => `<i>${esc(c)}</i>`).join("");
const gmap = m => `https://www.google.com/maps/search/?api=1&query=${m[8] ? encodeURIComponent(m[3] + m[4] + m[5]) : m[0] + "," + m[1]}`;
const KIND = { 限普: "限時、普通", 普: "普通", 限: "限時" };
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
  if (s) h += `<div class="zip old"><span>3+2 舊碼</span><b>${o ? boxes(o.zip) : '<span>舊資料沒有這個門牌</span>'}</b></div>`;
  h += "</div>";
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
const item = m => `<div class="item"><span class="mb k-${esc(m[2])}"></span><button type="button" ${m[8] ? "" : `data-at="${m[0]},${m[1]}"`}>${esc((/^\d/.test(m[5]) ? m[6] : "") + m[5] || m[6])}<br><span class="dim">${m[8] ? "座標待確認・" : ""}${esc(m[3] + m[4])}・${KIND[m[2]] || "信筒"}${m.d != null ? "・" + (m.d < 1000 ? Math.round(m.d / 10) * 10 + " 公尺" : (m.d / 1000).toFixed(1) + " 公里") : ""}</span></button><a href="${gmap(m)}" target="_blank" rel="noopener">導航</a></div>`;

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
    const ll = p.dataset.at.split(",").map(Number), k = marks.find(x => x.m[0] === ll[0] && x.m[1] === ll[1]);
    if (k && !group.hasLayer(k)) setFilter("", "");
    if (k) group.zoomToShowLayer(k, () => k.openPopup()); else map.setView(ll, 17);
    $("map").scrollIntoView({ block: "center" });
  }
});

// ---------- 行政區圖形 ----------
let townsP;
const towns = () => (townsP ??= get("towns.json").then(T => {
  const { scale: [sx, sy], translate: [tx, ty] } = T.transform;
  const arcs = T.arcs.map(a => { let x = 0, y = 0; return a.map(([dx, dy]) => [(y += dy) * sy + ty, (x += dx) * sx + tx]); });
  const ring = r => r.flatMap((i, n) => { const a = i < 0 ? [...arcs[~i]].reverse() : arcs[i]; return n ? a.slice(1) : a; });
  return T.towns.map(t => {
    const poly = (t.type === "Polygon" ? [t.arcs] : t.arcs).map(p => p.map(ring));
    // 標籤放在最大一塊的中心
    const big = poly.map(p => L.latLngBounds(p[0])).sort((a, b) => area(b) - area(a))[0];
    return { key: t.n.join("/"), city: t.n[0], name: t.n[1], poly, big };
  });
}).catch(e => { townsP = null; throw e; }));
const area = b => (b.getNorth() - b.getSouth()) * (b.getEast() - b.getWest());
const dark = () => getComputedStyle(document.body).colorScheme === "dark" || document.documentElement.dataset.theme === "dark" || (document.documentElement.dataset.theme !== "light" && matchMedia("(prefers-color-scheme:dark)").matches);

// ---------- 找郵筒 ----------
let map, group, marks = [], ready, M = [], me = null;
const framed = (() => { try { return self !== top; } catch { return true; } })();
function showMap() { return (ready ??= initMap().catch(e => { ready = null; console.error(e); $("mn").textContent = "郵筒資料沒有載入成功，請重新整理。"; })); }
async function initMap() {
  if (!map) {
    map = L.map("map", { preferCanvas: true, minZoom: 6, maxZoom: 19 }).setView([23.8, 121], 7);
    if (!framed) { // 內嵌預覽會擋外部圖磚，此時只畫行政區
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
      
    }
    map.on("moveend", drawList);
  }
  const [idx, data, T] = await Promise.all([get("index.json"), get("mailboxes.json"), towns()]);
  M = data;
  const land = L.layerGroup().addTo(map);
  if (!framed) setTimeout(() => { if (document.querySelector("#map .leaflet-tile-loaded")) map.removeLayer(land); }, 2500);
  for (const t of T) L.polygon(t.poly, { weight: 1, color: dark() ? "#4a6257" : "#9db5a8", fillColor: dark() ? "#1d2b24" : "#f6faf7", fillOpacity: 1, interactive: false, smoothFactor: .5 }).addTo(land);
  const labels = L.layerGroup();
  for (const t of T) L.marker(t.big.getCenter(), { interactive: false, keyboard: false, icon: L.divIcon({ className: "tl", html: `<span>${esc(t.name)}</span>`, iconSize: [0, 0] }) }).addTo(labels);
  const lab = () => { const on = map.getZoom() >= 11 && map.hasLayer(land); if (on !== map.hasLayer(labels)) on ? labels.addTo(map) : map.removeLayer(labels); };
  map.on("zoomend layerremove", e => e.type === "zoomend" || e.layer === land ? lab() : 0);
  group = L.markerClusterGroup({ showCoverageOnHover: false, maxClusterRadius: 46, chunkedLoading: true, iconCreateFunction: c => { const n = c.getChildCount(), s = n < 10 ? 30 : n < 100 ? 36 : 44; return L.divIcon({ className: "cl", html: n, iconSize: [s, s] }); } }).addTo(map);
  marks = M.filter(m => !m[8]).map(m => {
    const k = L.marker([m[0], m[1]], { title: m[5], icon: L.divIcon({ className: `mb k-${m[2]}`, iconSize: [18, 22], iconAnchor: [9, 22], popupAnchor: [0, -20] }) });
    k.m = m;
    k.bindPopup(() => `<b>${esc(m[5] || m[6])}</b><br>${esc((m[7] ? m[7] + " " : "") + m[3] + m[4])}<br>${KIND[m[2]] || ""}<br><a href="${gmap(m)}" target="_blank" rel="noopener">用 Google 地圖導航</a>`);
    return k;
  });
  $("mc").innerHTML = `<option value="">全部縣市</option>` + idx.cities.map(c => `<option>${esc(c[0])}</option>`).join("");
  cityChanged(); filter(false);
  if (!framed && navigator.geolocation) $("near").hidden = false;
}
async function cityChanged(a = "") {
  const c = $("mc").value, n = {};
  for (const m of M) if (m[3] === c) n[m[4]] = (n[m[4]] || 0) + 1;
  $("ma").innerHTML = `<option value="">${c ? "全部鄉鎮市區" : "先選縣市"}</option>` + Object.keys(n).map(k => `<option value="${esc(k)}">${esc(k)}（${n[k]}）</option>`).join("");
  $("ma").disabled = !c; $("ma").value = a;
}
let shown = [], lost = [];
function filter(move = true) {
  const c = $("mc").value, a = $("ma").value, k = $("mk").value, q = plain($("mq").value.trim());
  shown = marks.filter(({ m }) => (!c || m[3] === c) && (!a || m[4] === a) && m[2].includes(k) && (!q || plain(m[3] + m[4] + m[6] + m[5]).includes(q)));
  group.clearLayers(); group.addLayers(shown);
  lost = M.filter(m => m[8] && (!c || m[3] === c) && (!a || m[4] === a) && m[2].includes(k) && (!q || plain(m[3] + m[4] + m[6] + m[5]).includes(q)));
  $("mn").textContent = shown.length + lost.length ? `符合 ${shown.length.toLocaleString()} 處${lost.length ? `，另有 ${lost.length} 處座標有誤，沒畫在地圖上` : ""}` : "沒有符合的郵筒，換個條件試試";
  if (move && shown.length) map.fitBounds(L.latLngBounds(shown.map(k => k.getLatLng())).pad(.08), { maxZoom: 17 });
  drawList();
}
function setFilter(c, a) { $("mc").value = c; cityChanged(a); $("mk").value = ""; $("mq").value = ""; filter(!!c); }
function drawList() {
  if (!group) return;
  const o = me || map.getCenter();
  $("lh").textContent = me ? "離我最近" : "離地圖中心最近";
  const L10 = shown.map(k => ({ k, d: map.distance(o, k.getLatLng()) })).sort((a, b) => a.d - b.d).slice(0, 10);
  $("list").innerHTML = L10.map(({ k, d }) => { const m = [...k.m]; m.d = d; return item(m); }).join("") + ($("mc").value || $("mq").value ? lost.slice(0, 20).map(item).join("") : "");
}
$("mc").onchange = () => { me = null; cityChanged(); filter(); };
$("ma").onchange = () => { me = null; filter(); }; $("mk").onchange = () => filter(false);
let mqT; $("mq").oninput = () => { clearTimeout(mqT); mqT = setTimeout(() => marks.length && filter(), 350); };
let dot;
$("near").onclick = () => {
  $("mn").textContent = "定位中…";
  navigator.geolocation.getCurrentPosition(p => {
    setFilter("", ""); me = L.latLng(p.coords.latitude, p.coords.longitude);
    dot?.remove(); dot = L.circleMarker(me, { radius: 8, color: "#fff", weight: 3, fillColor: "#1a73e8", fillOpacity: 1 }).addTo(map);
    map.setView(me, 16);
    map.once("dragstart", () => { me = null; });
  }, () => { $("mn").textContent = "拿不到你的位置，請允許瀏覽器定位，或改用縣市篩選。"; }, { enableHighAccuracy: true, timeout: 10000 });
};

// ---------- 縮區號 ----------
let gm, gshape, gdots, code = "", G, gT, gLast = "";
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
  gm ??= L.map("gmap", { preferCanvas: true, zoomControl: false, zoomSnap: .25, minZoom: 5, maxZoom: 17, attributionControl: false }).setView([23.8, 121], 7);
  [G, gT] = await Promise.all([get("codes.json"), towns(), get("index.json")]);
  gshape = {};
  for (const t of gT) gshape[t.key] = L.polygon(t.poly, { interactive: false, smoothFactor: .5 }).addTo(gm);
  gdots = L.layerGroup().addTo(gm);
  while (code && !count(code).some(Boolean)) code = code.slice(0, -1);
  drawGame();
}
async function drawGame() {
  const me = code, n = sys();
  if (location.hash.startsWith("#narrow")) history.replaceState(null, "", "#narrow" + (code ? "-" + code : ""));
  $("boxes").innerHTML = Array.from({ length: n }, (_, i) => `<i class="${i === code.length ? "now" : ""}">${code[i] || ""}</i>`).join("");
  const next = [...Array(10).keys()].map(d => count(code + d)), sum = next.map(x => x[0] + x[1]), mx = Math.max(...sum, 1), full = code.length === n;
  $("pad").innerHTML = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map(d => `<button type="button" data-d="${d}" ${full || !sum[d] ? "disabled" : ""}>${d}<small>${full ? "" : sum[d].toLocaleString()}</small>${full ? "" : `<u style="width:${(sum[d] / mx) * 100}%"></u>`}</button>`).join("");
  $("back").disabled = $("reset").disabled = !code;
  const rows = G.filter(r => r[0].startsWith(code.slice(0, 3))), on = new Set(rows.flatMap(r => r[1])), [a, b] = count(code);
  const names = [...on].map(k => k.split("/")), cities = [...new Set(names.map(x => x[0]))];
  const where = code.length < 3 ? (cities.length > 8 ? `${cities.length} 個縣市` : cities.join("、")) + `，${on.size} 個鄉鎮市區` : names.map(x => x.join("")).join("、");
  $("say").innerHTML = full ? `<b>${esc(code)}</b><br>${esc(where)}` : `${code ? `${esc(code)} 開頭` : "全台灣"}有 <b>${(a + b).toLocaleString()}</b> 個郵遞區號<br><span class="dim">一般投遞段 ${a.toLocaleString()}、機關大樓專用 ${b.toLocaleString()}。${esc(where)}</span>`;
  const dk = dark();
  let box = null;
  for (const t of gT) {
    const hit = on.has(t.key);
    gshape[t.key].setStyle({ weight: hit ? 1 : .5, color: hit ? (dk ? "#07130d" : "#fff") : dk ? "#33463c" : "#c3d2ca", fillColor: hit ? (code ? "#cf2029" : "#0a6b45") : dk ? "#1d2b24" : "#f1f6f3", fillOpacity: code.length > 3 && hit ? .35 : 1 });
    if (hit) { const bb = code.length === 3 || rows.length === 1 ? gshape[t.key].getBounds() : t.big; box = box ? box.extend(bb) : L.latLngBounds(bb.getSouthWest(), bb.getNorthEast()); }
  }
  gdots.clearLayers(); $("glist").innerHTML = "";
  const fly = b => { if (gLast !== (gLast = b.toBBoxString())) gm.flyToBounds(b, { duration: matchMedia("(prefers-reduced-motion:reduce)").matches ? 0 : .8, padding: [14, 14], maxZoom: 15 }); };
  if (box && code.length <= 3) fly(box);
  if (code.length < 3) return;
  let boxesM = [], citiesD;
  try {
    const idx = await get("index.json");
    [boxesM, ...citiesD] = await Promise.all([get("mailboxes.json"), ...cities.map(c => loadCity(idx.cities.find(x => x[0] === c)[1]))]);
  } catch { $("glist").innerHTML = `<p class="note">路段資料沒有載入成功，請退一碼再試。</p>`; return; }
  if (me !== code || n !== sys()) return;
  const hits = [], k = n === 6 ? 0 : 1;
  citiesD.forEach((D, i) => D.forEach(([ar, , R]) => {
    if (!on.has(cities[i] + "/" + ar)) return;
    for (const [road, t] of Object.entries(R)) for (const x of t[k] ? t[k].split(";") : []) if (x.startsWith(code)) { const j = x.indexOf(":"), [sc, bk] = x.slice(j + 1).split("|"); hits.push([x.slice(0, j), (on.size > 1 ? ar : "") + road, sc, bk]); }
  }));
  if (n === 6) {
    const P = boxesM.filter(m => !m[8] && m[7]?.startsWith(code));
    for (const m of P) L.circleMarker([m[0], m[1]], { radius: 5, color: "#fff", weight: 1.5, fillColor: "#0a6b45", fillOpacity: 1 }).bindTooltip(esc(m[5])).addTo(gdots);
    if (code.length > 3) { const b = P.length && L.latLngBounds(P.map(m => [m[0], m[1]])).pad(.15); fly(b && area(b) < area(box) ? b : box); }
    if (code.length > 3 && !P.length) $("say").insertAdjacentHTML("beforeend", `<br><span class="dim">這個範圍沒有郵筒可標示位置，地圖停在鄉鎮市區。</span>`);
  }
  if (code.length === 3) { $("glist").innerHTML = `<p class="dim">再輸入一碼，就會列出路段。${n === 6 ? "地圖上的綠點是郵筒。" : ""}</p>`; return; }
  hits.sort((x, y) => x[0] - y[0]);
  $("glist").innerHTML = `<h2>${full ? "這個區號的範圍" : `符合的路段（${hits.length}）`}</h2><table>${hits.slice(0, 80).map(h => `<tr><td>${h[0]}</td><td>${esc(h[1])} <span class="dim">${esc(h[2])}</span>${h[3] ? `<br>${esc(h[3])}` : ""}</td></tr>`).join("")}</table>${hits.length > 80 ? `<p class="dim">只列前 80 筆，再輸入一碼可以縮小。</p>` : ""}`;
}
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

// ---------- 分頁 ----------
function route() {
  const [, tab, num] = location.hash.match(/^#(mailbox|narrow)(?:-(\d{1,6}))?$/) || [], v = tab || "address";
  if (num && num !== code) { code = num; if (num.length > sys()) $("gsys").value = "6"; if (G) drawGame(); }
  for (const s of ["address", "mailbox", "narrow"]) $(s).hidden = s !== v;
  document.querySelectorAll("nav a").forEach(a => (a.hash === "#" + v ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  if (v === "mailbox") { showMap(); map?.invalidateSize(); }
  if (v === "narrow") { showGame(); gm?.invalidateSize(); }
}
addEventListener("hashchange", () => { route(); scrollTo(0, 0); });
try { const q = localStorage.getItem("q"); if (q) $("q").value = q; } catch {}
route(); search();
get("index.json").then(i => ($("ver").textContent = `3+3 資料 ${i.zip6Date}，郵筒資料 ${i.mailboxDate}（${i.mailboxes.toLocaleString()} 處）。`)).catch(() => {});
if ("serviceWorker" in navigator && !framed) navigator.serviceWorker.register("sw.js").catch(() => {});
