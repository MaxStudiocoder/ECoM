import asyncio, base64, json, subprocess, tempfile
from pathlib import Path
from playwright.async_api import async_playwright

# Chrome-generated archive from a normal rendered page with 15 cross-origin
# images and one unrelated resource. No remote network access is involved.
async def main():
    png=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jT6sAAAAASUVORK5CYII=')
    urls=[f'https://pictures.test/{122012+i}.png' for i in range(15)]
    body='<div id="content">'+''.join(f'<img src="{u}" width="100" height="100">' for u in urls)+'</div><img src="https://pictures.test/unrelated.png">'
    async with async_playwright() as p:
        browser=await p.chromium.launch(executable_path='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless=True)
        page=await browser.new_page()
        requests=[]
        await page.route('https://example.test/**',lambda r:r.fulfill(body=body,content_type='text/html; charset=utf-8'))
        async def picture(r):
            requests.append(r.request.url)
            await r.fulfill(body=png,content_type='image/png')
        await page.route('https://pictures.test/**',picture)
        await page.goto('https://example.test/chapter')
        await page.locator('img').evaluate_all('(images)=>Promise.all(images.map(i=>i.decode()))')
        before=len(requests)
        cdp=await page.context.new_cdp_session(page)
        data=(await cdp.send('Page.captureSnapshot',{'format':'mhtml'}))['data']
        assert len(requests)==before
        await browser.close()
    root=Path(__file__).resolve().parents[1]
    with tempfile.TemporaryDirectory() as tmp:
        path=Path(tmp)/'fixture.mhtml';path.write_text(data)
        script="""import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {archiveImages} from './mhtml.js';
const images=archiveImages(await readFile(process.argv[1],'utf8'),JSON.parse(process.argv[2]));
assert.equal(images.size,15);for(const b of images.values())assert.ok(b.size>0);"""
        subprocess.run(['node','--input-type=module','-e',script,str(path),json.dumps(urls)],cwd=root,check=True)
    print('Real Chrome MHTML snapshot: all 15 cross-origin images parsed, no additional image requests.')
asyncio.run(main())
