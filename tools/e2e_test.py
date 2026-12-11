r"""
端到端回归测试：加载扩展 → 打开亚马逊商品页 → 整页翻译 → 校验 → 还原 → 比对原文。

运行（在项目根目录）：
    python tools/e2e_test.py
"""

import asyncio
import base64
import os
import tempfile
import time

from playwright.async_api import async_playwright

EXT_PATH = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TARGET_URL = "https://www.amazon.co.uk/dp/B0DN6C9P5T?th=1"
SHOT_DIR = os.path.join(tempfile.gettempdir(), "lmt-shots")
MAX_WAIT_SECONDS = 480
EXT_ID = ""


async def screenshot(page, name):
    """绕过 Playwright 的字体等待，直接用 CDP 截图。"""
    path = os.path.join(SHOT_DIR, name)
    try:
        cdp = await page.context.new_cdp_session(page)
        data = await cdp.send("Page.captureScreenshot", {"format": "png"})
        with open(path, "wb") as f:
            f.write(base64.b64decode(data["data"]))
        await cdp.detach()
        print(f"[i] 截图 {path}")
    except Exception as e:
        print(f"[!] 截图失败 {name}: {e}")


async def get_worker(ctx):
    # 页面自身也可能注册 Service Worker（亚马逊就有），必须按扩展 id 过滤
    prefix = f"chrome-extension://{EXT_ID}/"
    workers = [w for w in ctx.service_workers if w.url.startswith(prefix)]
    if workers:
        return workers[-1]
    deadline = time.time() + 20
    while time.time() < deadline:
        worker = await ctx.wait_for_event("serviceworker", timeout=10000)
        if worker.url.startswith(prefix):
            return worker
    raise RuntimeError("没有找到扩展的后台 Service Worker")


async def wake_service_worker(ctx):
    """打开扩展页面发一条消息，把被回收的 MV3 后台唤醒。"""
    if not EXT_ID:
        return
    try:
        page = await ctx.new_page()
        await page.goto(f"chrome-extension://{EXT_ID}/options.html", timeout=15000)
        await page.evaluate(
            """() => {
                try {
                    chrome.runtime.sendMessage({ type: 'LMT_KEEPALIVE' }, () => void chrome.runtime.lastError);
                } catch (e) { /* ignore */ }
            }"""
        )
        await page.close()
        await asyncio.sleep(1)
    except Exception as e:
        print(f"[!] 唤醒后台失败：{e}")


async def sw_eval(ctx, script, arg=None):
    """MV3 后台可能被回收，句柄失效时唤醒后重试。"""
    last_error = None
    for _ in range(4):
        try:
            worker = await get_worker(ctx)
            if arg is None:
                return await worker.evaluate(script)
            return await worker.evaluate(script, arg)
        except Exception as e:
            last_error = e
            text = str(e).lower()
            if "closed" in text or "target" in text or "chrome is not defined" in text:
                await wake_service_worker(ctx)
                continue
            raise
    raise RuntimeError(f"扩展后台不可用：{last_error}")


