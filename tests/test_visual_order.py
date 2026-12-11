import asyncio
from pathlib import Path
from playwright.async_api import async_playwright
import re,base64

async def main():
    code=(Path(__file__).resolve().parents[1]/'extract.js').read_text().replace('export function ','function ')
    # 120 visible paragraphs, 8 fake hidden elements, shuffled DOM, with CSS visual order.
    order=list(range(120));order=order[:12]+order[12:][::-1]
    body='<style>.hidden-text{height:0!important;overflow:hidden!important;opacity:0!important;position:absolute!important;left:-9999px!important;font-size:0!important}</style><h1>Chapter</h1><div id="content" style="display:flex;flex-direction:column">'
    for n in order:
        body+=f'<p style="order:{1000+n}">Visible paragraph {n:03d}.</p>'
        if n<8:body+=f'<p class="hidden-text" style="order:{1120+n}">HIDDEN JUNK {n}</p>'
    body+='</div><div class="read_nav"><a href="/previous" rel="next">上一章</a><a href="/next" rel="next">下一页</a></div>'
    # valid local data URI; the image is already rendered in the browser.
    png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jT6sAAAAASUVORK5CYII='
    async with async_playwright() as p:
        browser=await p.chromium.launch(executable_path='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless=True)
        page=await browser.new_page()
        await page.route('https://example.test/**',lambda r:r.fulfill(body=body, content_type='text/html; charset=utf-8'))
        await page.goto('https://example.test/chapter')
        await page.add_script_tag(content=code)
        r=await page.evaluate("inspectPage({content:'#content'})")
        assert not r.get('error'),r
        assert re.findall(r'Visible paragraph (\d+)',r['html'])==[f'{n:03d}' for n in range(120)]
        assert 'HIDDEN JUNK' not in r['html']
        assert r['nextPage']['url'].endswith('/next') and r['nextChapter'] is None
        await page.set_content(f'<div id="content"><img src="{png}" width="100" height="100"></div>')
        await page.locator('img').evaluate('(img)=>img.decode()')
        r=await page.evaluate("inspectPage({content:'#content'})")
        assert len(r['images'])==1 and 'miniux-image-0.jpg' in r['html'],r
        assert r['images'][0]['data'].startswith('data:image/jpeg;base64,')
        # A loaded cross-origin image is visible but taints a webpage canvas.
        await page.route('https://pictures.test/**',lambda r:r.fulfill(body=base64.b64decode(png.split(',')[1]),content_type='image/png'))
        await page.set_content('<div id="content"><img src="https://pictures.test/a.png" width="100" height="100"></div>')
        await page.locator('img').evaluate('(img)=>img.decode()')
        r=await page.evaluate("inspectPage({content:'#content'})")
        assert not r.get('error') and len(r['images'])==1,r
        assert r['images'][0]['needsDownload'] and r['images'][0]['source']=='https://pictures.test/a.png',r
        assert 'miniux-image-0.jpg' in r['html']
        await page.set_content(f'<div class="pic-img"><img src="{png}" width="100" height="100"></div><ul id="all-chapters-raw"><li><a href="/ch/1">第一卷 第一章</a></li></ul>')
        await page.locator('img').evaluate('(img)=>img.decode()')
        r=await page.evaluate("inspectPage({directory:true})")
        assert r['cover']['data'].startswith('data:image/jpeg;base64,')
        await page.set_content('<div id="content"><p>One sentence with a line break.<br>Another sentence, long enough.</p></div>')
        r=await page.evaluate("inspectPage({content:'#content'})")
        assert '<br/>' in r['html']
        await browser.close()
    print('Visual order 120/120, hidden 8/8, navigation labels, cover, illustration, line breaks passed.')
asyncio.run(main())
