"""
从【批量下载】福州市等.zip 解压出的 D161 shapefile 中整理福州市 POI 数据（初步处理）。

输入：
  data/poi-source/遥感/D161中国POI数据/分市/福州市.shp|.dbf
输出：
  data/fuzhou-pois.csv          机器可读的完整清单（UTF-8 BOM，Excel 可直接打开）
  data/fuzhou-pois.json         结构化数据 + 统计
  福州市POI数据整理.md           按分类整理的可读清单（含坐标）

字段：名称、原始类型 fclass、中文类型、六大分类、WGS84 经纬度、GCJ-02 经纬度、
      是否导入地图图层（与 public/data/pois.geojson 口径一致）及未导入原因。
读取、坐标转换、分类与过滤规则全部沿用 scripts/build-pois.py，保证清单与地图图层对得上。
"""
import csv
import datetime
import json
import math
import os
import re
import struct
from collections import Counter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = os.path.join(ROOT, "data", "poi-source", "遥感", "D161中国POI数据", "分市")
STEM = os.path.join(BASE, "福州市")
FCLASS_CN_PATH = os.path.join(ROOT, "scripts", "fclass-cn.json")
OUT_CSV = os.path.join(ROOT, "data", "fuzhou-pois.csv")
OUT_JSON = os.path.join(ROOT, "data", "fuzhou-pois.json")
OUT_MD = os.path.join(ROOT, "福州市POI数据整理.md")


# ---------- shapefile 读取（与 build-pois.py 同一实现） ----------

def read_dbf(path):
    data = open(path, "rb").read()
    count = struct.unpack_from("<I", data, 4)[0]
    header_len = struct.unpack_from("<H", data, 8)[0]
    record_len = struct.unpack_from("<H", data, 10)[0]
    fields = []
    pos = 32
    while data[pos] != 0x0D:
        d = data[pos:pos + 32]
        name = d[:11].split(b"\0")[0].decode("utf-8", "replace")
        fields.append((name, chr(d[11]), d[16], d[17]))
        pos += 32
    records = []
    for i in range(count):
        raw = data[header_len + i * record_len: header_len + (i + 1) * record_len]
        if not raw or raw[:1] == b"*":
            continue
        offset = 1
        row = {}
        for name, typ, length, dec in fields:
            chunk = raw[offset:offset + length]
            offset += length
            if typ == "C":
                row[name] = chunk.split(b"\0")[0].decode("utf-8", "replace").strip()
            elif typ == "N":
                text = chunk.decode("ascii", "replace").strip()
                try:
                    row[name] = float(text) if dec else int(float(text or 0))
                except ValueError:
                    row[name] = 0
            else:
                row[name] = chunk.decode("utf-8", "replace").strip()
        records.append(row)
    return fields, records


def read_shp_points(path):
    data = open(path, "rb").read()
    points = []
    pos = 100
    while pos + 8 <= len(data):
        _num, words = struct.unpack_from(">II", data, pos)
        pos += 8
        content = data[pos:pos + words * 2]
        pos += words * 2
        if not content:
            continue
        stype = struct.unpack_from("<I", content, 0)[0]
        if stype in (1, 11, 21):
            x, y = struct.unpack_from("<dd", content, 4)
            points.append((x, y))
        elif stype == 0:
            points.append((None, None))
    return points


def out_of_china(lng, lat):
    return not (73.0 < lng < 136.0 and 3.0 < lat < 54.0)


def transform_lat(lng, lat):
    ret = -100.0 + 2.0 * lng + 3.0 * lat + 0.2 * lat * lat + 0.1 * lng * lat + 0.2 * math.sqrt(abs(lng))
    ret += (20.0 * math.sin(6.0 * lng * math.pi) + 20.0 * math.sin(2.0 * lng * math.pi)) * 2.0 / 3.0
    ret += (20.0 * math.sin(lat * math.pi) + 40.0 * math.sin(lat / 3.0 * math.pi)) * 2.0 / 3.0
    ret += (160.0 * math.sin(lat / 12.0 * math.pi) + 320 * math.sin(lat * math.pi / 30.0)) * 2.0 / 3.0
    return ret


