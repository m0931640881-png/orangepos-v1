from playwright.sync_api import sync_playwright
from pathlib import Path
OUT=Path('/home/ubuntu/orangepos/manual_build/screenshots')
with sync_playwright() as p:
 b=p.chromium.connect_over_cdp('http://127.0.0.1:9222'); page=b.contexts[0].pages[0]; page.set_viewport_size({'width':1920,'height':1080})
 def shot(n): page.wait_for_timeout(500); page.screenshot(path=str(OUT/n)); print('SAVED',n)
 def click_text(txt): page.get_by_text(txt,exact=True).last.click(force=True,timeout=10000); page.wait_for_timeout(300)
 def close_modal(): click_text('×')
 # Currently the product-add form is open.
 inp=page.locator('input:visible')
 print('PRODUCT FORM INPUTS',inp.evaluate_all('(xs)=>xs.map(x=>({ph:x.placeholder,val:x.value}))'))
 inp.nth(0).fill('示範新品')
 inp.nth(1).fill('120')
 inp.nth(2).fill('操作手冊範例')
 click_text('示範分類')
 click_text('儲存')
 page.wait_for_timeout(800)
 print('PRODUCT SAVED',page.locator('body').inner_text()[-600:]); shot('10-product-created.png')
 close_modal()
 page.get_by_role('button',name='客製管理').click(force=True,timeout=10000)
 print('MODIFIER LIST',page.locator('body').inner_text()[-1800:]); shot('11-modifier-list.png')
 click_text('＋ 新增客製群組')
 print('MODIFIER FORM INPUTS',page.locator('input:visible').evaluate_all('(xs)=>xs.map(x=>({ph:x.placeholder,val:x.value}))'), 'textarea',page.locator('textarea:visible').count())
 print('MODIFIER FORM TOP',page.locator('body').inner_text()[-1400:]); shot('12-modifier-add-form-top.png')
 page.locator('input:visible').last.fill('示範口味')
 page.locator('textarea:visible').last.fill('原味:0\n微辣:0\n加辣:10')
 # Capture the filled choices before assignment selection.
 shot('13-modifier-options-entered.png')
 # Select the newly created category in the assignment chooser.
 click_text('示範分類 · 1')
 page.wait_for_timeout(400)
 print('ASSIGNMENT TEXT',page.locator('body').inner_text()[-800:]); shot('14-modifier-assignment-by-category.png')
 # Select the demo product only, using its accessible checkbox label.
 checkbox=page.get_by_role('checkbox',name='套用客製化至 示範新品')
 print('ASSIGNMENT CHECKBOX',checkbox.count())
 checkbox.click(force=True)
 shot('15-modifier-assignment-selected.png')
 # Save the modifier group.
 click_text('儲存')
 print('MODIFIER SAVED',page.locator('body').inner_text()[-1200:]); shot('16-modifier-created.png')
 b.close()
