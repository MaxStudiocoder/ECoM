import asyncio
from pathlib import Path
from playwright.async_api import async_playwright
root=Path(__file__).resolve().parents[1]
async def main():
    async with async_playwright() as p:
        browser=await p.chromium.launch(executable_path='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless=True)
        page=await browser.new_page(viewport={'width':1100,'height':850})
        requests=[]
        async def serve(route):
            if route.request.url=='https://ui.test/icons/icon-128.png':
                await route.fulfill(body=(root/'icons/icon-128.png').read_bytes(),content_type='image/png')
                return
            name=route.request.url.split('/')[-1].split('?')[0]
            if name in ('index.html','preview.js','app.js') or name.endswith('.js') and (root/name).is_file():
                f=root/name
                await route.fulfill(body=f.read_text(),content_type='text/javascript' if f.suffix=='.js' else 'text/html')
            else:
                requests.append(route.request.url)
                await route.abort()
        await page.route('https://**/*',serve)
        await page.add_init_script("""window.chrome=window.chrome||{}; chrome.tabs={get:async()=>({url:'https://example.test/book',status:'complete'})};""")
        await page.goto('https://ui.test/index.html?tab=1')
        await page.evaluate("""async()=>{
          const {createPreview}=await import('/preview.js');
          const c=document.createElement('canvas');c.width=4;c.height=4;
          c.getContext('2d').fillRect(0,0,4,4);
          const jpeg=Uint8Array.from(atob(c.toDataURL('image/jpeg').split(',')[1]),x=>x.charCodeAt(0));
          window.samplePreview=createPreview(document,async s=>s.page.body,async()=>jpeg);
          for(let i=1;i<=4;i++)await samplePreview.add({id:'fixture'},'章节 '+i,{
            file:i+'.html',images:[{name:'local.jpg',byteLength:jpeg.length}],
            body:'<p>正文 '+i+'</p><img src="local.jpg" alt="测试插图"><figcaption>图片说明</figcaption><img src="https://external.test/unsafe.jpg"><script>window.unsafe=true</script><a href="https://external.test/">外部链接</a>'
          });
        }""")
        assert await page.locator('#preview-panel').is_visible()
        assert await page.locator('#preview-count').inner_text()=='1 / 3'
        assert await page.locator('#preview-paper img').count()==1
        assert await page.locator('#preview-paper a').count()==0
        assert await page.locator('#preview-paper script').count()==0
        assert '图片说明' in await page.locator('#preview-paper').inner_text()
        assert not await page.evaluate('!!window.unsafe')
        await page.locator('#preview-next').click()
        await page.wait_for_function("document.querySelector('#preview-paper').textContent.includes('正文 2')")
        await page.locator('#preview-next').click()
        await page.wait_for_function("document.querySelector('#preview-paper').textContent.includes('正文 3')")
        assert await page.locator('#preview-next').is_disabled()
        await page.locator('#preview-prev').click()
        await page.wait_for_function("document.querySelector('#preview-paper').textContent.includes('正文 2')")
        assert not requests, requests
        assert await page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()")=='#2563eb'
        await page.evaluate('samplePreview.reset()')
        assert not await page.locator('#preview-panel').is_visible()
        await browser.close()
        print('Preview UI: three samples, cached images and captions, previous/next, inert content, no external requests, blue theme, reset passed.')
asyncio.run(main())
