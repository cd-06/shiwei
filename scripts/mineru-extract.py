"""
调用 MinerU 精准解析 API，把本地文档转为 Markdown。

流程（https://mineru.net/doc/docs）：
  1. POST /api/v4/file-urls/batch 申请上传链接，得到 batch_id 与 file_urls
  2. PUT 上传文件（不设 Content-Type）
  3. GET /api/v4/extract-results/batch/{batch_id} 轮询结果
  4. 下载 full_zip_url，取出 full.md

用法：
  MINERU_TOKEN=sk-xxx python scripts/mineru-extract.py <待解析文件路径> <输出md路径>
Token 只从环境变量读取，不写入文件。
"""
import io
import os
import sys
import time
import zipfile

import requests

API = "https://mineru.net"
TOKEN = os.environ.get("MINERU_TOKEN", "")


def headers():
    return {"Content-Type": "application/json", "Authorization": f"Bearer {TOKEN}"}


def main():
    if len(sys.argv) < 3:
        raise SystemExit("usage: MINERU_TOKEN=... mineru-extract.py <input> <output.md>")
    src, dest = sys.argv[1], sys.argv[2]
    if not TOKEN:
        raise SystemExit("MINERU_TOKEN is required")
    name = os.path.basename(src)

    r = requests.post(API + "/api/v4/file-urls/batch", headers=headers(),
                      json={"files": [{"name": name, "data_id": "zhuhai-poi-2026"}],
                            "model_version": "vlm", "enable_table": True,
                            "language": "ch"}, timeout=60)
    r.raise_for_status()
    result = r.json()
    if result.get("code") != 0:
        raise SystemExit(f"apply upload url failed: {result}")
    batch_id = result["data"]["batch_id"]
    urls = result["data"]["file_urls"]
    print("batch_id:", batch_id, flush=True)

    with open(src, "rb") as f:
        up = requests.put(urls[0], data=f, timeout=180)
    print("upload:", up.status_code, flush=True)
    if up.status_code != 200:
        raise SystemExit(f"upload failed: {up.status_code} {up.text[:500]}")

    poll_url = API + "/api/v4/extract-results/batch/" + batch_id
    deadline = time.time() + 900
    full_zip_url = None
    while time.time() < deadline:
        res = requests.get(poll_url, headers=headers(), timeout=60)
        res.raise_for_status()
        body = res.json()
        if body.get("code") != 0:
            raise SystemExit(f"poll failed: {body}")
        items = body["data"].get("extract_result", [])
        states = [(x.get("state"), x.get("err_msg", "")) for x in items]
        print("poll:", states, flush=True)
        if items and all(x.get("state") == "done" for x in items):
            full_zip_url = items[0].get("full_zip_url")
            break
        if items and any(x.get("state") == "failed" for x in items):
            raise SystemExit(f"parse failed: {states}")
        time.sleep(10)
    if not full_zip_url:
        raise SystemExit("timed out waiting for MinerU result")

    print("full_zip_url:", full_zip_url, flush=True)
    z = requests.get(full_zip_url, timeout=300)
    z.raise_for_status()
    with zipfile.ZipFile(io.BytesIO(z.content)) as zf:
        names = zf.namelist()
        print("zip entries:", names[:20], flush=True)
        md_name = next((n for n in names if n.endswith("full.md")), None)
        if not md_name:
            md_name = next((n for n in names if n.endswith(".md")), None)
        if not md_name:
            raise SystemExit("no markdown in result zip")
        text = zf.read(md_name).decode("utf-8", "replace")
        os.makedirs(os.path.dirname(dest) or ".", exist_ok=True)
        with open(dest, "w", encoding="utf-8") as f:
            f.write(text)
        # 同时保存完整解析包，便于复核
        with open(os.path.splitext(dest)[0] + "_mineru.zip", "wb") as f:
            f.write(z.content)
    print("saved:", dest, len(text), "chars", flush=True)


if __name__ == "__main__":
    main()