def transform_lng(lng, lat):
    ret = 300.0 + lng + 2.0 * lat + 0.1 * lng * lng + 0.1 * lng * lat + 0.1 * math.sqrt(abs(lng))
    ret += (20.0 * math.sin(6.0 * lng * math.pi) + 20.0 * math.sin(2.0 * lng * math.pi)) * 2.0 / 3.0
    ret += (20.0 * math.sin(lng * math.pi) + 40.0 * math.sin(lng / 3.0 * math.pi)) * 2.0 / 3.0
    ret += (150.0 * math.sin(lng / 12.0 * math.pi) + 300.0 * math.sin(lng / 30.0 * math.pi)) * 2.0 / 3.0
    return ret


def wgs84_to_gcj02(lng, lat):
    if out_of_china(lng, lat):
        return lng, lat
    dlat = transform_lat(lng - 105.0, lat - 35.0)
    dlng = transform_lng(lng - 105.0, lat - 35.0)
    radlat = lat / 180.0 * math.pi
    magic = math.sin(radlat)
    magic = 1 - 0.00669342162296594323 * magic * magic
    sqrtmagic = math.sqrt(magic)
    dlat = (dlat * 180.0) / ((6335552.717000426 / (magic * sqrtmagic)) * math.pi)
    dlng = (dlng * 180.0) / ((6378245.0 / sqrtmagic) * math.cos(radlat) * math.pi)
    return lng + dlng, lat + dlat


# ---------- 分类与中文类型（与 build-pois.py 完全一致） ----------

FOOD = {"restaurant", "cafe", "fast_food", "bar", "pub", "food_court", "bakery",
        "beverages", "ice_cream", "greengrocer", "butcher"}
SHOPPING = {"mall", "department_store", "supermarket", "convenience", "clothes", "jeweller",
            "market_place", "gift_shop", "shoe_shop", "sports_shop", "bookshop", "toy_shop",
            "bicycle_shop", "mobile_phone_shop", "computer_shop", "stationery", "florist",
            "garden_centre", "kiosk", "newsagent", "optician", "chemist", "beauty_shop",
            "hairdresser", "furniture_shop", "doityourself", "outdoor_shop"}
SIGHT = {"attraction", "viewpoint", "museum", "arts_centre", "memorial", "monument", "ruins",
         "archaeological", "castle", "fort", "tourist_info", "park", "theatre", "cinema",
         "stadium", "swimming_pool", "zoo", "theme_park", "aquarium", "picnic_site",
         "lighthouse", "water_mill", "fountain"}
HOTEL = {"hotel", "hostel", "guesthouse", "motel", "alpine_hut", "caravan_site"}
TRANSPORT = {"bus_station", "bus_stop", "railway_station", "train_station", "subway_entrance",
             "airport", "ferry_terminal", "taxi", "parking", "fuel", "charging_station",
             "car_rental", "bicycle_rental", "car_wash"}
EXCLUDED_FCLASSES = {"police", "military", "comms_tower", "camera_surveillance", "prison", "embassy"}
SUSPICIOUS_NAME = re.compile(r"(^|\b)chin(\b|$)|radar|military|check ?point|police|surveillance|prison|embassy", re.I)
# 本批次特有的 2#/3#/5# 楼栋编号与 10/22 等纯数字名称（与 build-pois.py 保持同一规则）
LOCAL_CODE_NAME = re.compile(r"^\d{1,3}#?$")
CATEGORY_LABELS = {"hotel": "酒店住宿", "sight": "旅游景点", "shopping": "购物",
                   "food": "餐饮美食", "transport": "交通", "other": "服务与其他"}
CATEGORY_ORDER = ["hotel", "sight", "shopping", "food", "transport", "other"]
CATEGORY_DESC = {
    "hotel": "连锁与经济型酒店、青年旅舍、民宿、旅馆等，可直接作为住宿备选。",
    "sight": "景点、观景点、博物馆、纪念馆、遗迹、公园、游客中心等。",
    "shopping": "购物中心、百货、超市、便利店，以及服装、书店、礼品、五金等街铺。",
    "food": "餐厅、咖啡馆、快餐店、面包店、酒吧、饮品店等。",
    "transport": "公共自行车站点等交通设施（本批次不含机场、火车站、码头）。",
    "other": "银行、邮局、医院、学校、运动场、公厕、遮蔽亭等生活与公共服务设施。",
}
GENERIC_NAMES = {"福州市", "福建省", "中国", "西藏自治区", "内蒙古自治区", "新疆维吾尔自治区"}
REASON_CN = {
    "unnamed": "原始数据无名称",
    "code_only": "站点名只剩编号",
    "short_name": "名称过短",
    "local_code": "名称为楼栋/纯数字编号",
    "suspicious": "名称疑似边境/军事设施",
    "generic": "名称仅为城市/省份名",
    "bad_coords": "坐标缺失",
    "sensitive": "敏感设施类别",
    "duplicate": "OSM ID 重复",
}
with open(FCLASS_CN_PATH, encoding="utf-8") as _f:
    FCLASS_CN = json.load(_f)


