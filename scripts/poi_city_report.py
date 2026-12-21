"""泉州市、漳州市批次 POI 整理报告的共用生成逻辑。

与 scripts/build-pois.py 使用同一套读取、命名清洗、分类、坐标转换与过滤口径；
对涉政治/军事等敏感名称只统计数量，不写入 CSV/JSON，也不在清单和文档中列名。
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
FCLASS_CN_PATH = os.path.join(ROOT, "scripts", "fclass-cn.json")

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
# 与 scripts/build-pois.py 的 NEW_BATCH_SENSITIVE_NAME / NEW_BATCH_CODE_NAME 保持一致
POLITICAL_NAME = re.compile(
    r"中華民國|民国|民國|總統|总统|蔣公|蒋公|蔣經國|蒋经国|俞大維|胡璉|中正|國軍|国军|毋忘在莒|反空降|"
    r"解放軍|解放军|部隊|部队|軍事|军事|軍區|军区|武警|台灣|臺灣|台湾|地方法院|人民法院|法院|警察|海巡|公所|"
    r"中共|黨校|党校|戰鬥|战斗|砲|炮|陣地|阵地|據點|据点|營區|营区|戰史|战史|戰役|战役|民防|坑道|"
    r"八二三|壽與國同|陣亡將士|巷戰|巷战|國立|国立|精神堡壘|精神堡垒|勇士堡|鐵漢堡|雄獅堡|三角堡|"
    r"勝利門|胜利门|古寧頭|古宁头|中興在望|中兴在望|莒光|地雷|中南海"
)
CODE_NAME = re.compile(r"^\d{1,3}#?$|^\d+(\.\d+)?km$|^[A-Za-z]{1,2}\d{3,5}$")
CATEGORY_LABELS = {"hotel": "酒店住宿", "sight": "旅游景点", "shopping": "购物",
                   "food": "餐饮美食", "transport": "交通", "other": "服务与其他"}
CATEGORY_ORDER = ["hotel", "sight", "shopping", "food", "transport", "other"]
CATEGORY_DESC = {
    "hotel": "连锁与经济型酒店、青年旅舍、民宿、旅馆等，可直接作为住宿备选。",
    "sight": "景点、观景点、博物馆、纪念馆、遗迹、公园、游客中心等。",
    "shopping": "购物中心、百货、超市、便利店，以及服装、书店、礼品等街铺。",
    "food": "餐厅、咖啡馆、快餐店、面包店、饮品店等。",
    "transport": "公共自行车站点等交通设施。",
    "other": "学校、医院、公厕、银行、邮局、市政厅等生活与公共服务设施。",
}
REASON_CN = {
    "unnamed": "原始数据无名称",
    "code_only": "站点名只剩编号",
    "short_name": "名称过短",
    "local_code": "名称为编号/距离标注",
    "suspicious": "名称疑似边境/军事设施",
    "generic": "名称仅为城市/省份名",
    "bad_coords": "坐标缺失",
    "sensitive": "敏感设施类别",
    "duplicate": "OSM ID 重复",
}
with open(FCLASS_CN_PATH, encoding="utf-8") as _f:
    FCLASS_CN = json.load(_f)


def read_dbf(path):
    data = open(path, "rb").read()
    count = struct.unpack_from("<I", data, 4)[0]
    header_len = struct.unpack_from("<H", data, 8)[0]
    record_len = struct.unpack_from("<H", data, 10)[0]
    fields = []
    pos = 32
    while data[pos] != 0x0D:
        d = data[pos:pos + 32]
        fields.append((d[:11].split(b"\0")[0].decode("utf-8", "replace"), chr(d[11]), d[16], d[17]))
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
    return records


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
            points.append(struct.unpack_from("<dd", content, 4))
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
    """只对公共自行车站点去掉末尾编号与 A/B 类后缀，与 build-pois.py 一致。"""
    if fclass == "bicycle_rental" and name:
        stripped = re.sub(r"[\s<B]+$", "", name)
        stripped = re.sub(r"\s*\d{3,6}$", "", stripped).strip()
        if stripped:
            return stripped
    return name


def esc(value):
    return str(value).replace("|", "\\|").replace("\n", " ").strip()


def fmt_count(value):
    return f"{value:,}"


def build_report(city, slug, zip_name, bounds_desc, coverage_desc, quality_notes, map_note_city_count=None):
    stem = os.path.join(BASE, city)
    out_csv = os.path.join(ROOT, "data", f"{slug}-pois.csv")
    out_json = os.path.join(ROOT, "data", f"{slug}-pois.json")
    out_md = os.path.join(ROOT, f"{city}POI数据整理.md")

    records = read_dbf(stem + ".dbf")
    points = read_shp_points(stem + ".shp")
    rows = []
    seen_ids = set()
    renamed = 0
    duplicate_names = []
    political_count = 0

    for index, record in enumerate(records):
        fclass = (record.get("fclass") or "").strip()
        raw_name = clean_text(record.get("name")) or clean_text(record.get("name_1")) or clean_text(record.get("gb"))
        name = clean_poi_name(raw_name, fclass)
        if name != raw_name:
            renamed += 1
        cat = category_for(fclass)
        osm_id = str(record.get("osm_id") or "").strip()

        # 涉政治/军事等敏感名称：只计数，不进入任何输出文件
        if raw_name and POLITICAL_NAME.search(name):
            political_count += 1
            continue

        reason = None
        if not raw_name:
            reason = "unnamed"
        elif fclass == "bicycle_rental" and name.isdigit():
            reason = "code_only"
        elif len(name) < 2:
            reason = "short_name"
        elif CODE_NAME.fullmatch(name):
            reason = "local_code"
        elif SUSPICIOUS_NAME.search(name):
            reason = "suspicious"
        elif name in {city, "福建省", "中国"}:
            reason = "generic"
        elif index >= len(points):
            reason = "bad_coords"
        else:
            lng, lat = points[index]
            if lng is None or lat is None or not math.isfinite(lng) or not math.isfinite(lat) or out_of_china(lng, lat):
                reason = "bad_coords"
            elif fclass in EXCLUDED_FCLASSES:
                reason = "sensitive"
            else:
                poi_id = ("poi-" + osm_id) if osm_id and osm_id != "0" else f"poi-{city}-{index}"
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
        "source": f"{zip_name} / 遥感/D161中国POI数据/分市/{city}.shp",
        "generatedAt": datetime.datetime.now().astimezone().isoformat(timespec="seconds"),
        "province": "福建省",
        "city": city,
        "coordinateSystem": "WGS84（原始），附 GCJ-02 转换值",
        "projection": 'GEOGCS["GCS_WGS_1984"]',
        "rawRecords": len(records),
        "records": len(rows),
        "named": len(named_rows),
        "unnamed": len(rows) - len(named_rows),
        "politicalExcluded": political_count,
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

    # 与地图图层逐条核对
    geo = json.load(open(os.path.join(ROOT, "public", "data", "pois.geojson"), encoding="utf-8"))
    geo_feats = [f for f in geo["features"] if f["properties"].get("city") == city]
    geo_ids = {f["properties"]["id"] for f in geo_feats}
    csv_ids = {"poi-" + r["osm_id"] if r["osm_id"] and r["osm_id"] != "0" else f"poi-{city}-{r['index'] - 1}"
               for r in mapped_rows}
    if geo_ids != csv_ids:
        raise SystemExit(f"地图图层与整理清单不一致（{city}）：{len(geo_ids)} vs {len(csv_ids)}，请先运行 python scripts/build-pois.py")
    if not geo_feats:
        raise SystemExit(f"地图图层缺少 {city}")

    os.makedirs(os.path.dirname(out_csv), exist_ok=True)
    with open(out_csv, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)
    with open(out_json, "w", encoding="utf-8") as f:
        json.dump({"stats": stats, "pois": rows}, f, ensure_ascii=False, indent=1)

    total_map_all = sum(1 for f in geo["features"] if f["properties"]["city"] in (city,))  # this city
    import glob
    total_cities = len(glob.glob(os.path.join(BASE, "*.dbf")))
    total_imported = len(geo["features"])

    lines = []
    lines.append(f"# {city} POI 数据整理")
    lines.append("")
    lines.append(f"> 数据来源：`{zip_name}` → `遥感/D161中国POI数据/分市/{city}.shp`（含 `.dbf`、`.prj`、`.cpg`）  ")
    lines.append("> 处理方式：读取 shapefile 几何点与 dbf 属性 → 名称清洗 → 六大类归并 → WGS84 转 GCJ-02 → 输出 CSV/JSON 并并入地图 POI 图层  ")
    lines.append("> 坐标系：WGS84（`GCS_WGS_1984`）为原始值，另附高德/国内地图使用的 GCJ-02 转换值  ")
    lines.append(f"> 整理日期：{datetime.datetime.now().strftime('%Y-%m-%d')}  ")
    lines.append(f"> 配套文件：`data/{slug}-pois.csv`（完整清单）、`data/{slug}-pois.json`（结构化数据）、地图图层 `public/data/pois.geojson`")
    lines.append("")
    lines.append("## 一、数据概览")
    lines.append("")
    lines.append("| 指标 | 数值 | 说明 |")
    lines.append("| --- | --- | --- |")
    lines.append(f"| 原始记录 | {fmt_count(stats['rawRecords'])} | shapefile 点记录总数，每条对应一处地点 |")
    lines.append(f"| 有名称记录 | {fmt_count(stats['named'])} | 名称为空的记录无法用于检索（另有 {political_count} 条涉敏感名称记录不列入，见第三节） |")
    lines.append(f"| 已导入地图图层 | {fmt_count(stats['mapImported'])} | 与 `public/data/pois.geojson` 中{city}条目一一对应 |")
    lines.append(f"| 原始类型 fclass | {stats['fclassCount']} 种 | OSM 原始分类，见第十节字典 |")
    b = stats["boundsNamed"]
    lines.append(f"| 经度范围（有名称） | {b['lngMin']:.4f}° E – {b['lngMax']:.4f}° E | {bounds_desc} |")
    lines.append(f"| 纬度范围（有名称） | {b['latMin']:.4f}° N – {b['latMax']:.4f}° N |  |")
    lines.append("")
    lines.append("**分类统计**（同一份数据按三种口径：可公开清单 / 其中有名称的 / 最终进入地图图层的）")
    lines.append("")
    lines.append("| 分类 | 全部记录 | 有名称 | 地图图层 | 包含内容 |")
    lines.append("| --- | --- | --- | --- | --- |")
    for key in CATEGORY_ORDER:
        lines.append(f"| {CATEGORY_LABELS[key]} | {cat_all.get(key, 0)} | {cat_named.get(key, 0)} | {cat_mapped.get(key, 0)} | {CATEGORY_DESC[key]} |")
    lines.append(f"| **合计** | **{fmt_count(len(rows))}** | **{fmt_count(stats['named'])}** | **{fmt_count(stats['mapImported'])}** |  |")
    lines.append("")
    h_n = cat_mapped.get("hotel", 0); s_n = cat_mapped.get("sight", 0); sh_n = cat_mapped.get("shopping", 0)
    lines.append(f"> 说明：酒店、景点、商店三类合计 {h_n + s_n + sh_n} 条（酒店 {h_n}、景点 {s_n}、商店 {sh_n}）；第四至六节逐条列出名称与两套坐标，其余类别见第七至九节。")
    lines.append("")
    lines.append(f"## 二、字段说明（`data/{slug}-pois.csv`）")
    lines.append("")
    lines.append("| 列名 | 含义 | 示例 |")
    lines.append("| --- | --- | --- |")
    sample = next((r for r in mapped_rows if r["category"] == "hotel"), mapped_rows[0])
    lines.append("| index | 清单序号，1 起，与本文表格「序号」一致 | 1 |")
    lines.append("| osm_id | OSM 原始要素 ID，可用于溯源 | 1952647580 |")
    lines.append(f"| name | 地点名称（无名称记为「（未命名）」） | {esc(sample['name'])} |")
    lines.append("| has_name | 原始数据是否有名称 | True |")
    lines.append(f"| fclass | 原始 OSM 类型 | {esc(sample['fclass'])} |")
    lines.append(f"| fclass_cn | 类型中文名 | {esc(sample['fclass_cn'])} |")
    lines.append(f"| category / category_cn | 归并后的六大类及中文名 | {esc(sample['category'])} / {esc(sample['category_cn'])} |")
    lines.append("| code | 原始数据中的分类编码 | 2401 |")
    lines.append(f"| lng_wgs84 / lat_wgs84 | 原始 WGS84 经纬度 | {sample['lng_wgs84']:.6f} / {sample['lat_wgs84']:.6f} |")
    lines.append(f"| lng_gcj02 / lat_gcj02 | 转换后的 GCJ-02 经纬度（地图直接使用） | {sample['lng_gcj02']:.6f} / {sample['lat_gcj02']:.6f} |")
    lines.append("| map_imported | 是否已导入拾味山河地图 POI 图层 | True |")
    lines.append("| note | 未导入原因（已导入则为空） |  |")
    lines.append("")
    lines.append("## 三、清洗规则与口径")
    lines.append("")
    lines.append(f"1. **原始 {fmt_count(stats['rawRecords'])} 条 → 公开清单 {fmt_count(len(rows))} 条 → 有名称 {fmt_count(stats['named'])} 条 → 地图图层 {fmt_count(stats['mapImported'])} 条**。未进入地图图层的记录仍保留在 CSV/JSON 中，只是 `map_imported=False` 并在 `note` 写明原因，便于复核。")
    excluded_text = "、".join(f"{k} {v} 条" for k, v in sorted(reason_counts.items(), key=lambda kv: -kv[1]))
    lines.append(f"2. **未导入原因分布**：{excluded_text}。")
    lines.append(f"3. **涉政治/军事等敏感名称不收录**：本批次有 {political_count} 条记录的名称涉及政治、军事、涉台机构或军事纪念设施等，按内容合规口径整条剔除；不进入 CSV/JSON，不在本文与地图中列名，仅在此说明数量。")
    lines.append(f"4. **名称清洗**：公共自行车站点末尾编号/后缀清洗 {renamed} 条（如「金城車站B」→「金城車站」）；没有名称的记录统一记为「（未命名）」。")
    code_n = reason_counts.get("名称为编号/距离标注", 0)
    lines.append(f"5. **编号/距离标注名称**：{code_n} 条名称只是距离或编号（如 `0.9km`、`W013`），无法指代具体地点，不进入地图图层（记入「名称为编号/距离标注」）。")
    lines.append("6. **敏感设施剔除**：与项目既有口径一致，名称疑似边境/军事设施的记录，以及 `comms_tower`、`camera_surveillance` 等类别不进入旅行图层。")
    dup_text = "、".join(duplicate_names) if duplicate_names else "无"
    lines.append(f"7. **重复记录**：`osm_id` 相同的要素只保留第一条，本批次有 {len(duplicate_names)} 条重复被跳过（{dup_text}）。")
    lines.append("8. **坐标转换**：WGS84 → GCJ-02 使用与 `scripts/build-pois.py` 相同的算法；两种坐标在闽南相差数百米，直接混用会导致点位偏移，请按底图选用。")
    lines.append(f"9. **与地图一致**：`scripts/build-pois.py` 已重新运行，`public/data/pois.geojson` 现含 {total_cities} 个市州、{fmt_count(total_imported)} 条 POI，其中{city} {fmt_count(stats['mapImported'])} 条。")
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
    lines.append("| fclass | 中文类型 | 清单记录 | 地图图层 |")
    lines.append("| --- | --- | --- | --- |")
    for fclass, count in sorted(fclass_all.items(), key=lambda kv: (-kv[1], kv[0])):
        lines.append(f"| {fclass} | {FCLASS_CN.get(fclass, fclass)} | {count} | {fclass_mapped.get(fclass, 0)} |")
    lines.append("")
    lines.append("## 十一、数据质量提示")
    lines.append("")
    if callable(quality_notes):
        quality_notes = quality_notes(stats, cat_mapped)
    for note in quality_notes:
        lines.append(f"- {note}")
    lines.append("")
    with open(out_md, "w", encoding="utf-8", newline="") as f:
        f.write("\n".join(lines))

    print(city, "raw", stats["rawRecords"], "listed", len(rows), "named", stats["named"],
          "mapped", stats["mapImported"], "political", political_count, "renamed", renamed)
    print("  categories(mapped)", {k: cat_mapped.get(k, 0) for k in CATEGORY_ORDER})
    print("  excluded", dict(reason_counts))
    print("  csv", os.path.getsize(out_csv), "json", os.path.getsize(out_json), "md", os.path.getsize(out_md))
    return stats
