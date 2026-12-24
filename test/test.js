// node test/test.js — 用官方投遞範圍逐條自我檢查，再加上固定案例
import fs from "node:fs";
import assert from "node:assert/strict";
import { lookup, parseScope, matchScope, parseTail, pick } from "../engine.js";

const D = new URL("../data/", import.meta.url);
const read = f => JSON.parse(fs.readFileSync(new URL(f, D), "utf8"));
const index = read("index.json"), cache = {};
const load = async s => (cache[s] ??= read(`zip/${s}.json`));

// 依規則造一個落在範圍內的門牌
function sample(R) {
  let t = R.pre.map(p => `${p.n}${p.s ? "之" + p.s : ""}${p.u}`).join("");
  let n = 1, s = 0;
  if (R.kind === "ge" || R.kind === "range" || R.kind === "eq") [n, s] = R.lo;
  else if (R.kind === "sub") [n, s] = R.lo;
  else if (R.kind === "le") [n, s] = R.hi[1] < 1e6 ? R.hi : [R.hi[0], 0];
  if (R.par !== null && n % 2 !== R.par) { n += 1; s = 0; }
  t += `${n}${s ? "之" + s : ""}${R.unit || "號"}`;
  if (R.unit && R.unit !== "號") t += "1號";
  if (R.floor) { const f = R.floor[0] === -99 ? R.floor[1] : R.floor[0]; t += f < 0 ? `地下${-f}樓` : `${f}樓`; }
  return t;
}

let rules = 0, unparsed = [], missed = [], notListed = [];
for (const [city, slug] of index.cities)
  for (const [area, , roads] of await load(slug))
    for (const [road, texts] of Object.entries(roads))
      texts.forEach((text, old) => {
        for (const item of text ? text.split(";") : []) {
          rules++;
          const zip = item.slice(0, item.indexOf(":")), scope = item.slice(item.indexOf(":") + 1).split(/[|^]/)[0];
          const R = parseScope(scope);
          if (!R) { unparsed.push(scope); continue; }
          const door = sample(R), h = matchScope(R, parseTail(door));
          if (!h || h.needFloor) { missed.push(`${city}${area}${road} ${scope} ← ${door}`); continue; }
          if (!old && !pick(text, parseTail(door)).main && !pick(text, parseTail(door)).others.length) notListed.push(`${city}${area}${road} ${door}`);
        }
      });
console.log(`規則 ${rules} 條；無法解析 ${unparsed.length}；造例不符 ${missed.length}；查無結果 ${notListed.length}`);
if (process.argv.includes("-v")) console.log(unparsed.slice(0, 20), missed.slice(0, 40), notListed.slice(0, 20));
assert.ok(unparsed.length < 10, "投遞範圍出現新的寫法");
assert.ok(missed.length < rules * 0.0005, "比對引擎與規則不一致");
assert.equal(notListed.length, 0);

const cases = [
  ["台北市信義區市府路1號", "110204", "11008", "No. 1, Shifu Rd., Xinyi Dist., Taipei City 110204, Taiwan (R.O.C.)"],
  ["臺北市信義區信義路五段7號89樓", "110615", "11049"],
  ["台北市忠孝東路四段1號", "106070", "10691"],
  ["桃園縣中壢市中央西路二段30號", "320676", "32046"],
  ["１００台北市中正區重慶南路一段122號", "100005", "10048"],
  ["高雄市三民區民族1路100號", "807017", "80761"],
  ["新北市板橋區中山路1段161號", "220242", "22001"],
];
for (const [q, six, five, en] of cases) {
  const r = await lookup(q, index, load);
  assert.equal(r.six?.main?.zip, six, q);
  assert.equal(r.five?.main?.zip, five, q);
  if (en) assert.equal(r.english, en);
}
assert.equal((await lookup("大安區中山路1號", index, load)).status, "which-city");
assert.equal((await lookup("台北市信義區信義路100號", index, load)).status, "no-road");
assert.equal((await lookup("台北市大安區忠孝東路四段", index, load)).status, "need-number");
console.log("固定案例通過");
