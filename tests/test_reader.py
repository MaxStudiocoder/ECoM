import asyncio
from pathlib import Path
from playwright.async_api import async_playwright

async def main():
    code=(Path(__file__).resolve().parents[1]/'reader.js').read_text().replace('export function ','function ')
    async with async_playwright() as p:
        browser=await p.chromium.launch(executable_path='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless=True)
        page=await browser.new_page()
        await page.route('https://example.test/**',lambda r:r.fulfill(body='<title>Reader fixture</title><div id="reader"></div>'))
        await page.goto('https://example.test/reader')
        await page.add_script_tag(content=code)
        await page.set_content('''<div id="reader"><h2>第一章</h2><p>这是第一段测试正文，包含普通可读文本和段落。</p><p hidden>不应该保存的隐藏文字</p></div><button onclick="document.querySelector('#reader p').textContent='这是第二页测试正文，包含不同的普通阅读文字。';this.disabled=true">下一页</button>''')
        r=await page.evaluate('inspectReader()')
        assert '第一段测试正文' in r['html'] and '隐藏文字' not in r['html'] and r['next']=='下一页',r
        assert (await page.evaluate("inspectReader({action:'next',expected:'下一页'})"))['clicked']
        r=await page.evaluate('inspectReader()')
        assert '第二页测试正文' in r['html'] and r['next'] is None
        await page.set_content('<iframe style="width:600px;height:400px" srcdoc="<h2>章节</h2><p>这是同源阅读框架中的正常可见正文内容。</p><p style=display:none>隐藏内容</p>"></iframe>')
        await page.wait_for_timeout(200)
        r=await page.evaluate('inspectReader()')
        assert '同源阅读框架' in r['html'] and '隐藏内容' not in r['html'],r
        await page.set_content('<div id="host"></div>')
        await page.evaluate("""document.querySelector('#host').attachShadow({mode:'open'}).innerHTML='<article><p>这是开放 Shadow DOM 阅读器中的正常测试正文。</p></article>'""")
        r=await page.evaluate('inspectReader()')
        assert 'Shadow DOM' in r['html'],r
        await page.set_content('<article><p>这只是普通书籍详情页的简介，不能把它当作阅读器内容。</p></article><button aria-label="阅读 EPUB">阅读</button>')
        assert (await page.evaluate('inspectReader()')).get('error')
        await page.set_content('<div id="reader"><p>这是一段正常文字，但页面现在需要验证才能继续。</p></div><h2>正在进行安全验证</h2><button>下一页</button>')
        assert (await page.evaluate('inspectReader()')).get('error')
        assert (await page.evaluate("inspectReader({action:'next',expected:'下一页'})")).get('error')
        await page.set_content('<div id="manga"></div><aside id="ads"></aside>')
        await page.evaluate("""() => {
          function add(parent,w,h,color){
            const c=document.createElement('canvas');c.width=w;c.height=h;
            const ctx=c.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,w,h);
            const img=document.createElement('img');img.src=c.toDataURL();img.style.display='block';img.style.width='240px';img.style.height='auto';parent.append(img);
          }
          const root=document.querySelector('#manga');
          root.insertAdjacentHTML('beforeend','<h2>漫画第一话</h2>');
          add(root,600,800,'red');root.insertAdjacentHTML('beforeend','<p>旁白与图注</p>');add(root,600,3200,'blue');
          add(document.querySelector('#ads'),600,800,'green');
        }""")
        await page.wait_for_function("Array.from(document.images).every(i=>i.complete&&i.naturalWidth)")
        r=await page.evaluate("inspectReader()")
        assert len(r['images'])==2 and r['html'].count('<img ')==2 and all(x['data'].startswith('data:image/jpeg;base64,') for x in r['images']),r.get('error')
        assert r['mediaKind']=='comic' and '旁白与图注' in r['html'] and '漫画第一话' in r['html']
        assert r['html'].index('miniux-image-0.jpg')<r['html'].index('旁白与图注')<r['html'].index('miniux-image-1.jpg')
        assert r['images'][0]['token']=='miniux-image-0.jpg' and r['images'][1]['token']=='miniux-image-1.jpg'
        await page.set_content('<article><h1>漫画详情</h1><img width="300" height="400" alt="封面"></article>')
        assert (await page.evaluate("inspectReader({comic:true})")).get('error')
        print('Comic DOM: image order, tall strip, sidebar exclusion, detail guard passed.')
        await browser.close()
        print('Reader DOM: normal next, same-origin iframe, open Shadow DOM, hidden text exclusion, detail-page and access guard passed.')
asyncio.run(main())
