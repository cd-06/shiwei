"""
从【批量下载】珠海市等.zip 解压出的 D161 shapefile 中整理珠海市 POI 数据。

输入：data/poi-source/遥感/D161中国POI数据/分市/珠海市.shp|.dbf
输出：
  data/zhuhai-pois.csv      机器可读的完整清单（UTF-8 BOM）
  data/zhuhai-pois.json     结构化数据 + 统计
  珠海市POI整理.pdf        供 MinerU 解析的中文表格文档

字段：名称、原始类型 fclass、中文类型、六大分类、WGS84 经纬度、GCJ-02 经纬度。
读取与坐标转换逻辑沿用 scripts/build-pois.py，保证与项目已有 POI 图层口径一致。
"""
import csv
import json
import math
import os
import struct
from collections import Counter

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (PageBreak, Paragraph, SimpleDocTemplate, Spacer,
                                Table, TableStyle)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = os.path.join(ROOT, "data", "poi-source", "遥感", "D161中国POI数据", "分市")
STEM = os.path.join(BASE, "珠海市")
OUT_CSV = os.path.join(ROOT, "data", "zhuhai-pois.csv")
OUT_JSON = os.path.join(ROOT, "data", "zhuhai-pois.json")
OUT_PDF = os.path.join(ROOT, "珠海市POI整理.pdf")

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


# ---------- 分类与中文类型 ----------

FOOD = {"restaurant", "cafe", "fast_food", "bar", "pub", "food_court", "bakery",
        "beverages", "ice_cream", "greengrocer", "butcher", "biergarten", "nightclub"}
SHOPPING = {"mall", "department_store", "supermarket", "convenience", "clothes", "jeweller",
            "market_place", "gift_shop", "shoe_shop", "sports_shop", "bookshop", "toy_shop",
            "bicycle_shop", "mobile_phone_shop", "computer_shop", "stationery", "florist",
            "garden_centre", "kiosk", "newsagent", "optician", "chemist", "beauty_shop",
            "hairdresser", "furniture_shop", "doityourself", "outdoor_shop", "car_dealership",
            "general", "laundry", "travel_agent"}
SIGHT = {"attraction", "viewpoint", "museum", "arts_centre", "memorial", "monument", "ruins",
         "archaeological", "castle", "fort", "tourist_info", "park", "theatre", "cinema",
         "stadium", "swimming_pool", "zoo", "theme_park", "aquarium", "picnic_site",
         "lighthouse", "water_mill", "fountain", "artwork", "pitch", "playground",
         "sports_centre", "library", "community_centre"}
HOTEL = {"hotel", "hostel", "guesthouse", "motel", "alpine_hut", "caravan_site", "camp_site", "shelter"}
TRANSPORT = {"bus_station", "bus_stop", "railway_station", "train_station", "subway_entrance",
             "airport", "ferry_terminal", "taxi", "parking", "fuel", "charging_station",
             "car_rental", "bicycle_rental", "car_wash", "car_sharing"}

CATEGORY_LABELS = {
    "food": "餐饮美食", "shopping": "购物", "sight": "旅游景点",
    "hotel": "酒店住宿", "transport": "交通", "other": "服务与其他",
}
CATEGORY_ORDER = ["food", "shopping", "sight", "hotel", "transport", "other"]

