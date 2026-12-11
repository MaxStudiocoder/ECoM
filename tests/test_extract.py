import asyncio,json
from pathlib import Path
from playwright.async_api import async_playwright

async def main():
    script=(Path(__file__).resolve().parents[1]/'extract.js').read_text().replace('export function ','function ')
    async with async_playwright() as p:
        browser=await p.chromium.launch(executable_path='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless=True)
        page=await browser.new_page()
        await page.route('https://example.test/**',lambda route:route.fulfill(body='<title>fixture</title><div id="chapterlist">'+''.join(f'<a href="/ch/{i}">Chapter {i}</a>' for i in [3,1,2,*range(4,16)])+'</div>'))
        await page.goto('https://example.test/index')
        await page.add_script_tag(content=script)
        r=await page.evaluate("inspectPage({directory:true})")
        assert len(r['chapters'])==15 and r['chapters'][0]['title']=='Chapter 3'
        # Full TOC hidden for volume folding, with duplicate generated links and
        # a separate 12-link recent widget. Preserve source order, not URL IDs.
        order=[3,1,2,*range(4,383)]
        links=''.join(f'<li><a href="/ch/{i}">Volume chapter {i}</a></li>' for i in order)
        latest=''.join(f'<a href="/ch/{i}">Latest {i}</a>' for i in range(382,370,-1))
        await page.set_content('<div class="chapter-list">'+latest+'</div><div id="all-chapters-wrap"><ul id="all-chapters-raw" style="display:none">'+links+'</ul><div id="all-chapters-grouped">'+links+'</div></div>')
        r=await page.evaluate("inspectPage({directory:true})")
        assert len(r['chapters'])==382 and r['chapters'][0]['url'].endswith('/ch/3') and r['chapters'][1]['url'].endswith('/ch/1')
        r=await page.evaluate("inspectPage({directory:true,toc:'#all-chapters-raw'})")
        assert len(r['chapters'])==382
        cards=''.join(f'<li><a href="/novel/2600/vol_{i}.html">示例书 {i}</a></li>' for i in range(16,0,-1))
        await page.set_content('<meta property="og:novel:read_url" content="/novel/2600/catalog"><h1>示例书</h1><a href="/novel/2600/catalog">小说目录</a><ol class="volchapters">'+cards+'</ol>')
        r=await page.evaluate("inspectPage({directory:true})")
        assert r['kind']=='directory-entry' and r['directoryUrl']=='https://example.test/novel/2600/catalog' and not r.get('chapters')
        await page.set_content('<h1>示例书</h1><a href="/catalog">完整目录</a>')
        r=await page.evaluate("inspectPage({directory:true})")
        assert r['directoryUrl']=='https://example.test/catalog'
        await page.set_content('<meta property="og:novel:read_url" content="https://elsewhere.test/catalog"><a href="https://elsewhere.test/catalog">小说目录</a>')
        assert (await page.evaluate("inspectPage({directory:true})")).get('error')
        await page.set_content('<a href="/catalog">小说目录</a><h2>正在进行安全验证</h2>')
        assert (await page.evaluate("inspectPage({directory:true})"))['kind']=='verification'
        # Nuxt-style UI: volume read buttons without href and a native download button.
        await page.set_content('<main><h1>示例书</h1><button aria-label="下载">下载</button>'+''.join(f'<div>第 {i} 卷<button aria-label="阅读 EPUB">阅读</button></div>' for i in range(1,17))+'</main>')
        r=await page.evaluate("inspectPage({directory:true})")
        assert r['kind']=='native-epub' and r['epubReaders']==16 and r['hasDownload'] and not r.get('chapters')
        await page.set_content('<main><button aria-label="阅读 EPUB" hidden>阅读</button><div id="chapterlist"><a href="/ch/1">Chapter 1</a></div></main>')
        r=await page.evaluate("inspectPage({directory:true})")
        assert len(r['chapters'])==1 and r.get('kind')!='native-epub'
        # Explicit access prompt is not chapter content.
        await page.set_content('<div id="chapterlist"><a href="/ch/1">Chapter 1</a></div><h2>解锁此网站</h2><button>观看广告即可解锁</button>')
        assert (await page.evaluate("inspectPage({directory:true})"))['kind']=='verification'
        # A fully loaded placeholder is still not a genuine illustration.
        import base64
        svg=base64.b64encode(b'<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="white"/></svg>').decode()
        await page.set_content('<div id="content"><p>普通正文</p><img src="data:image/svg+xml;base64,'+svg+'" data-src="/normal-image.jpg" width="300" height="400"></div>')
        await page.wait_for_function('document.images[0].complete')
        r=await page.evaluate("inspectPage({})")
        assert r['pendingImages']==1 and '占位图' in r['error'] and not r.get('images'),r
        # The browser's normal lazy-loading code replaces the source.
        await page.evaluate("""()=>{const im=document.images[0],c=document.createElement('canvas');c.width=300;c.height=400;c.getContext('2d').fillRect(0,0,300,400);im.removeAttribute('data-src');im.src=c.toDataURL('image/jpeg');}""")
        await page.wait_for_function('document.images[0].complete && document.images[0].naturalWidth===300')
        r=await page.evaluate("inspectPage({})")
        assert len(r['images'])==1 and not r.get('error'),r.get('error')
        # Legacy table TOC: independent volume rows, blank cells, relative URLs.
        sizes=[33,23,22,25,19,19,25,23,23,23,25,33,17,23,22,27]
        numerals=['一','二','三','四','五','六','七','八','九','十','十一','十二','十三','十四','十五','十六']
        groups=[]; ordinal=0
        for volume,count in zip(numerals,sizes):
            rows=[f'<tr><td class="vcss" colspan="4">第{volume}卷</td></tr>']
            for i in range(0,count,4):
                cells=[]
                for j in range(i,min(i+4,count)):
                    ordinal+=1
                    cells.append(f'<td class="ccss"><a href="{200000+ordinal}.htm">第{j+1}话 示例</a></td>')
                rows.append('<tr>'+''.join(cells)+'<td>&nbsp;</td>'*(4-len(cells))+'</tr>')
            groups.extend(rows)
        await page.set_content('<div id="title">示例书</div><div id="headlink"><a href="/book/1.htm">返回书页</a></div><table class="css">'+''.join(groups)+'</table>')
        r=await page.evaluate("inspectPage({directory:true})")
        assert len(r['chapters'])==382 and r['title']=='示例书' and r['directoryStrategy']=='structural-fallback',r.get('error')
        assert r['chapters'][0]['volume']=='第一卷' and r['chapters'][33]['volume']=='第二卷' and r['chapters'][-1]['volume']=='第十六卷'
        assert r['chapters'][0]['url']=='https://example.test/200001.htm'
        r=await page.evaluate("inspectPage({directory:true,toc:'table.css'})")
        assert len(r['chapters'])==382 and r['chapters'][-1]['volume']=='第十六卷'
        # Unknown grid layout, arbitrary classes and slug URLs.
        await page.set_content('<div class="unknown-grid"><h2>Volume 1</h2>'+''.join(f'<div><a href="/fiction/alpha/{slug}">Chapter {i+1}</a></div>' for i,slug in enumerate(['begin','middle','end']))+'<h2>Volume 2</h2><div><a href="/fiction/beta/new">Chapter 4</a></div></div><footer><a href="/about">About</a></footer>')
        r=await page.evaluate("inspectPage({directory:true})")
        assert len(r['chapters'])==4 and r['chapters'][-1]['volume']=='Volume 2'
        # Unrelated site navigation/product links must not become chapters.
        await page.set_content('<div class="products">'+''.join(f'<a href="/product/{i}.htm">Product {i}</a>' for i in range(20))+'</div>')
        r=await page.evaluate("inspectPage({directory:true})")
        assert r.get('error') and not r.get('chapters')
        # Unknown prose container with navigation nearby.
        await page.set_content('<div id="shell"><nav><a href="/home">Home</a></nav><h1>示例章节</h1><div class="arbitrary-prose">'+('<p>这是一段供测试使用的普通文字，用于验证未知结构的正文提取能力。</p>'*10)+'</div></div>')
        r=await page.evaluate("inspectPage({})")
        assert r['contentStrategy']=='structural-fallback' and '普通文字' in r['html'] and 'Home' not in r['html']
        await page.set_content('<ul>'+''.join(f'<li><a href="/product/{i}.htm">Product {i}</a></li>' for i in range(20))+'</ul>')
        assert (await page.evaluate("inspectPage({directory:true})")).get('error')
        await page.set_content('<h1>Chapter 3</h1><div id="content"><p>'+('Body text '*20)+'</p><a href="/ch/1">下一章</a><script>void 0</script></div>')
        r=await page.evaluate("inspectPage({content:'#content',title:'h1'})")
        assert 'Body text' in r['html'] and r['next'].endswith('/ch/1') and '<script>' not in r['html']
        await page.set_content('<h1>Chapter 3</h1><div id="content"><p>'+('First page '*20)+'</p></div><div class="pagination">1/2 <button onclick="document.getElementById(\'content\').innerText=\'Second page text. Second page text. Second page text.\';this.parentNode.innerText=\'2/2\'">下一页</button></div>')
        r=await page.evaluate("inspectPage({content:'#content'})")
        assert r['nextPage']['kind']=='click' and r['pageNumber']==1 and r['pageTotal']==2
        assert await page.evaluate('clickNextPage('+str(r['nextPage']['index'])+')')
        r=await page.evaluate("inspectPage({content:'#content'})")
        assert r['pageNumber']==2 and r['nextPage'] is None and 'Second page' in r['html']
        await page.set_content('<div id="content">'+('Text '*20)+'</div><div class="pagination">1/3 <a href="/ch/3?page=2">下一页</a><a href="/ch/1">下一章</a></div>')
        r=await page.evaluate("inspectPage({content:'#content'})")
        assert r['nextPage']['url'].endswith('?page=2') and r['nextChapter']['url'].endswith('/ch/1')
        await page.set_content('<h1 class="blocked-title">该作品已下架</h1><div id="content">'+('Body text '*20)+'</div>')
        assert '下架' in (await page.evaluate('inspectPage({})'))['error']
        # Regression: localized interstitial from the failed EPUB, with no
        # recognizable Cloudflare IDs, normal site title, and <main> fallback.
        await page.set_content('<title>www.example.test</title><main><h1>www.example.test</h1><h2 id="random">正在进行安全验证</h2><p>本网站使用安全服务防护恶意自动程序。在验证您不是自动程序期间，将显示此页面。</p></main>')
        r=await page.evaluate('inspectPage({})')
        assert r['kind']=='verification' and 'html' not in r and 'images' not in r
        assert (await page.evaluate('inspectPage({directory:true})'))['kind']=='verification'
        await page.set_content('<title>正常章节</title><main><h1>第一章</h1><p>'+('正常正文内容。'*20)+'</p></main>')
        r=await page.evaluate('inspectPage({})')
        assert not r.get('error') and '正常正文内容' in r['html']
        await page.set_content('<title>Just a moment...</title>')
        assert '验证' in (await page.evaluate('inspectPage({})'))['error']
        await browser.close()
        print('DOM checks passed: directory order, content/link, blocked page, security challenge')
asyncio.run(main())
