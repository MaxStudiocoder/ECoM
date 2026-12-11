import asyncio
from pathlib import Path
from playwright.async_api import async_playwright
root=Path(__file__).resolve().parents[1]
async def main():
    async with async_playwright() as p:
        browser=await p.chromium.launch(executable_path='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless=True)
        page=await browser.new_page(viewport={'width':1100,'height':850})
        await page.add_init_script("""window.chrome=window.chrome||{}; chrome.tabs={get:async()=>({url:'https://example.test/book',status:'complete'})};""")
        async def serve(route):
            if route.request.url=='https://ui.test/icons/icon-128.png':
                await route.fulfill(body=(root/'icons/icon-128.png').read_bytes(),content_type='image/png')
                return
            name=route.request.url.split('/')[-1].split('?')[0] or 'index.html'
            f=root/name
            if f.is_file():
                await route.fulfill(body=f.read_text(),content_type='text/javascript' if f.suffix=='.js' else 'text/html')
            else: await route.fulfill(status=404,body='')
        await page.route('https://ui.test/**',serve)
        await page.goto('https://ui.test/index.html?tab=1')
        await page.wait_for_function("document.querySelector('#professional-toggle').onclick !== null")
        await page.wait_for_function("document.querySelector('.brand-mark img')?.naturalWidth === 128")
        assert not await page.locator('#advanced').is_visible()
        assert await page.locator('#inspect').is_visible() and await page.locator('#start').is_visible()
        await page.locator('#professional-toggle').click()
        assert await page.locator('#advanced').is_visible()
        assert await page.locator('#toc').is_visible()
        assert await page.locator('#debug-save').is_visible()
        await page.locator('#toc').fill('.test')
        await page.locator('#professional-toggle').click()
        assert not await page.locator('#advanced').is_visible()
        assert await page.locator('#toc').input_value()==''
        assert await page.locator('#mode').input_value()=='directory'
        await page.locator('#professional-toggle').click()
        assert await page.locator('#advanced').is_visible()
        await page.locator('#professional-toggle').click()
        await page.emulate_media(color_scheme='dark')
        assert not await page.locator('#advanced').is_visible()
        await browser.close()
        print('Professional UI: default hidden, toggle, reset overrides, dark theme passed.')
asyncio.run(main())
