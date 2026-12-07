#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""build_charts.py — 从用户的《代码图表》docx 重建 data/charts.json

用法:
    python build_charts.py --docx-dir "<含 01.代码图表一.docx ... 的目录>" [--out ../data/charts.json]

数据契约:
  * 12 个代码, 每个代码包含 750 组"三号码组合"(000-999 中去掉 250 组)
  * 分组 A={01,03,11,12} B={02,06,07,08} C={04,05,09,10}
  * 组内 4 个代码的"不含集合"两两不相交, 并集 = 全部 1000 组
    => 每一期开奖, 每组恰好 1 个代码不含该组合(即恰好 1 个代码不开出)

存储形式: 每个代码存"不含集合"(250 个三号码组合), 比存 750 个正向组合省 3 倍空间,
且与"每组恰好 1 个不开出"的判定逻辑直接对应。
"""
import argparse
import hashlib
import json
import os
import re
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
SKILL_ROOT = os.path.dirname(HERE)
DEFAULT_OUT = os.path.join(SKILL_ROOT, "data", "charts.json")

GROUPS = {"A": ["01", "03", "11", "12"], "B": ["02", "06", "07", "08"], "C": ["04", "05", "09", "10"]}
UNIVERSE = [f"{i:03d}" for i in range(1000)]
CN_NUM = {"一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9}


def docx_text(path):
    """从 docx 的 word/document.xml 抽取纯文本, 保留段落与制表符边界。"""
    with zipfile.ZipFile(path) as z:
        xml = z.read("word/document.xml").decode("utf-8")
    xml = re.sub(r"</w:p>", "\n", xml)
    xml = re.sub(r"</w:tc>", "\t", xml)
    parts = []
    for m in re.finditer(r"<w:t[^>]*>(.*?)</w:t>|\n|\t", xml, re.S):
        s = m.group(0)
        if s in ("\n", "\t"):
            parts.append(s)
        else:
            parts.append(m.group(1))
    out = "".join(parts)
    for a, b in (("&amp;", "&"), ("&lt;", "<"), ("&gt;", ">"), ("&quot;", '"'), ("&apos;", "'")):
        out = out.replace(a, b)
    return out


def parse_chart(path):
    """返回 (chart_no, {code: [750 个三号码组合]}, sha256)。"""
    text = docx_text(path)
    parts = re.split(r"\n?\s*(\d{2})\s*[:：]\s*\n?", text)
    codes, i = {}, 1
    while i < len(parts):
        code = parts[i]
        if not re.fullmatch(r"\d{2}", code):
            break
        body = parts[i + 1] if i + 1 < len(parts) else ""
        codes[code] = re.findall(r"\b(\d{3})\b", body)
        i += 2
    sha = hashlib.sha256(open(path, "rb").read()).hexdigest()
    m = re.search(r"(\d+)\.代码图表([一二三四五六七八九])", os.path.basename(path))
    if m:
        no = int(m.group(1))
    else:
        m2 = re.search(r"代码图表([一二三四五六七八九])", text)
        no = CN_NUM[m2.group(1)] if m2 else 0
    return no, codes, sha


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--docx-dir", required=True, help="存放 9 个代码图表 docx 的目录")
    ap.add_argument("--out", default=DEFAULT_OUT)
    ap.add_argument("--force", action="store_true", help="即使图表号不连续也继续")
    args = ap.parse_args()

    files = sorted(f for f in os.listdir(args.docx_dir)
                   if f.lower().endswith(".docx") and "代码图表" in f)
    if not files:
        print("ERROR: 目录下没有找到 *代码图表*.docx", file=sys.stderr)
        return 2

    charts, sources = {}, {}
    for fn in files:
        path = os.path.join(args.docx_dir, fn)
        no, codes, sha = parse_chart(path)
        if no in charts:
            print(f"ERROR: 图表 {no} 重复 ({fn})", file=sys.stderr)
            return 2
        charts[no] = codes
        sources[str(no)] = {"file": fn, "sha256": sha}

    nos = sorted(charts)
    if nos != list(range(1, 10)) and not args.force:
        print(f"ERROR: 图表编号不连续: {nos}", file=sys.stderr)
        return 2

    problems = []
    for no in nos:
        codes = charts[no]
        if sorted(codes) != [f"{i:02d}" for i in range(1, 13)]:
            problems.append(f"图表{no}: 代码集合不是 01-12 -> {sorted(codes)}")
            continue
        for c, lst in codes.items():
            if len(lst) != 750:
                problems.append(f"图表{no} 代码{c}: 组合数 {len(lst)} != 750")
            if len(set(lst)) != len(lst):
                problems.append(f"图表{no} 代码{c}: 存在重复组合")
        for g, members in GROUPS.items():
            miss = {c: set(UNIVERSE) - set(codes[c]) for c in members}
            for c, s in miss.items():
                if len(s) != 250:
                    problems.append(f"图表{no} 组{g} 代码{c}: 不含集合 {len(s)} != 250")
            union = set().union(*miss.values())
            if union != set(UNIVERSE):
                problems.append(f"图表{no} 组{g}: 不含集合并集 != 全部 1000 组")
            for a in range(len(members)):
                for b in range(a + 1, len(members)):
                    inter = miss[members[a]] & miss[members[b]]
                    if inter:
                        problems.append(
                            f"图表{no} 组{g}: 代码{members[a]} 与 {members[b]} 不含集合重叠 {len(inter)} 组"
                        )

    if problems:
        print("校验未通过:", file=sys.stderr)
        for p in problems:
            print("  -", p, file=sys.stderr)
        return 1

    out = {
        "meta": {
            "description": "彩票三号码组合代码图表 (用户自定义规则, 与开奖网站无关)",
            "universe_size": 1000,
            "combo_format": "3 位数字字符串, 000-999",
            "groups": GROUPS,
            "codes_per_combo_in_group": 3,
            "built_from": sources,
        },
        "charts": {
            str(no): {c: sorted(set(UNIVERSE) - set(charts[no][c])) for c in sorted(charts[no])}
            for no in nos
        },
    }
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print(f"OK: 9 个图表全部通过校验 -> {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