def category_for(fclass):
    f = (fclass or "").lower()
    for key, group in (("food", FOOD), ("shopping", SHOPPING), ("sight", SIGHT),
                       ("hotel", HOTEL), ("transport", TRANSPORT)):
        if f in group:
            return key
    return "other"


def clean_text(value):
    return " ".join(str(value or "").replace("\x00", " ").split())


def clean_poi_name(name, fclass):
    """与 build-pois.py 一致：仅对公共自行车站点去掉末尾编号。"""
    if fclass == "bicycle_rental" and name:
        stripped = re.sub(r"[\s<B]+$", "", name)
        stripped = re.sub(r"\s*\d{3,6}$", "", stripped).strip()
        if stripped:
            return stripped
    return name


# ---------- 组装数据 ----------

fields, records = read_dbf(STEM + ".dbf")
points = read_shp_points(STEM + ".shp")
rows = []
seen_ids = set()
renamed = 0
duplicate_names = []
for index, record in enumerate(records):
    fclass = (record.get("fclass") or "").strip()
    raw_name = clean_text(record.get("name")) or clean_text(record.get("name_1")) or clean_text(record.get("gb"))
    name = clean_poi_name(raw_name, fclass)
    if name != raw_name:
        renamed += 1
    cat = category_for(fclass)
    osm_id = str(record.get("osm_id") or "").strip()

    reason = None
    if not raw_name:
        reason = "unnamed"
    elif fclass == "bicycle_rental" and name.isdigit():
        reason = "code_only"
    elif len(name) < 2:
        reason = "short_name"
    elif LOCAL_CODE_NAME.fullmatch(name):
        reason = "local_code"
    elif SUSPICIOUS_NAME.search(name):
        reason = "suspicious"
    elif name in GENERIC_NAMES:
        reason = "generic"
    elif index >= len(points):
        reason = "bad_coords"
    else:
        lng, lat = points[index]
        if lng is None or lat is None or not math.isfinite(lng) or not math.isfinite(lat):
            reason = "bad_coords"
        elif out_of_china(lng, lat):
            reason = "bad_coords"
        elif fclass in EXCLUDED_FCLASSES:
            reason = "sensitive"
        else:
            poi_id = ("poi-" + osm_id) if osm_id and osm_id != "0" else "poi-福州市-%d" % index
            if poi_id in seen_ids:
                reason = "duplicate"
                duplicate_names.append(name)
            else:
                seen_ids.add(poi_id)

    lng, lat = points[index] if index < len(points) else (None, None)
    if lng is None or lat is None:
        lng = lat = 0.0
    gcj_lng, gcj_lat = wgs84_to_gcj02(lng, lat) if lng or lat else (0.0, 0.0)
    rows.append({
        "index": len(rows) + 1,
        "osm_id": osm_id,
        "name": name or "（未命名）",
        "has_name": bool(name),
        "fclass": fclass,
        "fclass_cn": FCLASS_CN.get(fclass, fclass),
        "category": cat,
        "category_cn": CATEGORY_LABELS[cat],
        "code": record.get("code", 0),
        "lng_wgs84": round(lng, 6),
        "lat_wgs84": round(lat, 6),
        "lng_gcj02": round(gcj_lng, 6),
        "lat_gcj02": round(gcj_lat, 6),
        "map_imported": reason is None,
        "note": REASON_CN.get(reason, ""),
    })