FCLASS_CN = {
    "restaurant": "餐厅", "cafe": "咖啡馆", "fast_food": "快餐店", "bar": "酒吧",
    "pub": "酒馆", "food_court": "美食广场", "bakery": "面包店", "beverages": "饮品店",
    "greengrocer": "果蔬店", "butcher": "肉铺", "biergarten": "啤酒花园", "nightclub": "夜店",
    "mall": "购物中心", "department_store": "百货商店", "supermarket": "超市",
    "convenience": "便利店", "clothes": "服装店", "jeweller": "珠宝店",
    "market_place": "集市", "gift_shop": "礼品店", "bookshop": "书店", "toy_shop": "玩具店",
    "bicycle_shop": "自行车店", "mobile_phone_shop": "手机店", "computer_shop": "电脑店",
    "stationery": "文具店", "florist": "花店", "optician": "眼镜店", "chemist": "日化店",
    "beauty_shop": "美容店", "hairdresser": "理发店", "furniture_shop": "家具店",
    "doityourself": "五金建材", "sports_shop": "体育用品店", "kiosk": "小卖亭",
    "car_dealership": "汽车经销", "general": "综合商店", "laundry": "洗衣店",
    "travel_agent": "旅行社", "shoe_shop": "鞋店", "outdoor_shop": "户外用品店",
    "attraction": "景点", "viewpoint": "观景点", "museum": "博物馆", "arts_centre": "艺术中心",
    "memorial": "纪念地", "monument": "纪念碑", "ruins": "遗迹", "tourist_info": "游客中心",
    "park": "公园", "theatre": "剧院", "cinema": "电影院", "stadium": "体育场",
    "swimming_pool": "游泳池", "zoo": "动物园", "lighthouse": "灯塔", "fountain": "喷泉",
    "artwork": "公共艺术", "pitch": "运动场", "playground": "游乐场",
    "sports_centre": "体育中心", "library": "图书馆", "community_centre": "社区中心",
    "hotel": "酒店", "hostel": "青年旅舍", "guesthouse": "旅馆", "motel": "汽车旅馆",
    "camp_site": "露营地", "shelter": "遮蔽亭", "alpine_hut": "山间小屋",
    "bicycle_rental": "自行车租赁", "car_rental": "汽车租赁", "car_sharing": "共享汽车",
    "car_wash": "洗车场", "parking": "停车场", "fuel": "加油站", "bus_stop": "公交站",
    "bank": "银行", "atm": "自动取款机", "toilet": "公共厕所", "bench": "长椅",
    "waste_basket": "垃圾桶", "vending_any": "自动售货机", "vending_machine": "自动售货机",
    "tower": "塔", "water_tower": "水塔", "comms_tower": "通信塔",
    "camera_surveillance": "监控摄像头", "police": "警务设施", "fire_station": "消防站",
    "pharmacy": "药店", "clinic": "诊所", "doctors": "诊所", "hospital": "医院",
    "college": "院校", "university": "大学", "school": "学校", "kindergarten": "幼儿园",
    "post_office": "邮局", "post_box": "邮筒", "drinking_water": "饮水点",
    "recycling_paper": "回收点", "wastewater_plant": "污水处理", "courthouse": "法院",
    "town_hall": "市政厅", "observation_tower": "观景塔",
}


def category_for(fclass):
    f = (fclass or "").lower()
    for key, group in (("food", FOOD), ("shopping", SHOPPING), ("sight", SIGHT),
                       ("hotel", HOTEL), ("transport", TRANSPORT)):
        if f in group:
            return key
    return "other"


def clean_text(value):
    return " ".join(str(value or "").replace("\x00", " ").split())


# ---------- 组装数据 ----------

_fields, records = read_dbf(STEM + ".dbf")
points = read_shp_points(STEM + ".shp")
rows = []
skipped = 0
for index, record in enumerate(records):
    if index >= len(points):
        skipped += 1
        continue
    lng, lat = points[index]
    if lng is None or lat is None or not math.isfinite(lng) or not math.isfinite(lat):
        skipped += 1
        continue
    fclass = (record.get("fclass") or "").strip()
    cat = category_for(fclass)
    gcj_lng, gcj_lat = wgs84_to_gcj02(lng, lat)
    osm_id = str(record.get("osm_id") or "").strip()
    name = clean_text(record.get("name")) or clean_text(record.get("name_1")) or clean_text(record.get("gb"))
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
    })