async def main():
    global EXT_ID
    os.makedirs(SHOT_DIR, exist_ok=True)
    profile = tempfile.mkdtemp(prefix="lmt-profile-")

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
        ext_id = worker.url.split("/")[2]
        EXT_ID = ext_id
        print(f"[i] 扩展已加载，id = {ext_id}")

        test_model = os.environ.get("LMT_TEST_MODEL", "hy-mt3-1.8b")
        test_concurrency = int(os.environ.get("LMT_TEST_CONCURRENCY", "8"))
        await sw_eval(
            ctx,
            """async (s) => await chrome.storage.local.set({
                model: s.model,
                concurrency: s.concurrency,
                targetLang: 'zh-CN',
                timeoutSec: 180
            })""",
            {"model": test_model, "concurrency": test_concurrency},
        )
        print(f"[i] 测试模型：{test_model}，插件并发：{test_concurrency}")

        page = ctx.pages[0] if ctx.pages else await ctx.new_page()
        print(f"[i] 打开 {TARGET_URL}")
        await page.goto(TARGET_URL, wait_until="domcontentloaded", timeout=90000)
        await page.wait_for_timeout(2500)
        print(f"[i] 页面标题：{await page.title()}")

        for sel in ["#sp-cc-accept", "#accept-all", "button:has-text('Accept All')", "input[name='accept']", "button:has-text('Continue shopping')"]:
            try:
                loc = page.locator(sel).first
                if await loc.count() and await loc.is_visible():
                    await loc.click()
                    await page.wait_for_timeout(800)
                    print(f"[i] 已处理 Cookie 弹窗：{sel}")
                    break
            except Exception:
                pass

        original = await page.evaluate(
            "() => { const el = document.querySelector('#productTitle'); return el ? el.innerText.trim() : ''; }"
        )
        original_ph = await page.evaluate(
            "() => (document.querySelector('#twotabsearchtextbox') || {}).placeholder || ''"
        )
        print(f"[i] 原始标题：{original[:90]}")
        print(f"[i] 原始搜索框占位符：{original_ph}")
        if not original:
            await screenshot(page, "00-page-unexpected.png")
            raise SystemExit("[x] 没取到商品标题，页面可能被拦截或结构变了")

        await page.bring_to_front()
        await screenshot(page, "01-before.png")

        tab_id = await sw_eval(
            ctx,
            """async () => {
                const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
                return tabs[0] ? tabs[0].id : null;
            }""",
        )
        print(f"[i] 目标标签页 id = {tab_id}")

        try:
            await sw_eval(
                ctx,
                """async (id) => {
                    return await chrome.tabs.sendMessage(id, { type: 'LMT_PING' });
                }""",
                tab_id,
            )
        except Exception:
            print("[i] 内容脚本未注入，手动注入")
            await sw_eval(
                ctx,
                """async (id) => {
                    await chrome.scripting.insertCSS({ target: { tabId: id }, files: ['content.css'] });
                    await chrome.scripting.executeScript({ target: { tabId: id }, files: ['content.js'] });
                }""",
                tab_id,
            )
            await page.wait_for_timeout(300)

        started_at = time.time()
        started = await sw_eval(
            ctx,
            """async (id) => await chrome.tabs.sendMessage(id, { type: 'LMT_START' })""",
            tab_id,
        )
        print(f"[i] 开始翻译：{started}")

        async def read_pill():
            return await page.evaluate(
                """() => {
                    const p = document.getElementById('lmt-ui');
                    if (!p) return null;
                    return { text: (p.textContent || '').trim(), hidden: p.classList.contains('lmt-pill-hide') };
                }"""
            )

        deadline = time.time() + MAX_WAIT_SECONDS
        last_text = None
        final_text = ""
        while time.time() < deadline:
            try:
                pill = await read_pill()
            except Exception as e:
                print(f"[!] 页面已不可读：{e}")
                break
            text = pill["text"] if pill else ""
            if text and text != last_text:
                print(f"[i] 页面进度：{text}")
                last_text = text
            if pill and ("翻译完成" in text or "已停止" in text or "翻译中断" in text):
                final_text = text
                break
            await asyncio.sleep(2)

        print(f"[i] 结束状态：{final_text or last_text}")
        print(f"[i] 整页翻译耗时：{time.time() - started_at:.1f} 秒")

        await page.wait_for_timeout(1200)
        await screenshot(page, "02-after.png")

        sample = await page.evaluate(
            """() => {
                const pick = (sel) => { const el = document.querySelector(sel); return el ? el.innerText.trim() : null; };
                return {
                    title: pick('#productTitle'),
                    price: pick('#corePrice_feature_div') || pick('.a-price .a-offscreen'),
                    bullet: pick('#feature-bullets li'),
                    addToCart: pick('#add-to-cart-button'),
                    addToCartValue: (document.querySelector('#add-to-cart-button') || {}).value || null,
                    searchPlaceholder: (document.querySelector('#twotabsearchtextbox') || {}).placeholder || null,
                    chineseRatio: (() => {
                        const text = document.body.innerText.slice(0, 30000);
                        const han = (text.match(/[\\u4e00-\\u9fff]/g) || []).length;
                        return text.length ? +(han / text.length).toFixed(3) : 0;
                    })()
                };
            }"""
        )
        print("[i] 翻译后取样：")
        for k, v in sample.items():
            print(f"    {k}: {v}")

        has_chinese = bool(sample.get("title") and any("\u4e00" <= ch <= "\u9fff" for ch in sample["title"]))
        print(f"[✓] 标题已中文化：{has_chinese}")

        await sw_eval(
            ctx,
            """async (id) => await chrome.tabs.sendMessage(id, { type: 'LMT_RESTORE' })""",
            tab_id,
        )
        await page.wait_for_timeout(1000)
        restored = await page.evaluate(
            "() => { const el = document.querySelector('#productTitle'); return el ? el.innerText.trim() : ''; }"
        )
        restored_ph = await page.evaluate(
            "() => (document.querySelector('#twotabsearchtextbox') || {}).placeholder || ''"
        )
        await screenshot(page, "03-restored.png")
        print(f"[i] 还原后标题：{restored[:90]}")
        print(f"[i] 还原后占位符：{restored_ph}")
        ok_restore = restored == original and restored_ph == original_ph
        print(f"[{'✓' if ok_restore else 'x'}] 原文精确还原：{ok_restore}")

        # 顺带截取设置页与弹窗，检查排版
        try:
            opt = await ctx.new_page()
            await opt.set_viewport_size({"width": 900, "height": 1100})
            await opt.goto(f"chrome-extension://{ext_id}/options.html")
            await opt.wait_for_timeout(900)
            await screenshot(opt, "04-options.png")
            await opt.close()

            pop = await ctx.new_page()
            await pop.set_viewport_size({"width": 340, "height": 560})
            await pop.goto(f"chrome-extension://{ext_id}/popup.html")
            await pop.wait_for_timeout(1500)
            await screenshot(pop, "05-popup.png")
            await pop.close()
        except Exception as e:
            print(f"[!] 界面截图失败：{e}")

        try:
            final_state = await sw_eval(
                ctx,
                """async (id) => {
                    try {
                        const r = await chrome.tabs.sendMessage(id, { type: 'LMT_STATE' });
                        return r.state;
                    } catch (e) {
                        return { error: String(e) };
                    }
                }""",
                tab_id,
            )
        except Exception as e:
            final_state = {"error": str(e)}
        print(f"[i] 最终状态：{final_state}")
        print(f"[i] 截图目录：{SHOT_DIR}")

        await ctx.close()

        if not has_chinese or not ok_restore:
            raise SystemExit(1)


if __name__ == "__main__":
    asyncio.run(main())