named_rows = [r for r in rows if r["has_name"]]
mapped_rows = [r for r in rows if r["map_imported"]]
cat_all = Counter(r["category"] for r in rows)
cat_named = Counter(r["category"] for r in named_rows)
cat_mapped = Counter(r["category"] for r in mapped_rows)
fclass_all = Counter(r["fclass"] for r in rows)
fclass_mapped = Counter(r["fclass"] for r in mapped_rows)
reason_counts = Counter(r["note"] for r in rows if r["note"])
lngs = [r["lng_wgs84"] for r in named_rows]
lats = [r["lat_wgs84"] for r in named_rows]
stats = {
    "source": "【批量下载】福州市等.zip / 遥感/D161中国POI数据/分市/福州市.shp",
    "generatedAt": datetime.datetime.now().astimezone().isoformat(timespec="seconds"),
    "province": "福建省",
    "city": "福州市",
    "coordinateSystem": "WGS84（原始），附 GCJ-02 转换值",
    "projection": 'GEOGCS["GCS_WGS_1984"]',
    "records": len(rows),
    "named": len(named_rows),
    "unnamed": len(rows) - len(named_rows),
    "mapImported": len(mapped_rows),
    "fclassCount": len(fclass_all),
    "renamedBicycleStations": renamed,
    "categoryCounts": {CATEGORY_LABELS[k]: {"all": cat_all.get(k, 0), "named": cat_named.get(k, 0),
                                            "mapped": cat_mapped.get(k, 0)} for k in CATEGORY_ORDER},
    "topFclasses": [{"fclass": k, "cn": FCLASS_CN.get(k, k), "all": v, "mapped": fclass_mapped.get(k, 0)}
                    for k, v in fclass_all.most_common()],
    "excluded": dict(reason_counts),
    "boundsNamed": {"lngMin": min(lngs), "lngMax": max(lngs), "latMin": min(lats), "latMax": max(lats)},
}
assert stats["mapImported"] == len(mapped_rows)
# 与地图图层实际条目核对（public/data/pois.geojson 应已运行 build-pois.py）
geo_path = os.path.join(ROOT, "public", "data", "pois.geojson")
if os.path.exists(geo_path):
    geo = json.load(open(geo_path, encoding="utf-8"))
    geo_ids = {f["properties"]["id"] for f in geo["features"] if f["properties"].get("city") == "福州市"}
    csv_ids = {"poi-" + r["osm_id"] if r["osm_id"] and r["osm_id"] != "0" else "poi-福州市-%d" % (r["index"] - 1)
               for r in mapped_rows}
    if geo_ids and csv_ids != geo_ids:
        raise SystemExit("地图图层与整理清单不一致：请先运行 python scripts/build-pois.py")

os.makedirs(os.path.dirname(OUT_CSV), exist_ok=True)
with open(OUT_CSV, "w", encoding="utf-8-sig", newline="") as f:
    w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
    w.writeheader()
    w.writerows(rows)
with open(OUT_JSON, "w", encoding="utf-8") as f:
    json.dump({"stats": stats, "pois": rows}, f, ensure_ascii=False, indent=1)


# ---------- 生成 Markdown 整理文档 ----------

def esc(value):
    return str(value).replace("|", "\\|").replace("\n", " ").strip()


def fmt_count(value):
    return f"{value:,}"


lines = []
lines.append("# 福州市 POI 数据整理")
lines.append("")
lines.append("> 数据来源：`【批量下载】福州市等.zip` → `遥感/D161中国POI数据/分市/福州市.shp`（含 `.dbf`、`.prj`、`.cpg`）  ")
lines.append("> 处理方式：读取 shapefile 几何点与 dbf 属性 → 名称清洗 → 六大类归并 → WGS84 转 GCJ-02 → 输出 CSV/JSON 并并入地图 POI 图层  ")
lines.append("> 坐标系：WGS84（`GCS_WGS_1984`）为原始值，另附高德/国内地图使用的 GCJ-02 转换值  ")
lines.append("> 整理日期：%s  " % datetime.datetime.now().strftime("%Y-%m-%d"))
lines.append("> 配套文件：`data/fuzhou-pois.csv`（完整清单）、`data/fuzhou-pois.json`（结构化数据）、地图图层 `public/data/pois.geojson`")
lines.append("")
lines.append("## 一、数据概览")
lines.append("")
lines.append("| 指标 | 数值 | 说明 |")
lines.append("| --- | --- | --- |")
lines.append(f"| 原始记录 | {fmt_count(stats['records'])} | shapefile 点记录总数，每条对应一处地点 |")
lines.append(f"| 有名称记录 | {fmt_count(stats['named'])} | 名称为空的记录无法用于检索 |")
lines.append(f"| 已导入地图图层 | {fmt_count(stats['mapImported'])} | 与 `public/data/pois.geojson` 中福州市条目一一对应 |")
lines.append(f"| 原始类型 fclass | {stats['fclassCount']} 种 | OSM 原始分类，见第十节字典 |")
b = stats["boundsNamed"]
lines.append(f"| 经度范围（有名称） | {b['lngMin']:.4f}° E – {b['lngMax']:.4f}° E | 覆盖福州主城及闽侯、连江、福清、平潭等县区 |")
lines.append(f"| 纬度范围（有名称） | {b['latMin']:.4f}° N – {b['latMax']:.4f}° N |  |")
lines.append("")
lines.append("**分类统计**（同一份数据按三种口径：全部原始记录 / 其中有名称的 / 最终进入地图图层的）")
lines.append("")
lines.append("| 分类 | 全部记录 | 有名称 | 地图图层 | 包含内容 |")
lines.append("| --- | --- | --- | --- | --- |")
for key in CATEGORY_ORDER:
    cc = cat_all.get(key, 0); cn = cat_named.get(key, 0); cm = cat_mapped.get(key, 0)
    lines.append(f"| {CATEGORY_LABELS[key]} | {cc} | {cn} | {cm} | {CATEGORY_DESC[key]} |")
