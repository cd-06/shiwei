"""整理泉州市批次 POI（含金门岛、烈屿区域点位），输出清单与 Markdown 报告。

输入：data/poi-source/遥感/D161中国POI数据/分市/泉州市.shp|.dbf（来自【批量下载】泉州市等.zip）
输出：data/quanzhou-pois.csv、data/quanzhou-pois.json、泉州市POI数据整理.md
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from poi_city_report import build_report  # noqa: E402

def notes(stats, mapped):
    return [
        "**覆盖范围**：原始 1,600 条记录中，有名称点位约三成位于泉州主城及晋江、石狮、南安、惠安、安溪、永春、德化等县市，其余集中在金门岛与烈屿区域（多为繁体字名称）；按现行行政区划金门县隶属福建省泉州市，地图统一归属「福建省泉州市」。",
        f"**敏感名称剔除**：有 {stats['politicalExcluded']} 条记录名称涉及政治、军事、涉台机构或军事纪念设施等，按内容合规口径整条剔除，不列入清单也不在地图中显示；金门区域保留的是餐饮、住宿、购物、普通景点与公共服务点。",
        "**命名语言混杂**：金门区域多为繁体字（如「得月樓」「金門城北門」），另有英文品牌名（`7-Eleven`、`La New`、`85度C`、`IN99` 等），检索时建议简繁体、中英文都试；均为原始名称，未做统一改写。",
        f"**类别结构**：餐饮 {mapped.get('food', 0)}、景点 {mapped.get('sight', 0)}、酒店 {mapped.get('hotel', 0)}、购物 {mapped.get('shopping', 0)}、交通 {mapped.get('transport', 0)}、其他服务 {mapped.get('other', 0)}。住宿以金门民宿与旅店为主，泉州主城收录了「泉州酒店」「七栩钟楼酒店」「泉州万达文华酒店」「泉州巷里国际青年旅舍」等。",
        f"**交通条目有限**：交通类 {mapped.get('transport', 0)} 条为公共自行车站与租车点，没有机场、火车站、客运码头记录；需要时请用项目里的「地图点选自定义地点」补充。",
        "**时效性**：数据为用户提供的历史 OSM 快照，店铺开关、名称、位置可能已变化；出行前建议用弹窗里的「高德查看」核对。",
    ]


def main():
    return build_report(
        city="泉州市",
        slug="quanzhou",
        zip_name="【批量下载】泉州市等.zip",
        bounds_desc="覆盖泉州主城、晋江、石狮、南安、惠安、安溪、永春、德化及金门岛、烈屿等区域",
        coverage_desc="福建省泉州市",
        quality_notes=notes,
    )


if __name__ == "__main__":
    main()
