#!/usr/bin/env python3
"""從 OpenStreetMap 取出郵遞區號用得到的街道線形與地名位置。

  python3 scripts/build_streets.py taiwan-latest.osm.pbf [--places 地名.csv ...] [--villages villages-10t.json]

需要 osmium、shapely、numpy。輸出 data/streets/{前三碼}.json，每列一條街或一個地名：
  [縣市/鄉鎮市區, 路名, [線, ...]]，線 = [緯度, 經度, 緯度差, 經度差, ...]（乘 1e5 的整數）；只有一個點時是地名位置。第四欄為 1 表示推估位置。
"""
import argparse, collections, csv, io, json, pathlib, re, sys, unicodedata
import numpy as np, osmium, shapely
from shapely.geometry import LineString, MultiLineString, Polygon
from shapely.ops import linemerge

ap = argparse.ArgumentParser()
ap.add_argument("osm"); ap.add_argument("--places", nargs="*", default=[]); ap.add_argument("--villages"); ap.add_argument("--small", action="store_true")
A = ap.parse_args()
D = pathlib.Path(__file__).resolve().parent.parent / "data"
CN = "零一二三四五六七八九"

def cn(s):
    if "十" in s:
        a, b = s.split("十", 1)
        return (CN.index(a) if a else 1) * 10 + (CN.index(b) if b else 0)
    return CN.index(s) if len(s) == 1 else int("".join(str(CN.index(c)) for c in s))

VAR = str.maketrans("臺双峯崙庄館豊塩坂磘硘脚裏恒蔴拕双厰", "台雙峰崘莊舘豐鹽阪窯窯腳裡恆麻拖雙廠")
def fold(s):
    s = re.sub(r"\s", "", unicodedata.normalize("NFKC", s)).translate(VAR)
    try:
        s = re.sub(r"([一二三四五六七八九十]+)段", lambda m: f"{cn(m[1])}段", s)
        s = re.sub(r"([零一二三四五六七八九十]+)(巷|弄)", lambda m: f"{cn(m[1])}{m[2]}", s) if re.search(r"[路街道段]", s) else s
    except ValueError:
        pass
    return s

# 1. 想找的名字：{行政區: {比對用名字: 資料裡的路名}}
index = json.load(open(D / "index.json", encoding="utf-8"))
want, zip3 = {}, {}
for city, slug, _ in index["cities"]:
    for area, z, roads in json.load(open(D / "zip" / f"{slug}.json", encoding="utf-8")):
        k = f"{city}/{area}"; zip3[k] = z; w = want[k] = {}
        for r, (new, _) in roads.items():
            w[fold(r)] = r
            bare = re.sub(r"\d+段$", "", r)
            if bare != r: w.setdefault(fold(bare), bare)      # 地圖上沒標段號時備用
            v = re.match(r"^(\D{2,3}[村里])(\D{2,}(?:路|街|大道|巷)(?:\d+段)?)$", r)
            if v: w.setdefault(fold(v[2]), r)                  # 「豐裡村忠孝街」→ 忠孝街
            for m in re.finditer(r"\d+:(\d+巷(?:\d+弄)?)", new):   # 規則點名的巷弄
                w[fold(r + m[1])] = r + m[1]
allnames = set().union(*want.values())

# 2. 行政區多邊形
T = json.load(open(D / "towns.json", encoding="utf-8"))
s, t = np.array(T["transform"]["scale"]), np.array(T["transform"]["translate"])
arcs = [np.cumsum(np.array(a), 0) * s + t for a in T["arcs"]]
ring = lambda r: np.concatenate([arcs[i] if i >= 0 else arcs[~i][::-1] for i in r])
keys, polys = [], []
for g in T["towns"]:
    k = "/".join(g["n"])
    if k not in want: continue
    for p in ([g["arcs"]] if g["type"] == "Polygon" else g["arcs"]):
        R = [ring(r) for r in p]
        keys.append(k); polys.append(shapely.make_valid(Polygon(R[0], R[1:])))
tree = shapely.STRtree(polys)

# 3. 讀 OSM。路 > 聚落 > 其他同名設施（公車站、廟、學校名稱完全等於地名者）
ways, places, stops = [], [], []
def names(tags):
    for k in ("name", "name:zh", "name:zh-Hant", "alt_name", "old_name"):
        for n in (tags.get(k) or "").split(";"):
            if n and (f := fold(n)) in allnames: yield f

def cands(tags):
    out = set(names(tags))
    p = tags.get("place")
    if p or tags.get("highway") == "bus_stop":
        n = re.sub(r"[(（].*", "", tags.get("name") or "")
        for v in (n, re.sub(r"(社區|部落|聚落|站|口)$", "", n)):
            if fold(v) in allnames: out.add(fold(v))
    return out

