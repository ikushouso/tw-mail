#!/usr/bin/env python3
"""把原始資料轉成網站用的小檔。

  python3 -I scripts/build_data.py --zip6 data.json --zip5 Zip32.json --mailbox mailbox-locations.js --towns towns-10t.json --out data

只給某幾個參數就只更新那幾份（--zip6 與 --zip5 需一起給）。
"""
import argparse, collections, json, pathlib, re, unicodedata

ap = argparse.ArgumentParser()
for a in ("zip6", "zip5", "mailbox", "towns", "out", "zip6-date", "mailbox-date"):
    ap.add_argument("--" + a)
A = ap.parse_args()
out = pathlib.Path(A.out or "data")
(out / "zip").mkdir(parents=True, exist_ok=True)

SLUG = dict(zip("臺北市 基隆市 新北市 連江縣 宜蘭縣 新竹市 新竹縣 桃園市 苗栗縣 臺中市 彰化縣 南投縣 嘉義市 嘉義縣 雲林縣 臺南市 高雄市 澎湖縣 金門縣 屏東縣 臺東縣 花蓮縣".split(),
  "taipei keelung new-taipei lienchiang yilan hsinchu-city hsinchu taoyuan miaoli taichung changhua nantou chiayi-city chiayi yunlin tainan kaohsiung penghu kinmen pingtung taitung hualien".split()))
CN = {c: i for i, c in enumerate("零一二三四五六七八九")}

def cn(s):
    if "十" in s:
        a, b = s.split("十")
        return (CN[a] if a else 1) * 10 + (CN[b] if b else 0)
    return CN[s]

def road_key(s):
    s = unicodedata.normalize("NFKC", s).replace(" ", "").replace("臺", "台")
    return re.sub(r"([一二三四五六七八九十]+)段", lambda m: f"{cn(m[1])}段", s)

NOTE = re.compile("按址|混投|協投|專投|投遞[段區股南]|轉址")  # 郵局內部備註，不是機關大樓

def scope(s):
    return unicodedata.normalize("NFKC", s).replace(" ", "").replace(";", ",").replace("|", "/").replace("^", "")

def rows(path, data):
    path.write_text("[\n" + ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in data) + "\n]\n", encoding="utf-8")

meta_f = out / "index.json"
meta = json.loads(meta_f.read_text(encoding="utf-8")) if meta_f.exists() else {}

if A.zip6:
    db = collections.defaultdict(lambda: collections.defaultdict(lambda: collections.defaultdict(lambda: [[], []])))
    zip3 = {}
    for city, z, area, road, sec, sc, bulk in json.load(open(A.zip6, encoding="utf-8")):
        if city not in SLUG:
            continue
        zip3.setdefault((city, area), collections.Counter())[z[:3]] += 1
        name = road_key(road + (sec if sec != "0" else ""))
        t = z + ":" + scope(sc) + (("^" if NOTE.search(bulk) else "|") + scope(bulk) if bulk else "")
        L = db[city][area][name][0]
        if t not in L:
            L.append(t)
    miss = 0
    for o in json.load(open(A.zip5, encoding="utf-8-sig")):
        r = db.get(o["縣市名稱"], {}).get(o["鄉鎮市區"], {}).get(road_key(o["原始路名"]))
        if r is None:
            miss += 1
            continue
        t = o["郵遞區號"] + ":" + scope(o["投遞範圍"])
        if t not in r[1]:
            r[1].append(t)
    cities = []
    for city, slug in SLUG.items():
        rows(out / "zip" / f"{slug}.json", [[a, zip3[city, a].most_common(1)[0][0], {k: [";".join(v[0]), ";".join(v[1])] for k, v in R.items()}] for a, R in db[city].items()])
        cities.append([city, slug, list(db[city])])
    meta["cities"] = cities
    if A.zip6_date: meta["zip6Date"] = A.zip6_date
    print("zip6 areas", len(zip3), "| 3+2 舊路名已不存在而略過", miss)

if A.mailbox:
    src = open(A.mailbox, encoding="utf-8-sig").read()
    res, seen, bad = [], set(), 0
    for m in re.findall(r"\{[^{}]*\}", src):
        try:
            d = json.loads(re.sub(r",\s*\}", "}", m), strict=False)
        except ValueError:
            bad += 1; continue
        try:
            la, ln = float(d["lat"]), float(d["lng"])
        except (TypeError, ValueError, KeyError):
            bad += 1; continue
        if not (21.8 < la < 26.5 and 118 < ln < 122.2):
            bad += 1; continue
        t = d.get("postbox_type") or ""
        kind = ("限" if "限時" in t else "") + ("普" if "普通" in t else "")
        road = unicodedata.normalize("NFKC", d.get("road") or "").strip()
        rec = [round(la, 5), round(ln, 5), kind, d["city"].replace("台", "臺"), d["district"], road, (d.get("block") or "").strip()]
        k = tuple(rec[:6])
        if k in seen: continue
        seen.add(k); res.append(rec)
    if len(res) < 5000:
        raise SystemExit(f"郵筒資料只有 {len(res)} 筆，格式可能改了，停止更新")
    rows(out / "mailboxes.json", res)
    meta["mailboxes"] = len(res)
    if A.mailbox_date: meta["mailboxDate"] = A.mailbox_date
    print("mailboxes", len(res), "bad", bad, collections.Counter(r[2] for r in res))

if A.towns:
    T = json.load(open(A.towns, encoding="utf-8"))
    geo = [{"type": g["type"], "arcs": g["arcs"], "n": [g["properties"]["COUNTYNAME"].replace("台", "臺"), g["properties"]["TOWNNAME"]]} for g in T["objects"]["towns"]["geometries"]]
    (out / "towns.json").write_text('{"transform":' + json.dumps(T["transform"]) + ',\n"towns":[\n' + ",\n".join(json.dumps(g, ensure_ascii=False, separators=(",", ":")) for g in geo)
        + '\n],\n"arcs":[\n' + ",\n".join(json.dumps(a, separators=(",", ":")) for a in T["arcs"]) + "\n]}\n", encoding="utf-8")
    have = {(c[0], a) for c in meta["cities"] for a in c[2]}; got = {tuple(g["n"]) for g in geo}
    print("towns", len(geo), "有郵遞區號沒圖形", have - got, "有圖形沒郵遞區號", got - have)

meta_f.write_text(json.dumps(meta, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
