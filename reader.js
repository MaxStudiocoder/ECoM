// Runs in the user's already-open reading tab. Only inspect rendered surfaces,
// including ordinarily accessible same-origin frames and open shadow roots.
export function inspectReader(options={}){
  const error=message=>({error:message});
  const comicSelectors='#comic,#manga,#comic-content,#manga-content,.comic-reader,.manga-reader,.comic-content,.manga-content,.chapter-images';
  const readerSelectors='[role="document"],[role="article"],#viewer,#reader,#reader-content,.reader-content,.epub-view,.epub-reader,.reading-content';
  const excluded='nav,header,footer,aside,form,[role="navigation"],.advertisement,.ads,.toolbar';
  const clean=s=>String(s||'').trim();
  const label=e=>clean(e.getAttribute('aria-label')||e.innerText||e.title);
  const visible=e=>{
    if(!e||!e.getClientRects().length)return false;
    const w=e.ownerDocument.defaultView;
    if(!w)return false;
    for(let n=e;n;n=n.parentElement||n.getRootNode()?.host||null){
      const s=w.getComputedStyle(n),r=n.getBoundingClientRect();
      if(n.hidden||n.getAttribute('aria-hidden')==='true'||s.display==='none'||s.visibility!=='visible'||Number(s.opacity)===0||r.width<1||r.height<1)return false;
    }
    return true;
  };
  const onScreen=e=>{
    if(!visible(e))return false;
    const r=e.getBoundingClientRect(),w=e.ownerDocument.defaultView;
    if(!(r.bottom>0&&r.right>0&&r.top<w.innerHeight&&r.left<w.innerWidth))return false;
    for(let p=e.parentElement;p;p=p.parentElement){
      const style=w.getComputedStyle(p),q=p.getBoundingClientRect();
      if(/hidden|clip|scroll|auto/.test(style.overflowX)&&(r.right<=q.left||r.left>=q.right))return false;
      if(/hidden|clip|scroll|auto/.test(style.overflowY)&&(r.bottom<=q.top||r.top>=q.bottom))return false;
    }
    return true;
  };
  const roots=[],frames=[];
  const seen=new Set();
  function explore(root,depth=0){
    if(!root||depth>5||seen.has(root))return;
    seen.add(root);roots.push(root);
    for(const e of root.querySelectorAll('*')){
      if(!visible(e))continue;
      if(e.shadowRoot)explore(e.shadowRoot,depth+1);
      if(e.tagName==='IFRAME'&&onScreen(e)&&e.getBoundingClientRect().width>=200&&e.getBoundingClientRect().height>=100){
        try{if(e.contentDocument?.body){frames.push(e.contentDocument);explore(e.contentDocument,depth+1);}}catch{}
      }
    }
  }
  explore(document);
  // Security and access screens take precedence over any underlying content.
  for(const root of roots){
    const doc=root.nodeType===9?root:root.ownerDocument;
    if(root.querySelector('#challenge-form,#cf-challenge-stage,[data-sitekey],iframe[src*="challenges.cloudflare.com"]')||
       [...root.querySelectorAll('input[type="password"]')].some(visible)||
       [...root.querySelectorAll('h1,h2,h3,[role="heading"]')].some(e=>onScreen(e)&&/^(?:正在进行安全验证|安全验证|请先登录|請先登入|verify you are human|just a moment[.]*|login required|access denied)$/i.test(label(e)))||
       [...doc.querySelectorAll('meta[name="robots" i]')].some(m=>/\bnoarchive\b/i.test(m.content))||
       /["']isAccessibleForFree["']\s*:\s*(?:false\b|["']false["'])/i.test(doc.documentElement.outerHTML))
      return error('阅读器当前需要验证、登录或访问权限，或页面禁止归档');
  }
  if(roots.some(r=>[...r.querySelectorAll('button,[role="button"],h1,h2,h3,[role="heading"]')].some(e=>onScreen(e)&&/^(?:解锁此网站|观看广告即可解锁|觀看廣告即可解鎖|unlock this site|watch an ad to unlock)[\s▶]*$/i.test(label(e)))))return error('网站要求先解锁页面');
  const nextPattern=/^(?:下一页|下一頁|下页|下頁|下一章|下一章节|下一章節|next page|next chapter)$/i;
  const controls=()=>roots.flatMap(r=>[...r.querySelectorAll('button,[role="button"],a[href]')]).filter(e=>onScreen(e)&&!e.disabled&&e.getAttribute('aria-disabled')!=='true'&&nextPattern.test(label(e))&&!e.closest('form,[data-sitekey]'));
  const buttons=controls();
  if(options.action==='next'){
    if(buttons.length!==1||label(buttons[0])!==options.expected)return error('下一页控件不唯一或已变化，请手动翻页');
    buttons[0].click();return {clicked:true};
  }
  if(document.readyState==='loading'||!document.body)return error('HTML 尚未就绪');
  const candidates=[];
  const strong=comicSelectors+','+readerSelectors+',article';
  for(const r of roots){
    let list;try{list=[...r.querySelectorAll(options.content||strong)];}catch{return error('阅读正文选择器无效');}
    if(r.nodeType===9&&frames.includes(r)&&r.body)list.push(r.body);
    if(r.nodeType===11)list.push(...r.children);
    for(const e of list){
      if(!onScreen(e)||e.closest('nav,header,footer,aside,form'))continue;
      const isComicContainer=e.matches(comicSelectors);
      const allImages=[...e.querySelectorAll('img')].filter(i=>visible(i)&&!i.closest(excluded));
      const large=allImages.filter(i=>i.naturalWidth>=240&&i.naturalHeight>=240&&i.getBoundingClientRect().width>=160);
      const prose=[...e.querySelectorAll('p,blockquote,figcaption')].filter(p=>visible(p)&&!p.closest(excluded));
      const n=prose.reduce((v,p)=>v+clean(p.innerText).length,0);
      const insideFrame=frames.includes(e.ownerDocument),isShadow=e.getRootNode().nodeType===11;
      if(!options.content&&!insideFrame&&!isShadow&&!isComicContainer&&!e.matches(readerSelectors))continue;
      const comic=options.comic===true||isComicContainer||large.length>=2&&n<large.length*650||
        large.length===1&&n<100&&(insideFrame||isShadow||e.matches(readerSelectors));
      // Long strips already rendered in normal vertical flow can be captured
      // together; a paginated viewer uses the current visible surface only.
      const vertical=isComicContainer&&allImages.length>1&&allImages.every((i,k)=>!k||i.getBoundingClientRect().top>=allImages[k-1].getBoundingClientRect().bottom-4);
      const shown=vertical?visible:onScreen;
      const ps=prose.filter(shown),imgs=allImages.filter(shown);
      const textLength=ps.reduce((v,p)=>v+clean(p.innerText).length,0);
      if(textLength<12&&!imgs.length)continue;
      candidates.push({e,ps,imgs,comic,vertical,shown,score:textLength+large.length*1000+(isComicContainer?2000:0)+(insideFrame?1000000:0)+(isShadow?10000:0)});
    }
  }
  candidates.sort((a,b)=>b.score-a.score);
  if(!candidates.length)return error('未找到可见阅读正文。请先打开某卷阅读器，等页面加载后重试；暂不支持仅画布或不可访问的框架。');
  const chosen=candidates[0],root=chosen.e;
  // Load lazy images through ordinary scrolling, not direct resource requests.
  const pending=chosen.imgs.filter(i=>!i.complete||!i.naturalWidth||!i.naturalHeight||/(?:^|[\/_\-.])(?:loading|placeholder|spinner|lazyload|loadimg|blank|spacer)(?:[\/_\-.?]|$)/i.test(i.currentSrc||i.src||'')||(['data-src','data-original','data-lazy-src','data-echo'].some(k=>i.getAttribute(k))&&(/^data:image/i.test(i.currentSrc||i.src)||i.naturalWidth<=16||i.naturalHeight<=16)));
  if(pending.length){
    if(options.action==='reveal'){
      pending[0].scrollIntoView({block:'center',inline:'nearest'});
      return {clicked:true};
    }
    return {pendingImages:pending.length,mediaKind:chosen.comic?'comic':'novel'};
  }
  if(options.action==='reveal')return {clicked:false};
  const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
  const images=[];let bad='';
  function walk(n){
    if(n.nodeType===3)return esc(n.data);
    if(n.nodeType!==1||!visible(n))return '';
    if(n.matches(excluded+',script,style,button,svg,iframe,[role="button"]'))return '';
    if(n.tagName==='IMG'){
      if(!chosen.shown(n))return '';
      if(!n.complete||!n.naturalWidth){bad='插图尚未加载';return '';}
      const source=n.currentSrc||n.src,token='miniux-image-'+images.length+'.jpg';
      let data;
      try{
        const canvas=n.ownerDocument.createElement('canvas'),scale=Math.min(1,Math.sqrt(16000000/(n.naturalWidth*n.naturalHeight)),16000/n.naturalHeight,16000/n.naturalWidth);
        canvas.width=Math.max(1,Math.round(n.naturalWidth*scale));canvas.height=Math.max(1,Math.round(n.naturalHeight*scale));
        const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(n,0,0,canvas.width,canvas.height);data=canvas.toDataURL('image/jpeg',.92);
      }catch{if(!/^https?:\/\//i.test(source)){bad='插图无法读取';return '';}}
      images.push({source,token,...(data?{data}:{needsDownload:true})});
      return '<img src="'+token+'" alt="'+esc(n.alt)+'" style="max-width:100%;height:auto"/>';
    }
    if(n.tagName==='BR')return '<br/>';
    const tags=new Set(['P','BLOCKQUOTE','H1','H2','H3','H4','B','I','EM','STRONG','RUBY','RT','SUP','SUB','SPAN','DIV','FIGURE','FIGCAPTION','SECTION','PRE','UL','OL','LI']);
    const body=[...n.childNodes].map(walk).join('');
    return tags.has(n.tagName)?'<'+n.tagName.toLowerCase()+'>'+body+'</'+n.tagName.toLowerCase()+'>':body;
  }
  // Pick outermost visible prose blocks and images, keeping document order.
  // A fragment is intentionally not claimed to be a full chapter or book.
  const blocks=[...root.querySelectorAll('h1,h2,h3,h4,p,blockquote,figure,figcaption,img,li,pre,div')].filter(e=>{
    if(!chosen.shown(e)||e.closest(excluded))return false;
    // Include standalone text blocks, but don't select layout wrappers.
    if(e.tagName==='DIV')return [...e.childNodes].some(n=>n.nodeType===3&&clean(n.data))&&!e.querySelector('div,p,h1,h2,h3,h4,figure,blockquote,ul,ol');
    return true;
  });
  const set=new Set(blocks);
  const selected=blocks.filter(e=>{for(let p=e.parentElement;p&&p!==root;p=p.parentElement)if(set.has(p))return false;return true;});
  const html=selected.map(walk).join('\n');
  if(bad)return error(bad);
  if(!html.trim())return error('没有可保存的可见正文');
  const heading=selected.find(e=>/^H[1-4]$/.test(e.tagName));
  return {url:location.href,title:clean(heading?.innerText)||document.title,language:root.ownerDocument.documentElement.lang||document.documentElement.lang||'und',html,images,mediaKind:chosen.comic?'comic':'novel',textLength:chosen.ps.reduce((n,p)=>n+clean(p.innerText).length,0),next:buttons.length===1?label(buttons[0]):null};
}
