// Executed in the visible reading tab; never clicks a security challenge.
export function inspectPage(options) {
  const clean = s => (s || '').trim();
  const text = clean(document.body?.innerText);
  const title = clean(document.title);
  const result = {url: location.href, title, language: document.documentElement.lang || 'und'};
  // Extract only what the normal rendered page displays, without changing its
  // styles, executing hidden site functions or defeating access controls.
  function visible(e){
    if(!e||!e.getClientRects().length)return false;
    for(let n=e;n&&n.nodeType===1;n=n.parentElement){
      const style=getComputedStyle(n), rect=n.getBoundingClientRect();
      if(n.hidden||n.getAttribute('aria-hidden')==='true'||style.display==='none'||
         style.visibility==='hidden'||style.visibility==='collapse'||Number(style.opacity)===0||
         style.contentVisibility==='hidden'||(style.overflow==='hidden'&&(rect.height<1||rect.width<1)))return false;
    }
    const rect=e.getBoundingClientRect();
    return ((rect.width>0&&rect.height>0)||e.tagName==='BR')&&rect.right>0;
  }
  function pendingImage(img){
    const source=img.currentSrc||img.src||'';
    const lazy=['data-src','data-original','data-lazy-src','data-echo'].map(k=>img.getAttribute(k)).find(v=>v&&v.trim());
    const placeholder=/(?:^|[\/_\-.])(?:loading|placeholder|spinner|lazyload|loadimg|blank|spacer)(?:[\/_\-.?]|$)/i.test(source);
    const lazyPending=lazy&&(/^data:image/i.test(source)||img.naturalWidth<=16||img.naturalHeight<=16);
    if(placeholder||lazyPending||!img.complete||!img.naturalWidth||!img.naturalHeight){
      img.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
      return true;
    }
    return false;
  }
  function captureImage(img){
    if(pendingImage(img))return {error:'图片尚未加载或仍为占位图',source:img.currentSrc||img.src};
    try{
      const scale=Math.min(1,Math.sqrt(16000000/(img.naturalWidth*img.naturalHeight)),16000/img.naturalWidth,16000/img.naturalHeight);
      const canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
      const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(img,0,0,canvas.width,canvas.height);
      const data=canvas.toDataURL('image/jpeg',0.92);
      if(!data.startsWith('data:image/jpeg;base64,'))throw Error('invalid image');
      return {data,source:img.currentSrc||img.src,alt:img.alt||''};
    }catch{
      const source=img.currentSrc||img.src;
      // Only an image already loaded and visible in the ordinary reading page
      // may be offered for an explicitly authorized extension-origin fetch.
      if(/^https?:\/\//i.test(source))return {source,alt:img.alt||'',needsDownload:true};
      return {error:'图片无法读取（跨域或浏览器限制）',source};
    }
  }
  const blocked = [...document.querySelectorAll('.blocked-title')].filter(visible).map(e => clean(e.innerText)).filter(Boolean).join(' ');
  // Security interstitials can be localized and use random element IDs.
  // Never treat their main/section element as chapter content.
  const challengeHeading=/^(?:正在进行安全验证|正在進行安全驗證|安全验证|安全驗證|正在验证您是否为真人|正在驗證您是否為真人|verify (?:that )?you are human|checking your browser|just a moment[.。…]*|attention required[!！]?)$/i;
  const challengeText=/(?:本网站使用安全服务防护恶意自动程序|本網站使用安全服務防護惡意自動程式|在验证您不是自动程序期间|在驗證您不是自動程式期間|checking if the site connection is secure|verifying you are human|needs to review the security of your connection|security service to protect against malicious bots)/i;
  const challengeDOM=document.querySelector('#challenge-form, #cf-challenge-running, #cf-challenge-stage, iframe[src*="challenges.cloudflare.com"], [data-sitekey]');
  const challengeTitle=/just a moment|attention required|verify you are human|checking your browser|正在进行安全验证|正在進行安全驗證/i.test(title);
  const headingChallenge=[...document.querySelectorAll('h1,h2,h3,[role="heading"]')].some(e=>visible(e)&&challengeHeading.test(clean(e.innerText)));
  const unlockPrompt=[...document.querySelectorAll('button,[role="button"],h1,h2,h3,[role="heading"]')].some(e=>visible(e)&&/^(?:解锁此网站|观看广告即可解锁|觀看廣告即可解鎖|unlock this site|watch an ad to unlock)[\s▶]*$/i.test(clean(e.innerText||e.getAttribute('aria-label'))));
  if(unlockPrompt)return {...result,kind:'verification',error:'网站要求先解锁页面'};
  if(challengeTitle||challengeDOM||headingChallenge||challengeText.test(text))
    return {...result,kind:'verification',error:'需要人工完成网站安全验证'};
  if (/下架|已删除|已刪除|不可阅读|无法阅读|停止提供|not available|removed/i.test(blocked)||/书籍已下架|書籍已下架/.test(title))
    return {...result,error:'网页提示：'+blocked.slice(0,200)};
  if (document.querySelector('input[type="password"]') || /^(?:请先登录|請先登入|login required)/i.test(text))
    return {...result,error:'页面需要登录或身份确认'};
  if ([...document.querySelectorAll('meta[name="robots" i]')].some(m=>/\bnoarchive\b/i.test(m.content)))
    return {...result,error:'网站声明禁止归档'};
  if (document.documentElement.outerHTML.match(/["']isAccessibleForFree["']\s*:\s*(?:false\b|["']false["'])/i))
    return {...result,error:'页面标明需要访问权限'};
  if(document.readyState==='loading'||!document.body)return {...result,error:'HTML 尚未就绪'};
  const absolute = href => {try {const u = new URL(href,document.baseURI);if(!/^https?:$/.test(u.protocol))return '';return u.href;}catch{return '';}};
  const normalized = href => {const u=absolute(href);return u ? u.split('#')[0] : '';};
  const sameOrigin = u=>u && new URL(u).origin===location.origin;
  const current=normalized(location.href);
  const nav = /^(目录|目錄|返回|首页|首頁|上一[章节頁页]|下一[章节頁页]|上一章|下一章|next|previous|home|back)$/i;
  if(options.directory){
    // A book may already be supplied as EPUB instead of HTML chapters.
    // Detect ordinary rendered controls, not serialized state or private URLs.
    if(!options.toc){
      const buttons=[...document.querySelectorAll('button,[role="button"],a[href]')].filter(e=>visible(e)&&!e.disabled&&e.getAttribute('aria-disabled')!=='true'&&!e.closest('nav,header,footer,aside'));
      const label=e=>clean(e.getAttribute('aria-label')||e.innerText||e.title);
      const readerButtons=buttons.filter(e=>/^(?:阅读|閱讀|read|open)\s*epub$/i.test(label(e)));
      const downloadButtons=buttons.filter(e=>/^(?:下载|下載|download)(?:\s*epub)?$/i.test(label(e)));
      const volumes=readerButtons.map((button,index)=>{
        let title='';
        for(let e=button.parentElement;e&&e!==document.body;e=e.parentElement){
          const found=[...new Set((e.innerText||'').match(/第\s*[0-9〇零一二两兩三四五六七八九十百]+\s*[卷冊册]/g)||[])];
          if(found.length===1){title=found[0].replace(/\s+/g,'');break;}
          if(found.length>1)break;
        }
        return {index,title:title||'阅读入口 '+(index+1)};
      });
      if(options.openNative){
        const chosen=options.openNative,actual=volumes[chosen.index],button=readerButtons[chosen.index];
        if(!actual||actual.title!==chosen.title||readerButtons.length!==chosen.count)return {...result,error:'分卷入口已变化，请重新识别'};
        button.scrollIntoView({block:'center'});
        button.click();
        return {...result,kind:'native-opened'};
      }
      if(readerButtons.length)return {...result,kind:'native-epub',epubReaders:readerButtons.length,volumes,hasDownload:downloadButtons.length>0,
        title:clean(document.querySelector('h1')?.innerText)||title};
    }
    // Recognize book detail pages before treating volume cards as chapters.
    const isDirectoryLabel=s=>/^(?:(?:返回|回到|回|小说|小說|章节|章節|全书|全書|完整|全部|本书|本書|阅读|閱讀|作品|书籍|書籍)\s*)?(?:目录|目錄|章[節节]列表|table of contents|contents|chapter list|catalogue?|toc)$/i.test(s);
    const directoryLinks=[...document.querySelectorAll('a[href]')].filter(a=>visible(a)&&isDirectoryLabel(clean(a.innerText||a.textContent||a.title))).map(a=>normalized(a.getAttribute('href'))).filter(u=>sameOrigin(u)&&u!==current);
    const metaDirectory=normalized(document.querySelector('meta[property="og:novel:read_url"]')?.content||'');
    if(!options.toc&&sameOrigin(metaDirectory)&&metaDirectory!==current&&directoryLinks.includes(metaDirectory))
      return {...result,kind:'directory-entry',directoryUrl:metaDirectory,directoryStrategy:'metadata-link'};
    const selector=options.toc||'#all-chapters-raw,#all-chapters-wrap,#all-chapters-grouped,[role="doc-toc"],#chapterlist,#chapter-list,.chapter-list,#list,#catalog,.catalog,#toc,.toc,.chapterlist,.chapter-list-container';
    let containers;
    try {containers=[...document.querySelectorAll(selector)];}catch{return {...result,error:'目录选择器无效'};}
    const volumePattern=/^(?:第\s*[〇零一二两兩三四五六七八九十百千0-9０-９]+\s*[卷冊册]|(?:vol(?:ume)?\.?|book)\s*\d+)(?:$|\s|[：:、.\-])/i;
    const chapterPattern=/(?:^(?:第\s*)?[〇零一二两兩三四五六七八九十百千0-9０-９]+\s*[章节節话話回幕]|^(?:第\s*)?\d+\s*[.、:：-]|^(?:chapter|ch\.?|episode|part)\s*\d+|^(?:序[章言话話]|终[章话]|終[章話]|尾声|尾聲|后记|後記|番外|插[图圖]|prologue|epilogue|illustrations?)\b|(?:序[章话話]|[终終][章话話]|插[图圖]|番外))/i;
    const unrelated=/^(?:返回(?:书页|書頁|目录|目錄)|加入书架|加入書架|推荐本书|推薦本書|查看书评|查看書評|登录|登入|注册|註冊|下载(?:本书|TXT|EPUB)|更多|more|read more|login|sign in|register|download|home|back|next|previous)$/i;
    const noise=e=>!!e.closest('nav,footer,header,aside,[role="navigation"],[role="complementary"],[role="banner"],[role="contentinfo"],.advertisement,.advert,.ads,.breadcrumb,.pagination');
    const signature=url=>{
      const u=new URL(url);
      const path=u.pathname.replace(/\d+/g,'#').replace(/\/[0-9a-f]{8,}(?=\/|\.|$)/gi,'/#');
      const keys=[...u.searchParams.keys()].sort();
      return path+'?'+keys.join('&');
    };
    // Document order is authoritative: volume headings can be siblings in a
    // table/grid rather than ancestors of their chapters.
    function links(container,strict=false){
      const seen=new Set(),chapters=[];
      let volume='';
      const nodes=container.matches('a[href]')?[container]:container.querySelectorAll('a[href],td,th,h2,h3,h4,h5,legend,summary,.vol-name,[data-volume],.volume-title,.volume-name,.vcss');
      for(const node of nodes){
        if(!node.matches('a[href]')){
          const label=clean(node.textContent);
          if(label.length<=80&&!node.querySelector('a[href]')&&volumePattern.test(label))volume=label;
          continue;
        }
        const a=node,label=clean(a.textContent||a.innerText),href=a.getAttribute('href'),url=normalized(href);
        if(!href||href.startsWith('#')||!label||nav.test(label)||unrelated.test(label)||!sameOrigin(url)||url===current||seen.has(url)||strict&&noise(a))continue;
        if(!options.toc&&(/\/(?:vol|volume)[_-]\d+\.html?$/i.test(new URL(url).pathname)||isDirectoryLabel(label)))continue;
        const group=a.closest('.vol-group');
        const groupVolume=clean(group?.querySelector('.vol-name')?.textContent);
        const actualVolume=groupVolume||volume;
        seen.add(url);chapters.push({url,title:label,...(actualVolume?{volume:actualVolume}:{})});
      }
      return chapters;
    }
    const candidates=containers.map(c=>({list:links(c),known:true}));
    // Structural fallback: find repeated link families under shared DOM
    // ancestors. No website-specific URL or network request is necessary.
    if(!options.toc){
      const parents=new Set();
      for(const a of document.querySelectorAll('a[href]')){
        const href=a.getAttribute('href'),url=normalized(href),label=clean(a.textContent);
        if(!href||href.startsWith('#')||!sameOrigin(url)||url===current||!label||nav.test(label)||unrelated.test(label)||noise(a))continue;
        for(let p=a.parentElement,depth=0;p&&p!==document.body&&depth<8;p=p.parentElement,depth++){
          if(/^(TABLE|TBODY|UL|OL|DL|SECTION|ARTICLE|DIV|MAIN)$/.test(p.tagName))parents.add(p);
        }
      }
      for(const p of parents){
        const all=links(p,true);
        if(all.length<3)continue;
        const families=new Map();
        for(const item of all){
          const k=signature(item.url);
          if(!families.has(k))families.set(k,[]);
          families.get(k).push(item);
        }
        const dominant=[...families.values()].sort((a,b)=>b.length-a.length)[0];
        const explicit=all.filter(x=>chapterPattern.test(x.title));
        // Prefer a coherent family, but permit several URL shapes if
        // the labels or volume boundaries independently identify chapters.
        let list=dominant?.length>=3&&dominant.length/all.length>=.65?dominant:
          explicit.length>=3&&explicit.length/all.length>=.7?explicit:[];
        if(!list.length)continue;
        const evidence=list.filter(x=>chapterPattern.test(x.title)||x.volume).length/list.length;
        const pathEvidence=list.filter(x=>{const u=new URL(x.url);return /(?:chapter|read|episode|\/ch\/|[?&](?:chapter|cid)=)/i.test(u.pathname+u.search);}).length/list.length;
        const structural=/^(TABLE|TBODY|UL|OL|DL)$/.test(p.tagName);
        if(evidence<.4&&!(pathEvidence>=.8&&structural&&list.length>=5))continue;
        candidates.push({list,known:false});
      }
    }
    const selected=options.toc ? null : candidates.reduce((best,c)=>{
      const rank=x=>x.list.length*10+x.list.filter(r=>r.volume).length/Math.max(1,x.list.length)*2+(x.known?1:0);
      return rank(c)>rank(best)?c:best;
    },{list:[],known:false});
    const chapters=options.toc ? (()=>{const seen=new Set();return candidates.flatMap(x=>x.list).filter(a=>!seen.has(a.url)&&seen.add(a.url));})() :
      selected.list;
    if(!options.toc&&!chapters.length&&new Set(directoryLinks).size===1)
      return {...result,kind:'directory-entry',directoryUrl:directoryLinks[0],directoryStrategy:'labeled-link'};
    const coverElement=[...document.querySelectorAll('.pic-img img,.book-cover img,img.book-cover,img[itemprop="image"],.cover img')].find(visible);
    const cover=coverElement?captureImage(coverElement):null;
    return chapters.length?{...result,cover,title:clean(document.querySelector('meta[property="og:title"]')?.content)||clean(document.querySelector('h1,#title')?.textContent)||title,chapters,directoryStrategy:options.toc?'manual':selected.known?'known-container':'structural-fallback'}:{...result,error:'未识别到章节目录，请确认页面或调整目录选择器'};
  }
  let root, heading, contentStrategy='known-container';
  const comicSelectors='#comic,#manga,#comic-content,#manga-content,.comic-reader,.manga-reader,.comic-content,.manga-content,.chapter-images';
  const largeImages=e=>[...e.querySelectorAll('img')].filter(i=>visible(i)&&!i.closest('nav,header,footer,aside,form,.advertisement,.ads')&&i.naturalWidth>=240&&i.naturalHeight>=240&&i.getBoundingClientRect().width>=160);
  try {
    if(options.content){root=document.querySelector(options.content);contentStrategy='manual';}
    else{
      const known=[...document.querySelectorAll(comicSelectors+',#content,#BookText,#chaptercontent,#chapter-content,.chapter-content,.read-content,.readcontent')];
      root=known.find(visible);
      if(!root){
        // Score actual rendered prose using DOM structure and text/link density.
        // Avoid selecting site-wide shells, TOCs or navigation-heavy blocks.
        let best=-Infinity;
        const candidates=[...document.querySelectorAll('main,article,[role="main"],div,section,td')].filter(visible);
        for(const e of candidates){
          if(e.closest('nav,header,footer,aside,form,[role="navigation"]'))continue;
          const t=clean(e.innerText);
          const large=largeImages(e);
          if(large.length>=2&&t.length<large.length*650){
            const score=large.length*1000+t.length;
            if(score>best||(score===best&&root?.contains(e))){best=score;root=e;}
            continue;
          }
          if(t.length<160){if(!root&&e.matches('main,article,[role="main"]')&&t.length>=40){root=e;best=0;}continue;}
          const anchors=[...e.querySelectorAll('a[href]')].filter(visible);
          const linked=anchors.reduce((n,a)=>n+clean(a.innerText).length,0);
          if(linked/t.length>.18||anchors.length>30)continue;
          const paragraphs=[...e.querySelectorAll('p')].filter(p=>visible(p)&&clean(p.innerText).length>=20).length;
          const breaks=e.querySelectorAll('br').length;
          const lines=t.split(/\n+/).filter(x=>x.trim().length>=20).length;
          const blocks=Math.max(paragraphs,Math.min(breaks,lines),lines);
          const semantic=e.matches('main,article,[role="main"]');
          if(blocks<3&&!semantic)continue;
          const score=Math.min(t.length,80000)*(1-linked/t.length)+Math.min(blocks,120)*35+(semantic?120:0)-anchors.length*20;
          // If equally informative, prefer a narrower nested content element.
          if(score>best||(score===best&&root?.contains(e))){best=score;root=e;}
        }
        contentStrategy='structural-fallback';
      }
    }
    heading=options.title?document.querySelector(options.title):root?.querySelector('h1')||document.querySelector('.style_h1,.chapter-title,h1,#title');
  } catch {return {...result,error:'正文或标题选择器无效'};}
  if(!visible(root))return {...result,error:'未识别到正文容器，请检查 CSS 选择器或页面是否完整加载'};
  if(options.title&&!clean(heading?.innerText))return {...result,error:'标题选择器未返回文字'};
  const visibleText=clean(root.innerText);
  const visibleImages=[...root.querySelectorAll('img')].filter(visible);
  const pending=visibleImages.find(pendingImage);
  if(pending)return {...result,error:'正文图片尚未加载或仍为占位图',pendingImages:1,imageSource:pending.currentSrc||pending.src};
  const large=largeImages(root);
  const mediaKind=root.matches(comicSelectors)||large.length>=2&&visibleText.length<large.length*650?'comic':'novel';
  if(visibleText.length<40&&!visibleImages.length)return {...result,error:'正文过短或未加载'};
  const allowed=new Set('A B BLOCKQUOTE BR CODE DD DIV DL DT EM FIGURE FIGCAPTION H1 H2 H3 H4 H5 H6 HR I LI OL P PRE STRONG SUB SUP TABLE TBODY TD TH THEAD TR U UL'.split(' '));
  const omitted=new Set('SCRIPT STYLE NOSCRIPT TEMPLATE IFRAME OBJECT EMBED SVG VIDEO AUDIO INPUT SELECT BUTTON NAV FORM ASIDE HEADER FOOTER'.split(' '));
  const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
  const images=[], imageErrors=[];
  // Flex/grid visual order can differ from source order. Use computed layout
  // only for visible element children; normal flow keeps original inline text.
  function children(node){
    const nodes=[...node.childNodes],style=getComputedStyle(node);
    if(!/flex|grid/.test(style.display))return nodes;
    const elements=nodes.filter(n=>n.nodeType===1&&visible(n));
    if(nodes.some(n=>n.nodeType===3&&n.data.trim()))return nodes;
    return elements.map((n,i)=>({n,i,r:n.getBoundingClientRect()})).sort((a,b)=>
      Math.abs(a.r.top-b.r.top)>2?a.r.top-b.r.top:
      (style.direction==='rtl'?b.r.right-a.r.right:a.r.left-b.r.left)||a.i-b.i).map(x=>x.n);
  }
  function walk(node){
    if(node.nodeType===Node.TEXT_NODE)return esc(node.data);
    if(node.nodeType!==Node.ELEMENT_NODE||omitted.has(node.tagName)||node.hidden||node.getAttribute('aria-hidden')==='true')return '';
    const style=getComputedStyle(node);
    if(style.display!=='contents'&&!visible(node))return '';
    if(node.matches('.advertisement,.ads,.toolbar,[role="navigation"]'))return '';
    if(node.tagName==='IMG'){
      const captured=captureImage(node);
      if(captured.error){imageErrors.push(captured.error+' '+(captured.source||''));return '';}
      const token='miniux-image-'+images.length+'.jpg';
      images.push({...captured,token});
      return '<img src="'+token+'" alt="'+esc(node.alt||'')+'" style="max-width:100%;height:auto"/>';
    }
    if(!allowed.has(node.tagName))return children(node).map(walk).join('');
    const tag=node.tagName.toLowerCase();
    if(tag==='br'||tag==='hr')return '<'+tag+'/>';
    const href=tag==='a'?absolute(node.getAttribute('href')):'';
    const id=node.id?' id="'+esc(node.id)+'"':'';
    return '<'+tag+id+(href?' href="'+esc(href)+'"':'')+'>'+children(node).map(walk).join('')+'</'+tag+'>';
  }
  const html=children(root).map(walk).join('');
  const renderedText=new DOMParser().parseFromString(html,'text/html');
  const exportedTextLength=clean(renderedText.body.textContent).length;
  if(imageErrors.length)return {...result,error:'正文图片未能完整保存：'+imageErrors.join('；')};
  if(!html.trim())return {...result,error:'未找到实际可见正文'};
  // Distinguish chapter links from pagination. A visible JS-only next-page
  // button is represented by its index in the same candidate list.
  const controls=[...document.querySelectorAll('a[href], a[onclick], button, [role="button"], input[type="button"], input[type="submit"]')];
  const label=e=>[clean(e.innerText),clean(e.value),clean(e.getAttribute('aria-label')),clean(e.title)].filter(Boolean).join(' ');
  const pagePattern=/(?:^|\s)(?:下一[页頁]|下[一]?[页頁]|下一頁|next page)(?:\s|$|[>»›→])/i;
  const chapterPattern=/(?:^|\s)(?:下一[章节節]|next chapter)(?:\s|$|[>»›→])/i;
  function target(e){
    if(!e)return null;
    const href=e.getAttribute('href');
    const url=href&&!href.startsWith('#')?normalized(href):'';
    if(url&&!sameOrigin(url))return {kind:'external',url};
    return url&&url!==current?{kind:'url',url}:{kind:'click',index:controls.indexOf(e)};
  }
  const eligible=e=>visible(e)&&!e.disabled&&e.getAttribute('aria-disabled')!=='true'&&!e.classList.contains('disabled');
  const pageControl=controls.find(e=>eligible(e)&&pagePattern.test(label(e)));
  const chapterControl=controls.find(e=>eligible(e)&&chapterPattern.test(label(e)));
  const rel=[...document.querySelectorAll('link[rel~="next"][href],a[rel~="next"][href]')].find(e=>!/^上一|^previous|^prev$/i.test(label(e)));
  let nextPage=target(pageControl),nextChapter=target(chapterControl),nextUnknown=null;
  if(rel&&!nextPage&&!nextChapter) {
    const url=normalized(rel.getAttribute('href'));
    if(url&&url!==current)nextUnknown=sameOrigin(url)?{kind:'url',url}:{kind:'external',url};
  }
  if(!nextPage&&!nextChapter&&!nextUnknown) {
    const generic=controls.find(e=>eligible(e)&&/^(next|下一步)$/i.test(label(e)));
    nextUnknown=target(generic);
  }
  // Only trust explicit pagination indicators, not ratios in prose.
  const indicators=[...document.querySelectorAll('.pagination,.page-info,.pageinfo,.page-number,.pager,[aria-label*="分页"],[aria-label*="pagination" i]')].filter(visible);
  let pageNumber=null,pageTotal=null;
  for(const e of indicators){
    const m=clean(e.innerText).match(/(?:第\s*)?(\d+)\s*[/／]\s*(\d+)(?:\s*[页頁])?/);
    if(m&&+m[1]>0&&+m[2]>=+m[1]){pageNumber=+m[1];pageTotal=+m[2];break;}
  }
  return {...result,title:clean(heading?.innerText)||title,html,textLength:exportedTextLength,
    images,mediaKind,contentStrategy,nextPage,nextChapter,nextUnknown,pageNumber,pageTotal,
    next:(nextPage||nextChapter||nextUnknown)?.url||''};
}

// Revalidate the exact visible, labeled page-navigation control at click time.
// Never click generic page elements, verification widgets, forms, or chapter access prompts.
export function clickNextPage(index){
  const e=[...document.querySelectorAll('a[href], a[onclick], button, [role="button"], input[type="button"], input[type="submit"]')][index];
  if(!e||!e.getClientRects().length||getComputedStyle(e).visibility==='hidden'||e.disabled||
      e.getAttribute('aria-disabled')==='true'||e.classList.contains('disabled')||
      e.closest('#challenge-form, [data-sitekey]'))return false;
  const label=[e.innerText,e.value,e.getAttribute('aria-label'),e.title].filter(Boolean).join(' ').trim();
  if(!/(?:^|\s)(?:下一[页頁]|下[一]?[页頁]|next page)(?:\s|$|[>»›→])/i.test(label))return false;
  e.click();return true;
}
