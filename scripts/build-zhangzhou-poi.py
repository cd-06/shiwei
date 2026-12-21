"""整理漳州市批次 POI，输出清单与 Markdown 报告。

输入：data/poi-source/遥感/D161中国POI数据/分市/漳州市.shp|.dbf（来自【批量下载】漳州市等.zip）
输出：data/zhangzhou-pois.csv、data/zhangzhou-pois.json、漳州市POI数据整理.md
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from poi_city_report import build_report  # noqa: E402

NOTES = [
    "**有名称比例低**：原始 567 条记录中 512 条无名称，有名称仅 55 条；剔除 1 条涉军事单位的敏感名称后，公开清单 54 条、地图图层 52 条，是已收录市州中较稀疏的一批。",
    "**景点为主**：景点 14 条，涵盖南靖土楼（河坑土楼群、东升楼、庄上大楼）、云水谣古镇、六鳌古城、东山翡翠湾、漳州市博物馆、东新桥遗址、通天台、蟠桃洞、天地会发祥地等；主城（芗城、龙文）另有女排三连冠纪念碑、九龙戏珠雕塑、漳州市图书馆等。",
    "**住宿与交通偏少**：酒店仅 3 条（云顶温泉大酒店、Kaidu Hotel、Q+ Hotel），没有交通类记录；长途车站、机场、码头与更多酒店需要后续批次或手动补充。",
    "**命名语言混杂**：部分名称为繁体字（「漳州市博物館」「萬科廣場」「福建農林大學」）或英文（`Kaidu Hotel`、`Q+ Hotel`、`Barber Shop Cai-Lily`），检索时建议简繁体、中英文都试。",
    "**县域点位分散**：记录分布在芗城、龙文、龙海、长泰、漳浦、云霄、南靖、华安、东山等地，县城点位相距较远，在市级视野会聚合显示，放大后才出现单点标签。",
    "**时效性**：数据为用户提供的历史 OSM 快照，仅作初步旅行参考，出行前建议用弹窗里的「高德查看」核对。",
]


def main():
    return build_report(
        city="漳州市",
        slug="zhangzhou",
        zip_name="【批量下载】漳州市等.zip",
        bounds_desc="覆盖漳州主城（芗城、龙文）、龙海、长泰、漳浦、云霄、南靖、华安、东山等县区",
        coverage_desc="福建省漳州市",
        quality_notes=NOTES,
    )


if __name__ == "__main__":
    main()