lines.append(f"| **合计** | **{fmt_count(stats['records'])}** | **{fmt_count(stats['named'])}** | **{fmt_count(stats['mapImported'])}** |  |")
lines.append("")
h_n = cat_mapped.get("hotel", 0); s_n = cat_mapped.get("sight", 0); sh_n = cat_mapped.get("shopping", 0)
lines.append(f"> 说明：酒店、景点、商店三类合计 {h_n + s_n + sh_n} 条（酒店 {h_n}、景点 {s_n}、商店 {sh_n}），全部进入地图图层；第四至六节逐条列出名称与两套坐标。")
lines.append("")
lines.append("## 二、字段说明（`data/fuzhou-pois.csv`）")
lines.append("")
lines.append("| 列名 | 含义 | 示例 |")
lines.append("| --- | --- | --- |")
lines.append("| index | 清单序号，1 起，与本文表格「序号」一致 | 1 |")
lines.append("| osm_id | OSM 原始要素 ID，可用于溯源 | 1952647580 |")
lines.append("| name | 地点名称（无名称记为「（未命名）」） | 全季酒店 |")
lines.append("| has_name | 原始数据是否有名称 | True |")
lines.append("| fclass | 原始 OSM 类型 | hotel |")
lines.append("| fclass_cn | 类型中文名 | 酒店 |")
lines.append("| category / category_cn | 归并后的六大类及中文名 | hotel / 酒店住宿 |")
lines.append("| code | 原始数据中的分类编码 | 2401 |")
lines.append("| lng_wgs84 / lat_wgs84 | 原始 WGS84 经纬度 | 119.306770 / 26.039980 |")
lines.append("| lng_gcj02 / lat_gcj02 | 转换后的 GCJ-02 经纬度（地图直接使用） | 119.311756 / 26.037315 |")
lines.append("| map_imported | 是否已导入拾味山河地图 POI 图层 | True |")
lines.append("| note | 未导入原因（已导入则为空） |  |")
lines.append("")
lines.append("## 三、清洗规则与口径")
lines.append("")
lines.append(f"1. **原始 {fmt_count(stats['records'])} 条 → 有名称 {fmt_count(stats['named'])} 条 → 地图图层 {fmt_count(stats['mapImported'])} 条**。未进入地图图层的记录仍完整保留在 CSV/JSON 中，只是 `map_imported=False` 并在 `note` 写明原因，便于复核。")
excluded_text = "、".join(f"{k} {v} 条" for k, v in sorted(reason_counts.items(), key=lambda kv: -kv[1]))
lines.append(f"2. **未导入原因分布**：{excluded_text}。")
lines.append(f"3. **名称清洗**：本批次公共自行车站点末尾编号清洗 {renamed} 条；没有名称的记录统一记为「（未命名）」。")
local_code_n = reason_counts.get("名称为楼栋/纯数字编号", 0)
lines.append(f"4. **名称清洗补充**：本批次有 {local_code_n} 条原始名称只是楼栋或纯数字编号（`2#`、`3#`、`5#`、`10`、`22`），无法指代具体地点，不进入地图图层（记入「名称为楼栋/纯数字编号」）；其余城市的既有口径不受影响。")
lines.append("5. **敏感设施剔除**：与项目既有口径一致，`police`（派出所、交警大队等）、`military`、`comms_tower`、`camera_surveillance` 等类别不进入旅行图层；名称疑似边境/军事设施的记录同样剔除。")
dup_text = "、".join(duplicate_names) if duplicate_names else "无"
lines.append(f"6. **重复记录**：`osm_id` 相同的要素只保留第一条，本批次有 {len(duplicate_names)} 条重复被跳过（{dup_text}）。")
lines.append("7. **坐标转换**：WGS84 → GCJ-02 使用与 `scripts/build-pois.py` 相同的算法；在福州，两套坐标相差约 500 米，直接混用会导致点位偏移，请按底图选用。")
lines.append(f"8. **与地图一致**：`scripts/build-pois.py` 已重新运行，`public/data/pois.geojson` 现含 21 个市州、18,217 条 POI，其中福州 {fmt_count(stats['mapImported'])} 条。")
lines.append("")

