# Playwright の結果（e2e/test-results/results.json）を、STケースの xlsx の「結果／実施日／備考」に書き戻す。
# 実施者の列は変えない。一部だけ自動で確かめたケース（partial）は結果を空けたまま、備考に書く。
#   python scripts/writeback.py            … 書き戻す
#   python scripts/writeback.py --dry-run  … 書く内容を表示するだけ
#   python scripts/writeback.py --xlsx docs/systemtest/<slug>-st.xlsx --results test-results/results-stage2.json --commit <SHA>
#     … 別の STケース（第2段など）に書き戻す。--commit は備考に書くコミット（例 "テストのコミット 1dfea64、アプリは 0f83c1f の build"）
import json
import re
import subprocess
import sys
from datetime import datetime
from pathlib import Path

import openpyxl

E2E = Path(__file__).resolve().parent.parent
XLSX = E2E.parent / "docs" / "systemtest" / "worktable-media-publish-st.xlsx"
RESULTS = E2E / "test-results" / "results.json"
COL_ID, COL_RESULT, COL_DATE, COL_NOTE = 1, 9, 10, 11


def chrome_version():
    try:
        out = subprocess.run(
            ["powershell.exe", "-NoProfile", "-Command",
             "(Get-Item 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe').VersionInfo.ProductVersion"],
            capture_output=True, text=True, timeout=30)
        return out.stdout.strip() or "不明"
    except Exception:
        return "不明"


def walk(suite, file=None):
    file = suite.get("file", file)
    for spec in suite.get("specs", []):
        yield file, spec
    for child in suite.get("suites", []):
        yield from walk(child, file)


def arg(name, default=None):
    if name in sys.argv:
        i = sys.argv.index(name)
        if i + 1 < len(sys.argv):
            return sys.argv[i + 1]
    return default


def main():
    global XLSX, RESULTS
    dry = "--dry-run" in sys.argv
    if arg("--xlsx"):
        XLSX = (E2E.parent / arg("--xlsx")).resolve()
    # --results はカンマ区切りで複数渡せる。後ろのファイルにあるケースは、前のファイルの結果を置き換える（単独で流し直したとき）
    result_files = [(E2E / x).resolve() for x in arg("--results").split(",")] if arg("--results") else [RESULTS]
    commit = arg("--commit")
    append = "--append-note" in sys.argv  # 備考の今の値（確認環境など）を残し、後ろに足す
    manual = json.loads((E2E.parent / arg("--manual")).read_text(encoding="utf-8")) if arg("--manual") else {}
    spec_dir = arg("--spec-dir", "")
    datas = [json.loads(f.read_text(encoding="utf-8")) for f in result_files]
    run_date = datetime.fromisoformat(datas[0]["stats"]["startTime"].replace("Z", "+00:00")).astimezone().strftime("%Y-%m-%d")
    version = chrome_version()

    cases = {}
    for index, data in enumerate(datas):
        found = {}
        for file, spec in (x for s in data["suites"] for x in walk(s)):
            m = re.match(r"(ST-\d+)", spec["title"])
            if not m:
                continue
            case = found.setdefault(m.group(1), {"statuses": [], "partial": [], "notes": [], "file": file, "errors": []})
            if index > 0 and not case["notes"]:
                case["notes"].append("通しで流した後に、テストを直して（または単独で）流し直した結果。")
            for t in spec["tests"]:
                for a in t.get("annotations", []):
                    if a["type"] == "skip":
                        case.setdefault("skips", []).append(a.get("description", ""))
                        continue
                    (case["partial"] if a["type"] == "partial" else case["notes"]).append(a.get("description", ""))
                for r in t.get("results", []):
                    case["statuses"].append(r["status"])
                    for e in r.get("errors", []):
                        first = (e.get("message") or "").strip().splitlines()
                        if first:
                            case["errors"].append(re.sub(r"\x1b\[[0-9;]*m", "", first[0])[:200])
        for case_id, case in found.items():
            # 流れなかった（did not run／skipped だけの）ケースは、前の結果を消さない
            if index > 0 and case_id in cases and not any(x in ("passed", "failed", "timedOut") for x in case["statuses"]):
                continue
            cases[case_id] = case

    wb = openpyxl.load_workbook(XLSX)
    ws = wb["STケース"]
    rows = {str(ws.cell(r, COL_ID).value).strip(): r for r in range(1, ws.max_row + 1) if ws.cell(r, COL_ID).value}

    summary = {"合格": 0, "不合格": 0, "（一部・結果は空欄）": 0, "未実施・人が実施（結果は空欄）": 0}

    def put_note(row, text):
        cell = ws.cell(row, COL_NOTE)
        if append and cell.value and str(cell.value).strip():
            base_text = str(cell.value).split(" / ", 1)[0]
            cell.value = f"{base_text} / {text}"
        else:
            cell.value = text

    for case_id, text in manual.items():
        row = rows.get(case_id)
        if row is None:
            continue
        summary["未実施・人が実施（結果は空欄）"] += 1
        print(f"{case_id}: 結果=（空欄） 備考={text}")
        if not dry:
            put_note(row, text)

    for case_id, case in sorted(cases.items(), key=lambda kv: int(kv[0][3:])):
        if case_id in manual:
            continue
        if not case["statuses"]:
            continue
        if any(s == "skipped" for s in case["statuses"]):
            if not append:
                continue  # 第1段の書き戻しは、今までどおり飛ばしたケースに触れない
            text = "未実施: " + " ".join(dict.fromkeys(case.get("skips") or ["飛ばした"])) + f"（テストは e2e/{spec_dir + '/' if spec_dir else ''}{case['file']} にある）"
            summary["未実施・人が実施（結果は空欄）"] += 1
            print(f"{case_id}: 結果=（空欄） 備考={text}")
            row = rows.get(case_id)
            if row is not None and not dry:
                put_note(row, text)
            continue
        passed = all(s == "passed" for s in case["statuses"])
        base = f"Playwright（PC の Chrome {version}、e2e/{spec_dir + '/' if spec_dir else ''}{case['file']}{'、' + commit if commit else ''}）で自動確認。"
        if passed and case["partial"]:
            result, text = None, base + " ".join(case["partial"])
            summary["（一部・結果は空欄）"] += 1
        elif passed:
            result, text = "合格", base
            summary["合格"] += 1
        else:
            result, text = "不合格", base + "失敗: " + " / ".join(case["errors"][:2])
            summary["不合格"] += 1
        if case["notes"]:
            text += " " + " ".join(case["notes"])
        row = rows.get(case_id)
        if row is None:
            print(f"{case_id}: xlsx に行がありません")
            continue
        print(f"{case_id}: 結果={result or '（空欄）'} 実施日={run_date} 備考={text}")
        if not dry:
            if result:
                ws.cell(row, COL_RESULT).value = result
            ws.cell(row, COL_DATE).value = run_date
            put_note(row, text)

    print("内訳:", summary)
    if not dry:
        wb.save(XLSX)
        print(f"書き戻しました: {XLSX}")


if __name__ == "__main__":
    main()
