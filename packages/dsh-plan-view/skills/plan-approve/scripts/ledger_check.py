#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""plan-lint 检查[11] 决策账本（ledger-missing）执行体。

规则正本 = plan-protocol §三「决策账本核验」条；由 plan-lint.sh 在治理目录检查之后调用。
只读断言，不改任何文件。

判据
  - effort（<scratch>/<slug>/ 含 spec.md 或 map.md）若有 ≥1 份 **closed** 审批档——图内
    <scratch>/<slug>/approval/*.md，或全局 <plan>/approval/*.md 经 frontmatter
    `effort: <slug>` 或 `archived: …/.scratch/<slug>/…` 归属到它——则 semantica 账本
    （kg.json）中须有 ≥1 条决策文本含该 slug；否则 **硬发现** `ledger-missing`（计入总数）。
  - 无归属的全局 closed 审批档：账本须含其档名或主题键（去「待拍板-」前缀与日期后缀）；
    缺失报 `ledger-missing-global` **警告、不计数**（存量 2026-10 前的 13 份历史拍板尚未补记，
    补齐后在协议里升为硬发现——见 plan-protocol §三）。

账本节点形状（2026-10-21 实测）：nodes[].type 含 decision，properties{scenario, reasoning,
outcome, …}；`entities` 字段**不落盘**，故匹配只看 scenario/reasoning/outcome 文本——
record_decision 时 scenario 必须写进 effort slug，这是机械可检索的唯一键。

用法：ledger_check.py --ledger <kg.json> --dirs <dir,dir,…> --summary-file <f>
退出码：0（含有发现，发现数经 summary-file 回传）；2 用法/环境错误。
"""
import argparse
import glob
import json
import os
import re
import sys

STATUS_CLOSED = re.compile(r"^\*\*Status:\*\*\s*closed\b", re.M)
FRONTMATTER = re.compile(r"\A---\r?\n(.*?)\r?\n---", re.S)


def read(path):
    try:
        with open(path, encoding="utf-8") as f:
            return f.read()
    except OSError:
        return ""


def frontmatter(text):
    m = FRONTMATTER.match(text)
    return m.group(1) if m else ""


def decision_texts(kg_path):
    with open(kg_path, encoding="utf-8") as f:
        kg = json.load(f)
    out = []
    for n in kg.get("nodes", []):
        if not isinstance(n, dict):
            continue
        p = n.get("properties") or {}
        if "decision" in str(n.get("type", "")).lower() or "outcome" in p:
            out.append(" ".join(str(p.get(k, "")) for k in ("scenario", "reasoning", "outcome")))
    return out


def main():
    ap = argparse.ArgumentParser(description="plan-lint 检查[11] 决策账本")
    ap.add_argument("--ledger", required=True)
    ap.add_argument("--dirs", required=True, help="治理目录，逗号分隔（.scratch / .plan）")
    ap.add_argument("--summary-file", required=True)
    a = ap.parse_args()

    if not os.path.isfile(a.ledger):
        print(f"用法错误: 账本文件不存在 {a.ledger}", file=sys.stderr)
        return 2
    try:
        texts = decision_texts(a.ledger)
    except (OSError, ValueError) as e:
        print(f"用法错误: 账本解析失败 {e}", file=sys.stderr)
        return 2

    dirs = [d for d in a.dirs.split(",") if d.strip()]
    scratch_dirs = [d for d in dirs if os.path.basename(os.path.normpath(d)) == ".scratch"]
    plan_dirs = [d for d in dirs if os.path.basename(os.path.normpath(d)) == ".plan"]

    global_closed = []
    for pd in plan_dirs:
        for p in sorted(glob.glob(os.path.join(pd, "approval", "*.md"))):
            s = read(p)
            if STATUS_CLOSED.search(s):
                global_closed.append((p, frontmatter(s)))

    print(f"[11] 决策账本（closed 审批档 ⇔ semantica 决策；账本 {len(texts)} 条）")
    findings = 0
    warns = 0
    attributed = set()

    for sd in scratch_dirs:
        for eff in sorted(glob.glob(os.path.join(sd, "*/"))):
            slug = os.path.basename(os.path.normpath(eff))
            if not (os.path.exists(os.path.join(eff, "spec.md")) or os.path.exists(os.path.join(eff, "map.md"))):
                continue
            local = [p for p in glob.glob(os.path.join(eff, "approval", "*.md")) if STATUS_CLOSED.search(read(p))]
            mine = [
                p for p, fm in global_closed
                if re.search(r"^effort:\s*" + re.escape(slug) + r"\s*$", fm, re.M) or (".scratch/" + slug + "/") in fm
            ]
            attributed.update(mine)
            n = len(local) + len(mine)
            if n == 0:
                continue
            if not any(slug in t for t in texts):
                findings += 1
                print(f"  ✗ ledger-missing: effort {slug} 有 {n} 份 closed 审批档，账本零条决策含「{slug}」"
                      f"——按拍板档逐项 record_decision（scenario 必含 slug）")

    for p, _fm in global_closed:
        if p in attributed:
            continue
        stem = os.path.basename(p)[:-3]
        key = re.sub(r"^(待拍板|已拍板)-", "", stem)
        key = re.sub(r"-\d{8}$", "", key)
        if not any(stem in t or key in t for t in texts):
            warns += 1
            print(f"  ⚠ ledger-missing-global（警告不计数）: {stem}——账本无含档名/主题「{key}」的决策")

    if findings == 0 and warns == 0:
        print("  ✓ 无")
    elif findings == 0:
        print(f"  ✓ 无硬发现（{warns} 条全局警告待补记）")

    with open(a.summary_file, "w", encoding="utf-8") as f:
        f.write(str(findings))
    return 0


if __name__ == "__main__":
    sys.exit(main())
