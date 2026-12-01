from playwright.sync_api import sync_playwright
from pathlib import Path
OUT=Path('/home/ubuntu/orangepos/manual_build/screenshots')
OUT.mkdir(parents=True,exist_ok=True)
with sync_playwright() as p:
    b=p.chromium.connect_over_cdp('http://127.0.0.1:9222')
    ctx=b.contexts[0]
    page=ctx.pages[0]
    page.set_viewport_size({'width':1920,'height':1080})
    page.goto('http://127.0.0.1:8081/',wait_until='networkidle',timeout=120000)
    page.wait_for_timeout(4000)
    page.screenshot(path=str(OUT/'01-license-activation.png'))
    print('AUTH:',page.locator('body').inner_text()[:300])
    page.get_by_label('今日授權碼').fill('5635')
    page.get_by_role('button',name='啟用 POS').click()
    page.wait_for_timeout(2500)
    print('AFTER ACTIVATION:',page.locator('body').inner_text()[:1200])
    page.screenshot(path=str(OUT/'02-first-employee.png'))
    page.get_by_placeholder('請輸入姓名').fill('示範員工')
    page.get_by_role('button',name='建立並登入').click()
    page.wait_for_timeout(5000)
    print('CASHIER:',page.locator('body').inner_text()[:3500])
    page.screenshot(path=str(OUT/'03-cashier-empty.png'))
    b.close()