for o in osmium.FileProcessor(A.osm).with_locations().with_filter(osmium.filter.KeyFilter("highway", "place", "public_transport", "natural")):
    if o.is_way() and "highway" in o.tags and o.tags["highway"] not in ("proposed", "construction", "platform"):
        ns = set(names(o.tags))
        if ns:
            c = [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
            if len(c) > 1: ways.append((ns, c))
    elif o.is_node():
        ns = cands(o.tags)
        if ns: (places if "place" in o.tags else stops).append((ns, (o.lon, o.lat)))
print("路", len(ways), "聚落", len(places), "同名站點", len(stops), flush=True)
if not A.small and len(ways) < 20000: sys.exit("街道資料太少，來源可能有問題，停止更新")

# 4. 依行政區切開
lines = collections.defaultdict(list); pts = collections.defaultdict(list)
for i in range(0, len(ways), 5000):
    W = ways[i:i + 5000]; G = [LineString(c) for _, c in W]
    a, b = tree.query(G, predicate="intersects")
    for wi, pi in zip(a, b):
        k = keys[pi]; hit = [want[k][n] for n in W[wi][0] if n in want[k]]
        if not hit: continue
        g = G[wi] if shapely.covers(polys[pi], G[wi]) else shapely.intersection(G[wi], polys[pi])
        for q in shapely.get_parts(g):
            if q.geom_type == "LineString" and q.length > 0:
                for r in hit: lines[k, r].append(q)
for src, last in ((places, False), (stops, True)):
    if not src: continue
    a, b = tree.query(shapely.points([p for _, p in src]), predicate="intersects")
    new = collections.defaultdict(list)
    for i, pi in zip(a, b):
        for n in src[i][0]:
            if (r := want[keys[pi]].get(n)) and (keys[pi], r) not in lines and (keys[pi], r) not in pts: new[keys[pi], r].append(src[i][1])
    for k, v in new.items(): pts[k] = [np.median(np.array(v), 0)]

# 4b. 還沒著落的名稱，依序找其他來源
approx = set()
def todo(k): return {f: r for f, r in want[k].items() if (k, r) not in lines and (k, r) not in pts and not re.search(r"\d+[巷弄]$", r)}
def center(P):
    c = np.median(np.array(P), 0)
    return c if np.hypot(*((np.array(P) - c).T)).max() < .025 else None
def put(found, tag, guess):
    n = 0
    for key, P in found.items():
        if key in lines or key in pts: continue
        c = center(P)
        if c is None: continue
        pts[key] = [c]; n += 1
        if guess: approx.add(key)
    print(tag, "補上", n, flush=True)
area_poly = collections.defaultdict(list)
for k, p in zip(keys, polys): area_poly[k].append(p)
area_poly = {k: shapely.unary_union(v) for k, v in area_poly.items()}
near = lambda k, x, y: k in area_poly and area_poly[k].distance(shapely.Point(x, y)) < .01

rows_ = []
for f in A.places:
    b = open(f, "rb").read()
    try: txt = b.decode("utf-8-sig")
    except UnicodeDecodeError: txt = b.decode("cp950", "replace")
    R = [{(a or "").strip().lower().replace("_", ""): (v or "").strip() if isinstance(v, str) else "" for a, v in r.items()} for r in csv.DictReader(io.StringIO(txt))]
    print("地名檔", f, len(R), list(R[0]) if R else ""); rows_ += R
tw = None
found = collections.defaultdict(list); byname = collections.defaultdict(list); novil = []
areakey = {fold(k): k for k in want}
for r in rows_:
    x, y = r.get("x") or r.get("longitude"), r.get("y") or r.get("latitude")
    try: x, y = float(x), float(y)
    except (TypeError, ValueError): novil.append(r); continue
    if x > 1000:
        if tw is None:
            from pyproj import Transformer
            tw = Transformer.from_crs(3826, 4326, always_xy=True)
        x, y = tw.transform(x, y)
    k = areakey.get(fold(r.get("county", "") + "/" + r.get("town", "")))
    if not k:
        h = tree.query(shapely.Point(x, y), predicate="intersects")
        if not len(h): continue
        k = keys[h[0]]
    if not near(k, x, y): continue
    T_ = {f: q for f, q in want[k].items()}
    for i, col in enumerate(("placename", "anothername")):
        for n in re.split(r"[、,，;；/()（） ]+", r.get(col, "")):
            q = T_.get(fold(n))
            if q: found[k, q].append((x, y))
            if len(n) > 1: byname[k].append((fold(n), (x, y)))
if rows_:
    n0 = len(pts); put(found, "內政部地名", False)
    if len(rows_) > 10000 and len(pts) - n0 < 200: sys.exit("內政部地名幾乎沒對上，欄位可能又改了，停止更新")

if A.villages:
    V = json.load(open(A.villages, encoding="utf-8")); g0 = V["objects"]["villages"]["geometries"]
    s, t = np.array(V["transform"]["scale"]), np.array(V["transform"]["translate"])
    arcs = [np.cumsum(np.array(a), 0) * s + t for a in V["arcs"]]
    vc = collections.defaultdict(dict)
    for g in g0:
        p = g["properties"]; n = p.get("VILLNAME") or ""
        k = areakey.get(fold(p["COUNTYNAME"] + "/" + p["TOWNNAME"]))
        if not k or not n or "arcs" not in g: continue
        P = [shapely.make_valid(Polygon(ring(q[0]))) for q in ([g["arcs"]] if g["type"] == "Polygon" else g["arcs"])]
        c = max(P, key=lambda q: q.area).representative_point(); vc[k][fold(n)] = (c.x, c.y)
    found = collections.defaultdict(list)
    for k in want:
        for f, r in todo(k).items():
            m = re.match(r"^(\D{2,3}[村里])", f)
            for c in (f + "村", f + "里", f, m and m[1]):
                if c in vc[k]: found[k, r].append(vc[k][c]); break
    put(found, "村里", True)
    # 只有村里、沒有座標的街道類地名
    found = collections.defaultdict(list)
    for r in novil:
        k = areakey.get(fold(r.get("county", "") + "/" + r.get("town", "")))
        q = k and todo(k).get(fold(r.get("placename", "")))
        c = k and vc[k].get(fold(r.get("village", "")))
        if q and c: found[k, q].append(c)
    put(found, "街道類地名的村里", True)

# 相近的地名：差一個「仔」，或一方是另一方的開頭（內草湖 ↔ 內草湖坑）
found = collections.defaultdict(list)
bare = lambda f: re.sub(r"[仔子]", "", f)
for k in byname:
    for f, r in todo(k).items():
        if re.search(r"(路|街|大道|段|巷)$", f): continue
        P = [p for n, p in byname[k] if bare(n) == bare(f)] or [p for n, p in byname[k] if n.startswith(f) or (len(n) > 2 and f.startswith(n))]
        if P: found[k, r] = P
put(found, "相近地名", True)

# 同名設施：廟、學校、橋、社區……名稱以地名開頭
left = {k: todo(k) for k in want}
short = collections.defaultdict(set)
for k, v in left.items():
    for f in v:
        if len(f) >= 2 and not re.search(r"(路|街|大道|段)$", f): short[f[:2]].add(f)
F = []
for o in osmium.FileProcessor(A.osm).with_locations().with_filter(osmium.filter.KeyFilter("name")):
    if o.is_relation(): continue
    n = fold(o.tags.get("name") or "")
    if o.is_way() and re.search(r"(路|街|道|溪|線|排)(\d*段|\d+巷)?$", n): continue
    hit = [f for f in short.get(n[:2], ()) if n.startswith(f)]
    if not hit: continue
    if o.is_node(): F.append((hit, (o.lon, o.lat)))
    else:
        c = [(q.lon, q.lat) for q in o.nodes if q.location.valid()]
        if c: F.append((hit, tuple(np.mean(c, 0))))
found = collections.defaultdict(list)
if F:
    a, b = tree.query(shapely.points([p for _, p in F]), predicate="intersects")
    for i, pi in zip(a, b):
        for f in F[i][0]:
            if f in left[keys[pi]]: found[keys[pi], left[keys[pi]][f]].append(F[i][1])
put(found, "同名設施", True)

found = collections.defaultdict(list)
for m in json.load(open(D / "mailboxes.json", encoding="utf-8")):
    k = f"{m[3]}/{m[4]}"
    if k in want and not m[8]:
        t_ = fold(m[5])
        for f, r in todo(k).items():
            if t_.startswith(f) and len(f) > 1: found[k, r].append((m[1], m[0]))
put(found, "郵筒地址", True)

# 5. 寫檔
def enc(c):
    q = np.rint(np.array(c)[:, ::-1] * 1e5).astype(int)
    q = q[np.r_[True, np.any(np.diff(q, axis=0) != 0, 1)]]
    return np.vstack([q[:1], np.diff(q, axis=0)]).ravel().tolist()
out = collections.defaultdict(list)
for (k, r), L in sorted(lines.items()):
    m = linemerge(MultiLineString(L)) if len(L) > 1 else L[0]
    out[zip3[k]].append([k, r, [enc(q.simplify(3e-5).coords) for q in shapely.get_parts(m)]])
for (k, r), P in sorted(pts.items()):
    out[zip3[k]].append([k, r, [enc([p]) for p in P]] + ([1] if (k, r) in approx else []))
(D / "streets").mkdir(exist_ok=True)
for z in set(zip3.values()):
    (D / "streets" / f"{z}.json").write_text("[\n" + ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in out[z]) + "\n]\n", encoding="utf-8")
total = sum(len({x for x in w.values()}) for w in want.values())
road = lambda r: bool(re.search("路|街|大道", r))
print("名稱", total, "有線", len(lines), "有點", len(pts))
json.dump({"lines": len(lines), "points": len(pts), "approx": len(approx), "names": total}, open(D / "streets-info.json", "w"))