cat_counts = Counter(r["category"] for r in rows)
fclass_counts = Counter(r["fclass"] for r in rows)
named = sum(1 for r in rows if r["has_name"])
lngs = [r["lng_wgs84"] for r in rows]
lats = [r["lat_wgs84"] for r in rows]
stats = {
    "source": "【批量下载】珠海市等.zip / 遥感/D161中国POI数据/分市/珠海市.shp",
    "coordinateSystem": "WGS84（原始），附 GCJ-02 转换值",
    "projection": 'GEOGCS["GCS_WGS_1984"]',
    "records": len(rows),
    "named": named,
    "unnamed": len(rows) - named,
    "skippedBadCoordinates": skipped,
    "fclassCount": len(fclass_counts),
    "categoryCounts": {CATEGORY_LABELS[k]: cat_counts.get(k, 0) for k in CATEGORY_ORDER},
    "topFclasses": [{"fclass": k, "cn": FCLASS_CN.get(k, k), "count": v}
                    for k, v in fclass_counts.most_common(20)],
    "bounds": {"lngMin": min(lngs), "lngMax": max(lngs),
               "latMin": min(lats), "latMax": max(lats)},
}

os.makedirs(os.path.dirname(OUT_CSV), exist_ok=True)
with open(OUT_CSV, "w", encoding="utf-8-sig", newline="") as f:
    w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
    w.writeheader()
    w.writerows(rows)
with open(OUT_JSON, "w", encoding="utf-8") as f:
    json.dump({"stats": stats, "pois": rows}, f, ensure_ascii=False, indent=1)

# ---------- 生成供 MinerU 解析的 PDF ----------

FONT = "SimHei"
pdfmetrics.registerFont(TTFont(FONT, "C:/Windows/Fonts/simhei.ttf"))
PAGE_W, PAGE_H = landscape(A4)

styles = {
    "title": ParagraphStyle("title", fontName=FONT, fontSize=19, leading=26,
                            alignment=TA_CENTER, spaceAfter=8),
    "h2": ParagraphStyle("h2", fontName=FONT, fontSize=13, leading=20, spaceBefore=10, spaceAfter=6),
    "body": ParagraphStyle("body", fontName=FONT, fontSize=9, leading=15, spaceAfter=4),
    "cell": ParagraphStyle("cell", fontName=FONT, fontSize=7.2, leading=9),
    "head": ParagraphStyle("head", fontName=FONT, fontSize=7.6, leading=10, alignment=TA_CENTER),
}

doc = SimpleDocTemplate(OUT_PDF, pagesize=(PAGE_W, PAGE_H),
                        leftMargin=14 * mm, rightMargin=14 * mm,
                        topMargin=12 * mm, bottomMargin=12 * mm,
                        title="珠海市 POI 数据整理", author="拾味山河")
story = []
story.append(Paragraph("珠海市 POI 数据整理", styles["title"]))
story.append(Paragraph("数据源：D161 中国 POI 数据 · 分市 shapefile（珠海市）", styles["body"]))
story.append(Paragraph(
    "共 %d 条记录，其中有名称 %d 条、未命名 %d 条；原始类型 fclass %d 种。"
    "原始坐标系为 WGS84（GCS_WGS_1984），GCJ-02 为转换后的高德/国内地图坐标。"
    "经度范围 %.6f–%.6f，纬度范围 %.6f–%.6f。"
    % (stats["records"], named, len(rows) - named, stats["fclassCount"],
       stats["bounds"]["lngMin"], stats["bounds"]["lngMax"],
       stats["bounds"]["latMin"], stats["bounds"]["latMax"]), styles["body"]))
story.append(Paragraph("字段说明：名称为兴趣点名称（未命名记录以 OSM ID 溯源）；"
                       "类型为 OSM 原始 fclass；中文类型为对应译名；分类为六大类归并结果；"
                       "经纬度给出 WGS84 与 GCJ-02 两套坐标，均保留 6 位小数。", styles["body"]))