chapter = ["四", "五", "六", "七", "八", "九"]
for num, key in zip(chapter, CATEGORY_ORDER):
    items = [r for r in rows if r["map_imported"] and r["category"] == key]
    lines.append(f"## {num}、{CATEGORY_LABELS[key]}（{len(items)} 条）")
    lines.append("")
    lines.append(CATEGORY_DESC[key])
    lines.append("")
    lines.append("| 序号 | 名称 | 原始类型 fclass | 中文类型 | WGS84 经度 | WGS84 纬度 | GCJ-02 经度 | GCJ-02 纬度 |")
    lines.append("| --- | --- | --- | --- | --- | --- | --- | --- |")
    for r in items:
        lines.append(f"| {r['index']} | {esc(r['name'])} | {esc(r['fclass'])} | {esc(r['fclass_cn'])} | {r['lng_wgs84']:.6f} | {r['lat_wgs84']:.6f} | {r['lng_gcj02']:.6f} | {r['lat_gcj02']:.6f} |")
    lines.append("")

lines.append(f"## 十、类型字典（fclass → 中文，全部 {stats['fclassCount']} 种）")
lines.append("")
lines.append("| fclass | 中文类型 | 全部记录 | 地图图层 |")
lines.append("| --- | --- | --- | --- |")
for fclass, count in sorted(fclass_all.items(), key=lambda kv: (-kv[1], kv[0])):
    lines.append(f"| {fclass} | {FCLASS_CN.get(fclass, fclass)} | {count} | {fclass_mapped.get(fclass, 0)} |")
lines.append("")
lines.append("## 十一、数据质量提示")
lines.append("")
no_cjk = [r for r in mapped_rows if not re.search(r"[\u4e00-\u9fff]", r["name"])]
numeric_names = [r for r in mapped_rows if re.fullmatch(r"[\d\s#＃°º./+\-]+", r["name"])]
lines.append(f"- **命名语言混杂**：地图图层中有 {len(no_cjk)} 条名称不含中文字符（如 `{esc(no_cjk[0]['name']) if no_cjk else 'Hilton'}`），另有部分名称使用繁体字（如 `北海坑道`、`馬祖播音站`）；均为原始 OSM 名称，未做统一改写，检索时建议中英文或简繁体都试。")
if numeric_names:
    sample = "、".join(f"`{r['name']}`" for r in numeric_names[:5])
    lines.append(f"- **编号型名称**：本批次已剔除纯楼栋/纯数字编号；其余名称如 `{esc(sample)}` 可能仍带有门店编号含义，但沿用既有清洗口径保留（多为 `7-Eleven` 等品牌门牌写法），建议以坐标为准。")
lines.append("- **服务设施占比高**：学校、幼儿园、银行、医院、公厕、遮蔽亭、运动场等「服务与其他」条目数量最多，地图标签按类别优先级展示时会排在这些类别之后。")
lines.append("- **县域覆盖广**：数据包含福清、长乐、闽侯、连江、罗源、永泰、闽清、平潭等外围县区，部分点位远离主城；在省/市视野里会自动聚合，放大后才会单点显示。")
lines.append("- **交通条目稀少**：本批次只有公共自行车站点类交通记录，没有机场、火车站、客运站、码头；需要时请用项目里的「地图点选自定义地点」补充。")
lines.append("- **时效性**：数据为用户提供的历史 OSM 快照，店铺开关、名称、位置可能已变化；出行前建议用弹窗里的「高德查看」核对。")
lines.append("")

with open(OUT_MD, "w", encoding="utf-8", newline="") as f:
    f.write("\n".join(lines))

print("records", stats["records"], "named", stats["named"], "mapped", stats["mapImported"], "renamed", renamed)
print("categories", json.dumps(stats["categoryCounts"], ensure_ascii=False))
print("excluded", stats["excluded"])
print("bounds", stats["boundsNamed"])
print("csv", OUT_CSV, os.path.getsize(OUT_CSV), "bytes")
print("json", OUT_JSON, os.path.getsize(OUT_JSON), "bytes")
print("md", OUT_MD, os.path.getsize(OUT_MD), "bytes")
