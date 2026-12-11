"""生成 README 用的真实网页截图（可选开发脚本）。

运行：
    python tools/capture_screenshots.py

可用环境变量：
    TARGET_LANG   目标语言，默认 zh-CN
    TARGET_URL    要截图的页面，默认随目标语言选择 MDN 的英文/中文 Fetch 页面
    SHOT_PREFIX   输出文件名前缀，默认 site（生成 site-before.png / site-after.png）
    WITH_OPTIONS  设为 1 时额外生成设置页截图 options.png
"""

import asyncio
import base64
import os
import tempfile
import time

from playwright.async_api import async_playwright

EXT_PATH = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(EXT_PATH, "docs", "screenshots")
TARGET_LANG = os.environ.get("TARGET_LANG", "zh-CN")
DEFAULT_URL = (
    "https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API"
    if TARGET_LANG == "zh-CN"
    else "https://developer.mozilla.org/zh-CN/docs/Web/API/Fetch_API/Using_Fetch"
)
TARGET_URL = os.environ.get("TARGET_URL", DEFAULT_URL)
SHOT_PREFIX = os.environ.get("SHOT_PREFIX", "site")
WITH_OPTIONS = os.environ.get("WITH_OPTIONS", "0") == "1"
EXT_ID = ""


async def shot(page, name):
    os.makedirs(OUT_DIR, exist_ok=True)
    path = os.path.join(OUT_DIR, name)
    cdp = await page.context.new_cdp_session(page)
    data = await cdp.send("Page.captureScreenshot", {"format": "png"})
    with open(path, "wb") as f:
        f.write(base64.b64decode(data["data"]))
    await cdp.detach()
    print(f"[i] 截图 {path}")


async def get_worker(ctx):
    prefix = f"chrome-extension://{EXT_ID}/"
    for _ in range(20):
        workers = [w for w in ctx.service_workers if w.url.startswith(prefix)]
        if workers:
            return workers[-1]
        await asyncio.sleep(1)
    worker = await ctx.wait_for_event("serviceworker", timeout=20000)
    return worker


async def sw_eval(ctx, script, arg=None):
    worker = await get_worker(ctx)
    if arg is None:
        return await worker.evaluate(script)
    return await worker.evaluate(script, arg)


async def main():
    global EXT_ID
    profile = tempfile.mkdtemp(prefix="lmt-shots-profile-")
    async with async_playwright() as p:
        ctx = await p.chromium.launch_persistent_context(
            profile,
            headless=False,
            args=[
                f"--disable-extensions-except={EXT_PATH}",
                f"--load-extension={EXT_PATH}",
                "--no-first-run",
                "--no-default-browser-check",
                "--disable-features=Translate,ChromeWhatsNewUI",
            ],
            viewport={"width": 1440, "height": 950},
            locale="en-GB",
        )
        worker = next((w for w in ctx.service_workers if w.url.startswith("chrome-extension://")), None)
        if worker is None:
            worker = await ctx.wait_for_event("serviceworker", timeout=30000)
        EXT_ID = worker.url.split("/")[2]
        await sw_eval(
            ctx,
            "async (lang) => await chrome.storage.local.set({model:'hy-mt3-1.8b', concurrency:8, targetLang:lang, batchSegments:30, batchChars:1500, temperature:0.1, timeoutSec:180})",
            TARGET_LANG,
        )

        page = ctx.pages[0] if ctx.pages else await ctx.new_page()
        await page.goto(TARGET_URL, wait_until="domcontentloaded", timeout=90000)
        await page.wait_for_selector("body", timeout=30000)
        await page.wait_for_timeout(2500)
        await shot(page, f"{SHOT_PREFIX}-before.png")

        tab_id = await sw_eval(
            ctx,
            """async () => {
                const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
                return tabs[0] ? tabs[0].id : null;
            }""",
        )
        try:
            await sw_eval(ctx, "async (id) => await chrome.tabs.sendMessage(id, {type:'LMT_PING'})", tab_id)
        except Exception:
            await sw_eval(
                ctx,
                """async (id) => {
                    await chrome.scripting.insertCSS({ target: { tabId: id }, files: ['content.css'] });
                    await chrome.scripting.executeScript({ target: { tabId: id }, files: ['content.js'] });
                }""",
                tab_id,
            )
            await page.wait_for_timeout(400)

        await sw_eval(ctx, "async (id) => await chrome.tabs.sendMessage(id, {type:'LMT_START'})", tab_id)
        deadline = time.time() + 150
        last_done = -1
        last_change = time.time()
        stable = 0
        while time.time() < deadline:
            try:
                state = await sw_eval(
                    ctx,
                    "async (id) => { const r = await chrome.tabs.sendMessage(id, {type:'LMT_STATE'}); return r.state; }",
                    tab_id,
                )
            except Exception:
                state = {}
            done = int(state.get("done") or 0)
            total = int(state.get("total") or 0)
            if done != last_done:
                last_done = done
                last_change = time.time()
            if total and done >= total and not state.get("busy"):
                stable += 1
                if stable >= 2:
                    break
            else:
                stable = 0
            if time.time() - last_change > 35:
                break
            await asyncio.sleep(2)
        await page.wait_for_timeout(4000)
        await shot(page, f"{SHOT_PREFIX}-after.png")

        try:
            await sw_eval(ctx, "async (id) => await chrome.tabs.sendMessage(id, {type:'LMT_TOGGLE'})", tab_id)
        except Exception:
            pass

        if WITH_OPTIONS:
            await sw_eval(
                ctx,
                "async () => await chrome.storage.local.set({targetLang:'zh-CN'})",
            )
            opt = await ctx.new_page()
            await opt.set_viewport_size({"width": 1100, "height": 1400})
            await opt.goto(f"chrome-extension://{EXT_ID}/options.html")
            await opt.wait_for_timeout(900)
            await opt.screenshot(path=os.path.join(OUT_DIR, "options.png"), full_page=True)
            print(f"[i] 截图 {os.path.join(OUT_DIR, 'options.png')}")

        await ctx.close()


asyncio.run(main())