story.append(Paragraph("一、分类统计", styles["h2"]))
cat_table = [["分类", "数量", "占比"]] + [
    [CATEGORY_LABELS[k], str(cat_counts.get(k, 0)),
     "%.1f%%" % (100 * cat_counts.get(k, 0) / len(rows))] for k in CATEGORY_ORDER]
t = Table(cat_table, colWidths=[45 * mm, 30 * mm, 30 * mm], repeatRows=1)
t.setStyle(TableStyle([
    ("FONTNAME", (0, 0), (-1, -1), FONT), ("FONTSIZE", (0, 0), (-1, -1), 9),
    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#d9e2ec")),
    ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#9aa5b1")),
    ("ALIGN", (1, 0), (-1, -1), "CENTER"), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
    ("TOPPADDING", (0, 0), (-1, -1), 3), ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
]))
story.append(t)

story.append(Paragraph("二、原始类型分布（前 20）", styles["h2"]))
top_table = [["原始类型 fclass", "中文类型", "数量"]] + [
    [x["fclass"], x["cn"], str(x["count"])] for x in stats["topFclasses"]]
t = Table(top_table, colWidths=[55 * mm, 40 * mm, 25 * mm], repeatRows=1)
t.setStyle(TableStyle([
    ("FONTNAME", (0, 0), (-1, -1), FONT), ("FONTSIZE", (0, 0), (-1, -1), 8),
    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#d9e2ec")),
    ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#9aa5b1")),
    ("ALIGN", (2, 0), (2, -1), "CENTER"),
    ("TOPPADDING", (0, 0), (-1, -1), 2), ("BOTTOMPADDING", (0, 0), (-1, -1), 2),
]))
story.append(t)

HEADER = ["序号", "名称", "类型 fclass", "中文类型", "分类",
          "WGS84 经度", "WGS84 纬度", "GCJ-02 经纬度"]
COL_W = [12 * mm, 52 * mm, 36 * mm, 24 * mm, 22 * mm, 26 * mm, 26 * mm, 52 * mm]
cn_num = {"一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6}
for idx, cat in enumerate(CATEGORY_ORDER, 1):
    group = [r for r in rows if r["category"] == cat]
    story.append(PageBreak())
    story.append(Paragraph("三、POI 清单 · %d）%s（%d 条）" % (
        idx, CATEGORY_LABELS[cat], len(group)), styles["h2"]))
    data = [[Paragraph(h, styles["head"]) for h in HEADER]]
    for r in group:
        data.append([
            Paragraph(str(r["index"]), styles["cell"]),
            Paragraph(r["name"], styles["cell"]),
            Paragraph(r["fclass"], styles["cell"]),
            Paragraph(r["fclass_cn"], styles["cell"]),
            Paragraph(r["category_cn"], styles["cell"]),
            Paragraph("%.6f" % r["lng_wgs84"], styles["cell"]),
            Paragraph("%.6f" % r["lat_wgs84"], styles["cell"]),
            Paragraph("%.6f, %.6f" % (r["lng_gcj02"], r["lat_gcj02"]), styles["cell"]),
        ])
    t = Table(data, colWidths=COL_W, repeatRows=1)
    t.setStyle(TableStyle([
        ("FONTNAME", (0, 0), (-1, -1), FONT),
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#d9e2ec")),
        ("GRID", (0, 0), (-1, -1), 0.35, colors.HexColor("#9aa5b1")),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, -1), 1.5), ("BOTTOMPADDING", (0, 0), (-1, -1), 1.5),
        ("LEFTPADDING", (0, 0), (-1, -1), 3), ("RIGHTPADDING", (0, 0), (-1, -1), 3),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f6f8fa")]),
    ]))
    story.append(t)

doc.build(story)
print("csv", OUT_CSV, len(rows), "rows")
print("json", OUT_JSON)
print("pdf", OUT_PDF, os.path.getsize(OUT_PDF), "bytes")
print("categories", stats["categoryCounts"])
print("bounds", stats["bounds"])
