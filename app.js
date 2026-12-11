import {logEvent,exportLog,clearLog,errorKind,categories} from './debug.js';
import {createPreview} from './preview.js';
import {inspectReader} from './reader.js';
import {coverCandidate,jacketCrop} from './volume-cover.js';
import {archiveImages} from './mhtml.js';
import {inspectPage, clickNextPage} from './extract.js';
import {chooseNext,canConfirmEnd} from './pagination.js';
import {buildEpub,buildZip} from './epub.js';
import {scanPromotions,cleanChapter} from './cleanup.js';
import {groupChapters,selectedChapters,scopeLabel,directoryBoundary,parseRange} from './selection.js';
const el=id=>document.getElementById(id), say=s=>el('status').textContent=s;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let tabId=Number(new URLSearchParams(location.search).get('tab'))||null;
let running=false,paused=false;
let catalog=null,selection=new Set(),nativeEpub=null;
const importedImages=new Map();
try{const tab=await chrome.tabs.get(tabId);if(/^https?:/.test(tab.url||''))el('url').value=tab.url;}catch{}
function config(){
  const url=new URL(el('url').value);if(!/^https?:$/.test(url.protocol))throw Error('请输入 HTTP/HTTPS 地址');
  url.hash='';
  return {schema:4,url:url.href,origin:url.origin,mode:el('mode').value,toc:el('toc').value.trim(),content:el('content').value.trim(),title:el('title').value.trim()};
}
function catalogKey(c){return JSON.stringify(c);}
function hasCatalog(c){return catalog&&catalog.key===catalogKey(c);}
function renderSelection(){
  const section=el('selection'),root=el('chapter-groups');
  section.hidden=!catalog;
  if(el('return-directory'))el('return-directory').hidden=running||!catalog?.directoryUrl;
  root.replaceChildren();
  if(!catalog)return;
  if(el('selection-title'))el('selection-title').textContent=catalog.title||'选择导出范围';
  const groups=groupChapters(catalog.chapters);
  const refs=[];
  function update(){
    el('selection-count').textContent='已选 '+selection.size+' / '+catalog.chapters.length+(nativeEpub&&!nativeEpub.direct?' 卷':' 项');
    for(const {group,box,children,count} of refs){
      const n=group.chapters.filter(x=>selection.has(x.url)).length;
      box.checked=n===group.chapters.length;
      box.indeterminate=n>0&&n<group.chapters.length;
      count.textContent='（'+n+'/'+group.chapters.length+'）';
      for(const [item,check] of children)check.checked=selection.has(item.url);
    }
  }
  for(const group of groups){
    const details=document.createElement('details'),summary=document.createElement('summary');
    const box=document.createElement('input');box.type='checkbox';box.setAttribute('aria-label','选择'+group.title);
    box.addEventListener('click',e=>e.stopPropagation());
    const count=document.createElement('span');count.className='count';
    summary.append(box,document.createTextNode((groups.length>1?(refs.length+1)+'. ':'')+group.title+' '),count);
    details.append(summary);
    const children=[];
    box.onchange=()=>{for(const x of group.chapters)box.checked?selection.add(x.url):selection.delete(x.url);update();};
    for(const item of group.chapters){
      const row=document.createElement('div');row.className='chapter-item';
      const label=document.createElement('label'),check=document.createElement('input');check.type='checkbox';
      label.append(check,document.createTextNode(item.title));row.append(label);details.append(row);
      children.push([item,check]);
      check.onchange=()=>{check.checked?selection.add(item.url):selection.delete(item.url);update();};
    }
    refs.push({group,box,children,count});root.append(details);
  }
  el('select-all').onclick=()=>{selection=new Set(catalog.chapters.map(x=>x.url));update();};
  el('select-none').onclick=()=>{selection.clear();update();};
  const range=el('quick-range'),unit=el('quick-unit'),apply=el('quick-apply');
  if(range&&unit&&apply){
    unit.value=groups.length>1?'volume':'chapter';
    if(unit.options?.[0])unit.options[0].disabled=groups.length<=1;
    range.value='';
    const hint=()=>{range.placeholder=unit.value==='volume'?'卷序号，如 1-5,8':'目录序号，如 1-20,25';};
    unit.onchange=hint;hint();
    apply.onclick=()=>{
      try{
        const byVolume=unit.value==='volume';
        const positions=parseRange(range.value,byVolume?groups.length:catalog.chapters.length);
        const rows=byVolume?positions.flatMap(i=>groups[i].chapters):positions.map(i=>catalog.chapters[i]);
        selection=new Set(rows.map(row=>row.url));update();
        say('已快速选择 '+selection.size+' 个目录项，按原目录顺序导出。');
      }catch(e){say(e.message);}
    };
    range.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();apply.onclick();}};
  }
  update();
}
function selectedConfig(c){
  if(c.mode!=='directory')return c;

  if(!hasCatalog(c))throw Error('请先检查目录，再选择卷或章节');
  const chapters=selectedChapters(catalog.chapters,selection);
  if(!chapters.length)throw Error('请至少勾选一个章节或一卷');
  return {...c,scope:chapters.map(x=>x.url),directoryOrder:catalog.chapters.map(x=>x.url)};
}
async function permission(c){if(!await chrome.permissions.request({origins:[c.origin+'/*']}))throw Error('未获得当前站点的访问许可');}
async function key(c){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(c))))].map(b=>b.toString(16).padStart(2,'0')).join('');}
async function file(dir,name){return await (await dir.getFileHandle(name)).getFile();}
async function write(dir,name,data){const h=await dir.getFileHandle(name,{create:true});const w=await h.createWritable();try{await w.write(data);await w.close();}catch(e){await w.abort().catch(()=>{});throw e;}}
async function load(c){
  const root=await navigator.storage.getDirectory(),id=await key(c),dir=await root.getDirectoryHandle(id,{create:true});
  let s;try{s=JSON.parse(await (await file(dir,'progress.json')).text());}catch(e){if(e.name!=='NotFoundError')throw e;s={id:'urn:sha256:'+id,title:'',language:'und',mode:c.mode,records:[],pending:[c.url],expected:null,initialized:false,status:'new',error:''};}
  return {root,id,dir,s};
}
async function save(job){await write(job.dir,'progress.json',JSON.stringify(job.s));}
function progress(s){
  el('progress').max=s.expected||Math.max(1,s.records.length+s.pending.length);
  el('progress').value=s.records.length;
  say('状态：'+s.status+'\n已保存：'+s.records.length+(s.expected?' / '+s.expected:'（总数未知）')+'\n累计网页数：'+(s.records.reduce((n,r)=>n+r.pages.length,0)+(s.active?.pages.length||0))+'\n封面：'+(s.cover?'已保存':s.coverWarning||'未检查')+'\n当前章已缓存页数：'+(s.active?.pages.length||0)+'\n待处理：'+s.pending.length+'\n当前：'+(s.pending[0]||'无')+(s.error?'\n原因：'+s.error:'')+(s.pending.length?'\n未完成章节（前 10 项）：\n'+s.pending.slice(0,10).join('\n'):''));
}
// A document can be readable while ads, analytics or unrelated resources
// are still loading. Keep the selected tab and verify the actual document URL;
// never follow an unsolicited advertising destination as book content.
const stripUrl=u=>(u||'').split('#')[0];
function sameSite(url,origin){try{return /^https?:$/.test(new URL(url).protocol)&&new URL(url).origin===origin;}catch{return false;}}
async function readPage(url,c,directory,force=false){
  logEvent('navigation','open',{url,mode:c.mode,force});
  if(!sameSite(url,c.origin))throw Error('章节跳出所选站点，已停止');
  let t;try{t=await chrome.tabs.get(tabId);}catch{}
  if(!t){t=await chrome.tabs.create({url,active:true});tabId=t.id;}
  if(stripUrl(t.url)!==stripUrl(url))await chrome.tabs.update(tabId,{url});
  else if(force){await chrome.tabs.reload(tabId);await sleep(350);}
  return readCurrent(c,directory,url);
}
async function readCurrent(c,directory=false,expectedUrl=null){
  let r,tries=0,verificationUntil=0;
  const deadline=Date.now()+25000;
  let lastError='',lastUrl='';
  while(true){
    if(paused)throw Error('用户暂停');
    if(Date.now()>=(verificationUntil||deadline))
      throw Error(verificationUntil?'安全验证等待超时；请在阅读标签页完成验证，再点续传':
        lastError||'正文 HTML 加载超时'+(lastUrl?'：'+lastUrl:''));
    const tab=await chrome.tabs.get(tabId);
    lastUrl=tab.url||'';
    // Wait for an in-flight navigation to commit before injecting.
    if(tab.pendingUrl){
      if(!sameSite(tab.pendingUrl,c.origin)&&!verificationUntil)
        throw Error('检测到外站跳转，已停止读取：'+tab.pendingUrl+'；不会抓取广告页');
      await sleep(250);continue;
    }
    if(!sameSite(tab.url,c.origin))
      throw Error('阅读页跳转至其他站点：'+(tab.url||'未知地址')+'；不会抓取广告页');
    if(expectedUrl&&stripUrl(tab.url)!==stripUrl(expectedUrl)){
      lastError='阅读网址发生跳转：'+tab.url+'；原目标：'+expectedUrl;
      if(tab.status==='complete'&&!verificationUntil)throw Error(lastError);
      await sleep(250);continue;
    }
    try{
      [{result:r}]=await chrome.scripting.executeScript({target:{tabId},func:inspectPage,args:[{...c,directory}]});
    }catch(e){
      if(tab.status==='complete'&&!verificationUntil)throw e;
      lastError='浏览器尚未就绪：'+e.message;await sleep(350);continue;
    }
    if(r?.kind==='verification'){
      if(!verificationUntil)logEvent('navigation','waiting-for-access',{url:tab.url,reason:errorKind(r.error)});
      if(!verificationUntil){
        verificationUntil=Date.now()+5*60*1000;
        say((r.error?.includes('解锁')?'等待网站解锁：':'等待网站安全验证：')+tab.url+'\n请在阅读标签页自行完成验证。插件暂停保存和翻页，不会操作验证控件。通过后自动继续。');
        try{await chrome.tabs.update(tabId,{active:true});if(tab.windowId!=null)await chrome.windows.update(tab.windowId,{focused:true});}catch{}
      }
      await sleep(1000);continue;
    }
    if(r&&!r.error){
      const after=await chrome.tabs.get(tabId);
      if(!sameSite(r.url,c.origin)||(expectedUrl&&stripUrl(r.url)!==stripUrl(expectedUrl))||
         stripUrl(after.url)!==stripUrl(r.url)||after.pendingUrl){
        lastError='提取期间网页发生跳转，未保存该页';await sleep(250);continue;
      }
      if(directory&&r.cover?.error?.includes('尚未加载')&&tries++<2){await sleep(700);continue;}
      if(verificationUntil)say('安全验证已结束，正在读取正文…');
      await resolvePageImages(r);
      logEvent(directory?'directory':'pagination','extracted',{url:r.url,strategy:r.directoryStrategy||r.contentStrategy||'',kind:r.kind||r.mediaKind||'',count:r.chapters?.length||0,images:r.images?.length||0,characters:r.textLength||0,pageNumber:r.pageNumber??null,pageTotal:r.pageTotal??null});
      if(directory&&r.chapters)logEvent('directory','groups',{url:r.url,count:groupChapters(r.chapters).length,ungrouped:r.chapters.filter(x=>!x.volume).length});
      return r;
    }
    lastError=r?.error||'无法读取页面';
    logEvent(r?.pendingImages?'image':'error','extract-retry',{url:tab.url,reason:errorKind(lastError),source:r?.imageSource||'',attempt:tries});

    if(/未加载|尚未加载|未识别|过短|HTML 尚未就绪/.test(lastError)){
      // While a document is still loading, give dynamic content time to appear.
      if(r?.pendingImages||tab.status!=='complete'||tries++<2){await sleep(700);continue;}
    }
    throw Error(lastError);
  }
}
// Chrome's native page archive can preserve resources already loaded in the
// reading tab. Request this optional capability explicitly; no image re-fetch.
async function allowPageCapture(){
  const permission={permissions:['pageCapture']};
  if(await chrome.permissions.contains(permission))return true;
  const button=el('image-permission');
  if(!button)return false;
  let outcome=null;
  button.hidden=false;button.disabled=false;
  say('需要网页保存权限，以读取当前阅读页已加载的插图。\n点击「允许保存网页」；不再向图片服务器单独请求。');
  button.onclick=()=>{
    button.disabled=true;
    chrome.permissions.request(permission).then(v=>outcome=v,e=>outcome=e);
  };
  try{
    const deadline=Date.now()+60000;
    while(outcome===null){if(paused)throw Error('用户暂停');if(Date.now()>=deadline)throw Error('等待网页保存权限超时，已保留进度');await sleep(250);}
    return outcome===true;
  }finally{button.hidden=true;button.onclick=null;}
}
async function captureLoadedImages(r,images){
  logEvent('image','snapshot-start',{url:r.url,count:images.length});
  if(!await allowPageCapture())throw Error('未授予网页保存权限');
  if(paused)throw Error('用户暂停');
  const before=await chrome.tabs.get(tabId);
  if(before.pendingUrl||before.url!==r.url)throw Error('阅读页发生变化，请返回原章节再续传');
  say('正在保存当前阅读网页中的 '+images.length+' 张插图…');
  let timer;
  const archive=await Promise.race([chrome.pageCapture.saveAsMHTML({tabId}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('网页快照超时')),12000);})]).finally(()=>clearTimeout(timer));
  const after=await chrome.tabs.get(tabId);
  if(after.url!==before.url||after.pendingUrl)throw Error('保存期间阅读页发生变化');
  if(!archive||!archive.size)throw Error('Chrome 未生成网页快照');
  if(archive.size>160*1024*1024)throw Error('网页快照超过 160 MiB，请使用本地导入');
  const saved=archiveImages(await archive.text(),images.map(x=>x.source));
  logEvent('image','snapshot-result',{url:r.url,count:saved.size,expected:images.length,bytes:archive.size});
  for(const image of images){
    if(paused)throw Error('用户暂停');
    const blob=saved.get(image.source);
    if(blob){try{importedImages.set(image.source,await jpegData(blob));}catch{}}
  }
}
async function jpegData(blob){
  if(blob.size>32*1024*1024)throw Error('图片超过 32 MiB');
  const bitmap=await createImageBitmap(blob);
  try{
    if(!bitmap.width||!bitmap.height)throw Error('图片解码失败');
    // Preserve original JPEG bytes, avoid recompression of normal illustrations.
    const bytes=new Uint8Array(await blob.arrayBuffer());
    if(bytes[0]===255&&bytes[1]===216){
      return await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(new Blob([bytes],{type:'image/jpeg'}));});
    }
    const scale=Math.min(1,Math.sqrt(16000000/(bitmap.width*bitmap.height)));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
    const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    return canvas.toDataURL('image/jpeg',0.92);
  }finally{bitmap.close();}
}
// If the native page archive does not contain an image, the user can import
// a file saved through ordinary browser access.
function imageFilename(source){return decodeURIComponent(new URL(source).pathname.split('/').pop());}
async function importDeniedImages(images,reason){
  const panel=el('image-import-panel'),input=el('image-files'),message=el('image-import-message');
  if(!panel||!input||!message)throw Error(reason);
  const names=new Map();
  for(const image of images){
    const name=imageFilename(image.source);
    if(names.has(name)&&names.get(name)!==image.source)throw Error('图片文件名重复，无法安全匹配：'+name);
    names.set(name,image.source);
  }
  panel.hidden=false;input.value='';
  const remaining=()=>[...names].filter(([,source])=>!importedImages.has(source));
  function update(){
    const missing=remaining();
    message.textContent=reason+'\n请在原阅读页使用浏览器「图片另存为」，保留原文件名，然后在此选择文件。\n已导入 '+(names.size-missing.length)+' / '+names.size+' 张；缺少：\n'+missing.map(([name])=>name).join('\n');
    say('插图未能自动保存，可重试或补充图片。已完成的正文缓存保留。');
  }
  let busy=false,decision='';
  const retry=el('image-retry'),cancel=el('image-cancel');
  if(retry)retry.onclick=()=>{decision='retry';};
  if(cancel)cancel.onclick=()=>{decision='cancel';};
  input.onchange=async()=>{
    if(busy)return;busy=true;input.disabled=true;
    const errors=[];
    try{
      for(const file of Array.from(input.files||[])){
        const source=names.get(file.name);
        if(!source){errors.push('未匹配：'+file.name);continue;}
        try{importedImages.set(source,await jpegData(file));}
        catch(e){errors.push(file.name+'：'+e.message);}
      }
      update();if(errors.length)message.textContent+='\n'+errors.join('\n');
    }finally{busy=false;input.disabled=false;input.value='';}
  };
  update();
  try{
    const deadline=Date.now()+60000;
    while(remaining().length||busy){
      if(paused)throw Error('用户暂停');
      if(!busy&&decision==='retry')return false;
      if(!busy&&decision==='cancel')throw Error('插图未保存，已保留进度');
      if(Date.now()>=deadline)throw Error('插图恢复超时，已保留进度；点击开始导出可重试');
      await sleep(250);
    }
    return true;
  }finally{panel.hidden=true;input.onchange=null;if(retry)retry.onclick=null;if(cancel)cancel.onclick=null;}
}
async function resolvePageImages(r){
  const images=[...(r.images||[]),...(r.cover?[r.cover]:[])].filter(x=>x.needsDownload);
  if(!images.length)return;
  const pending=()=>images.filter(x=>!importedImages.has(x.source));
  let reason='Chrome 网页快照未包含全部插图';
  async function retryCapture(){
    for(let attempt=0;attempt<2&&pending().length;attempt++){
      try{await captureLoadedImages(r,pending());}
      catch(e){if(paused)throw e;reason=e.message;logEvent('image','snapshot-failed',{url:r.url,reason:errorKind(reason),attempt:attempt+1});if(/未授予|权限超时|发生变化/.test(reason))break;}
      if(pending().length&&attempt===0)await sleep(800);
    }
  }
  await retryCapture();
  if(pending().length){
    logEvent('image','manual-recovery',{url:r.url,count:pending().length});
    const imported=await importDeniedImages(pending(),reason);
    if(imported===false){
      await retryCapture();
      if(pending().length)throw Error('仍有 '+pending().length+' 张插图未能保存，已保留进度，请在原阅读页确认图片加载后续传');
    }
  }
  for(const image of images){
    image.data=importedImages.get(image.source);
    if(!image.data)throw Error('未获得插图：'+image.source);
    delete image.needsDownload;
  }
}
async function digest(html){
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(html)))].map(b=>b.toString(16).padStart(2,'0')).join('');
}
function imageBytes(data){
  if(typeof data!=='string'||!data.startsWith('data:image/jpeg;base64,'))throw Error('图片格式错误');
  return Uint8Array.from(atob(data.split(',')[1]),c=>c.charCodeAt(0));
}
const knownPlaceholderHashes=new Set(['c657b13975dae09f63625e5b451b089b6180baf3bc1cab6677eede79e8d7b3bb']);
async function checkPlaceholder(bytes,source){
  const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(b=>b.toString(16).padStart(2,'0')).join('');
  if(knownPlaceholderHashes.has(hash)){
    logEvent('image','placeholder-rejected',{source,bytes:bytes.length});
    throw Error('检测到旧版加载占位图，请重新读取受影响章节（原缓存未删除）');
  }
}
async function storeImage(job,image,name){
  const bytes=imageBytes(image.data);
  await checkPlaceholder(bytes,image.source);
  logEvent('image','saved',{source:image.source,bytes:bytes.length});
  await write(job.dir,name.replaceAll('/','-'),bytes);
  return {name,file:name.replaceAll('/','-'),source:image.source,hash:await digest(image.data),byteLength:bytes.length};
}
async function readImage(job,asset){
  const bytes=new Uint8Array(await (await file(job.dir,asset.file)).arrayBuffer());
  if(bytes[0]!==255||bytes[1]!==216||bytes.length!==asset.byteLength)throw Error('缓存图片损坏：'+asset.file);
  await checkPlaceholder(bytes,asset.source);
  return bytes;
}
function pageFingerprint(r){return JSON.stringify([r.html,(r.images||[]).map(x=>x.data)]);}
async function advancePage(target,c,previousHash,previousUrl){
  logEvent('pagination','advance',{url:previousUrl,targetUrl:target.url||'',kind:target.kind});
  if(target.kind==='url')return readPage(target.url,c,false);
  if(target.kind!=='click')throw Error('不支持的分页类型');
  const [{result:clicked}]=await chrome.scripting.executeScript({target:{tabId},func:clickNextPage,args:[target.index]});
  if(!clicked)throw Error('下一页按钮已变化或不可用');
  const deadline=Date.now()+25000;
  let unchanged=null;
  while(Date.now()<deadline){
    if(paused)throw Error('用户暂停');
    await sleep(350);
    const t=await chrome.tabs.get(tabId);
    if(t.pendingUrl){unchanged=null;continue;}
    let r;
    try{r=await readCurrent(c);}catch(e){
      unchanged=null;
      if(/验证|登录|下架|权限|归档|其他站点|图片|用户暂停/.test(e.message))throw e;
      continue;
    }
    if(await digest(pageFingerprint(r))!==previousHash)return r;
    unchanged=r.url===previousUrl?r:null;
  }
  const error=Error('点击下一页后正文没有变化，已保留进度');
  error.unchanged=unchanged;
  throw error;
}
async function confirmDirectoryEnd(r,c,index){
  const panel=el('end-confirm-panel'),button=el('end-confirm'),view=el('end-view'),cancel=el('end-cancel');
  if(!panel||!button||!view||!cancel)throw Error('末章结束尚未确认，请重新加载插件');
  let decision=null;
  panel.hidden=false;
  say('最后一章已缓存；点击下一页后正文未变化。请检查原阅读页是否已到最后一页，确认后完成导出。');
  button.onclick=()=>{decision=true;};
  cancel.onclick=()=>{decision=false;};
  view.onclick=async()=>{const t=await chrome.tabs.get(tabId);await chrome.tabs.update(tabId,{active:true});if(t.windowId!=null)await chrome.windows.update(t.windowId,{focused:true});};
  try{
    while(decision===null){if(paused)throw Error('用户暂停');await sleep(250);}
    if(!decision||paused)throw Error('末章结束未确认，已保留进度');
    // Re-check the page after the user has inspected it. Do not accept a
    // confirmation if the tab changed or a real next page appeared.
    const current=await readCurrent(c,false,r.url.split('#')[0]);
    if(current.url!==r.url||await digest(pageFingerprint(current))!==await digest(pageFingerprint(r))||
      current.nextChapter||current.nextUnknown||(current.pageTotal!=null&&current.pageTotal!==index)||
      (current.pageNumber!=null&&current.pageNumber!==index))
      throw Error('阅读页已变化或仍有后续分页，请重新续传');
  }finally{panel.hidden=true;button.onclick=null;view.onclick=null;cancel.onclick=null;}
}
async function readChapter(job,c){
  const s=job.s,requested=s.pending[0];
  const a=s.active||{url:requested,title:'',pages:[]};
  if(a.url!==requested)throw Error('章节缓存与目录不匹配');
  s.active=a;
  // Resume same-URL script pagers by replaying their normal visible controls.
  // Already saved pages are verified, not appended a second time.
  let r=await readPage(requested,c,false,a.pages.length>0);
  let index=0;
  const hashes=new Set();
  while(true){
    if(paused)throw Error('用户暂停');
    const hash=await digest(pageFingerprint(r));
    if(hashes.has(hash))throw Error('分页正文重复，可能出现循环');
    hashes.add(hash);
    if(r.pageNumber!==null&&r.pageNumber!==index+1)throw Error('分页编号不连续：预期 '+(index+1)+'，实际 '+r.pageNumber);
    if(!a.title)a.title=s.chapterTitles?.[requested]||r.title;
    if(r.mediaKind==='comic')s.mediaKind='comic';
    if(!s.title){s.title=a.title;s.language=r.language;}
    const remaining=c.mode==='directory'?directoryBoundary(s.directory,requested):s.pending.slice(1);
    let step=chooseNext(r,r.url.split('#')[0],remaining,c.mode);
    if(c.mode==='directory'&&step.page?.kind==='url'&&s.directory.includes(step.page.url))throw Error('分页链接指向其他目录章节');
    const actual=r.url.split('#')[0];
    if(c.mode==='directory'&&actual!==requested&&s.directory.includes(actual))throw Error('分页意外进入目录中的另一章');
    const cached=a.pages[index];
    if(cached){
      if(cached.hash!==hash||cached.url!==actual)throw Error('已缓存的分页内容发生变化，请检查页面或清除本书缓存');
    }else{
      const name='chapter-'+s.records.length+'-page-'+index+'.html';
      const assets=[];
      let body=r.html;
      for(const [i,image] of (r.images||[]).entries()){
        const asset=await storeImage(job,image,'images/chapter-'+s.records.length+'-page-'+index+'-'+i+'.jpg');
        assets.push(asset);
        body=body.replaceAll('src="'+image.token+'"','src="'+asset.name+'"');
      }
      await write(job.dir,name,body);
      a.pages.push({file:name,url:actual,hash,bodyHash:await digest(body),textLength:r.textLength,images:assets});
      await save(job);
    }
    await previewCached(job);
    logEvent('cache','page-checkpoint',{url:actual,pageNumber:index+1,images:r.images?.length||0});
    progress(s);
    index++;
    if(step.page){
      await sleep(300);
      try{r=await advancePage(step.page,c,hash,r.url);continue;}
      catch(e){
        const same=e.unchanged;
        if(!same||!canConfirmEnd(c.mode,remaining,s.pending.length,index,a.pages.length,same,step.page)||
          !canConfirmEnd(c.mode,remaining,s.pending.length,index,a.pages.length,r,step.page))throw e;
        if(!same.nextPage&&!same.nextChapter&&!same.nextUnknown){
          a.endConfirmation='next-control-disappeared-after-click';
        }else{
          await confirmDirectoryEnd(same,c,index);
          a.endConfirmation='user-confirmed-final-page';
        }
        r=same;step={page:null,chapter:''};
      }
    }
    if(!step.page){
      if(index!==a.pages.length)throw Error('当前分页数量少于已缓存的数量');
      if(r.pageTotal!==null&&index!==r.pageTotal)throw Error('实际页数与网页显示的总页数不一致');
      if(c.mode==='chain'&&step.chapter&&(s.records.some(x=>x.url===step.chapter)||step.chapter===requested))throw Error('章节链接循环');
      s.records.push({url:requested,title:a.title,pages:a.pages,...(a.endConfirmation?{endConfirmation:a.endConfirmation}:{})});
      s.pending.shift();s.initialized=true;s.active=null;
      if(c.mode==='chain'&&step.chapter)s.pending.push(step.chapter);
      await save(job);return;
    }
  }
}
async function inspect(c){
  if(c.mode==='reader'||c.mode==='comic'){
    const r=await readerSnapshot(c).catch(()=>null);
    if(el('native-epub-panel'))el('native-epub-panel').hidden=false;
    if(el('reader-name')&&!el('reader-name').value)el('reader-name').value=r?.title||'';
    say('已选择阅读器模式，请点击开始导出。');return;
  }
  nativeEpub=null;if(el('native-epub-panel'))el('native-epub-panel').hidden=true;
  let r;
  try{r=await readPage(c.url,c,c.mode==='directory');}
  catch(e){
    if(c.mode!=='directory'||!/未识别到章节目录/.test(e.message))throw e;
    // Direct chapter/reader URL, rather than a catalog.
    let sample;
    try{sample=await readerSnapshot(c);}catch(err){
      if(/权限|登录|验证|归档|跳出/.test(err.message))throw err;
      throw e;
    }
    nativeEpub={key:catalogKey(c),url:c.url,title:sample.title,direct:true};
    catalog={key:catalogKey(c),title:sample.title,chapters:[{url:c.url,title:sample.title}]};
    selection=new Set([c.url]);renderSelection();
    say('已自动识别'+(sample.mediaKind==='comic'?'漫画':'小说')+'阅读页，点击开始导出。');
    return;
  }
  const visited=new Set([c.url]);
  let followed=0;
  while(c.mode==='directory'&&r.kind==='directory-entry'){
    const target=new URL(r.directoryUrl);
    target.hash='';
    if(!/^https?:$/.test(target.protocol)||target.origin!==c.origin||target.username||target.password||visited.has(target.href)||followed>=3)
      throw Error('目录入口循环、跨站或超出跳转限制，请手动打开完整目录');
    visited.add(target.href);followed++;
    say('已识别书籍目录入口，正在打开：'+target.href);
    r=await readPage(target.href,c,true);
  }
  if(r.kind==='native-epub'){
    nativeEpub={key:catalogKey(c),url:r.url,title:r.title,volumes:r.volumes};
    catalog={key:catalogKey(c),directoryUrl:r.url,title:r.title,chapters:r.volumes.map(v=>({url:r.url+'#miniux-volume-'+v.index,title:v.title,volume:v.title,index:v.index}))};
    selection=new Set(catalog.chapters.map(x=>x.url));
    renderSelection();
    say('识别到 '+r.volumes.length+' 卷。选择需要的卷后点击开始导出，自动打开阅读器并翻页。');
    return;
  }
  if(r.chapters){
    const previous=hasCatalog(c)?selection:new Set();
    catalog={key:catalogKey(c),directoryUrl:r.url,title:r.title,language:r.language,chapters:r.chapters,cover:r.cover};
    selection=new Set(r.chapters.filter(x=>previous.has(x.url)).map(x=>x.url));
    renderSelection();
    say('识别到 '+r.chapters.length+' 个章节链接，'+groupChapters(r.chapters).length+' 个分组。\n识别方式：'+({manual:'手动选择器','known-container':'已知目录结构','structural-fallback':'DOM 结构推断（请核对目录范围）'}[r.directoryStrategy]||'自动识别')+(followed?'\n已从书籍详情页进入目录：'+r.url:'')+'\n请在上方勾选要导出的卷或章节。');
  }
  else say('章节标题：'+r.title+'\n正文长度：'+r.textLength+' 字符\n下一章：'+(r.next||'未检测到')+'\n请在阅读标签页核对正文。');
}
const safeName=s=>s.replace(/[\\/:*?"<>|]/g,'_').replace(/^[. ]+|[. ]+$/g,'').slice(0,110)||'Web book';
async function readCachedBody(job,record){
  const parts=[];
  for(const page of record.pages){
    if(paused)throw Error('用户暂停');
    const body=await (await file(job.dir,page.file)).text();
    if(await digest(body)!==page.bodyHash)throw Error('缓存分页损坏');
    parts.push(body);
  }
  return parts.join('\n');
}
const preview=createPreview(document,async ({job,page})=>{
  const body=await (await file(job.dir,page.file)).text();
  if(await digest(body)!==page.bodyHash)throw Error('缓存分页损坏');
  return el('clean-promotions')?.checked!==false?cleanChapter(body).html:body;
},readImage);
async function previewCached(job){
  // Limit to the first three pages. No extra site requests and no full book retained in memory.
  let n=0;
  for(const record of [...job.s.records,...(job.s.active?[job.s.active]:[])]){
    for(const page of record.pages){
      if(n++>=3)return;
      try{await preview.add(job,record.title,page);}catch(e){console.warn('Preview unavailable',e);}
    }
  }
}
async function volumeCover(job,c,candidate,index){
  if(!candidate)return null;
  const asset=candidate.asset;
  // The illustration stays intact in its original chapter. Only the separate
  // cover image is cropped, and only for a visually verified jacket layout.
  const bytes=await readImage(job,asset);
  let bitmap;
  try{
    bitmap=await createImageBitmap(new Blob([bytes],{type:'image/jpeg'}));
    let crop=jacketCrop(c.url,bitmap.width,bitmap.height);
    if(!crop&&bitmap.width<300&&candidate.alternate){
      const second=await createImageBitmap(new Blob([await readImage(job,candidate.alternate)],{type:'image/jpeg'}));
      const secondCrop=jacketCrop(c.url,second.width,second.height,true);
      if(secondCrop){bitmap.close();bitmap=second;crop=secondCrop;}else second.close();
    }
    if(!crop)return asset;
    const canvas=document.createElement('canvas');
    canvas.width=crop[1]-crop[0];canvas.height=bitmap.height;
    canvas.getContext('2d').drawImage(bitmap,crop[0],0,canvas.width,canvas.height,0,0,canvas.width,canvas.height);
    return await storeImage(job,{source:asset.source,data:canvas.toDataURL('image/jpeg',0.95)},'images/volume-cover-'+index+'.jpg');
  }finally{bitmap?.close();}
}
async function packageBook(job,c,partial=false){
  const s=job.s,clean=el('clean-promotions')?.checked!==false;
  const split=!!el('split-volumes')?.checked&&c.mode==='directory';
  const counts=new Map();
  if(clean){
    for(const [i,r] of s.records.entries()){
      if(paused)throw Error('用户暂停');
      say('检查重复推广文字 '+(i+1)+' / '+s.records.length);
      scanPromotions(await readCachedBody(job,r),counts);
    }
  }
  const base=c.mode==='directory'&&catalog?.title?catalog.title:s.title;
  const groups=split?groupChapters(catalog.chapters).map(g=>({
    title:g.title,records:g.chapters.map(x=>s.records.find(r=>r.url===x.url)).filter(Boolean),total:g.chapters.length
  })).filter(g=>g.records.length):[{title:s.scopeLabel,records:s.records,total:s.records.length}];
  if(!groups.length||groups.reduce((n,g)=>n+g.records.length,0)!==s.records.length)throw Error('分卷与缓存章节数量不匹配');
  const allGroups=c.mode==='directory'?groupChapters(catalog.chapters):[];
  const selectedGroups=allGroups.filter(g=>g.chapters.some(x=>s.records.some(r=>r.url===x.url)));
  const perVolume=split||selectedGroups.length===1&&allGroups.length>1;
  const candidates=groups.map(g=>perVolume?coverCandidate({records:g.records.map(r=>({...r,catalogTitle:s.chapterTitles?.[r.url]}))}):null);
  const coverKeys=new Map();
  for(const candidate of candidates)if(candidate){
    const k=candidate.asset.hash||candidate.asset.source;
    if(k)coverKeys.set(k,(coverKeys.get(k)||0)+1);
  }
  const outputs=[],used=new Set();
  let removedTotal=0;
  for(const [i,g] of groups.entries()){
    if(paused)throw Error('用户暂停');
    const scope=(split?g.title+(g.records.length===g.total?'':'（选定'+g.records.length+'章）'):s.scopeLabel)+(partial?'（缓存部分）':'');
    const title=split?base+' — '+scope:s.title+(partial?'（缓存部分）':'');
    let filename=safeName(title)+(c.mode==='chain'?'（范围未核实）':'')+'.epub';
    if(used.has(filename))filename=safeName(title)+'-'+(i+1)+'.epub';
    used.add(filename);
    const handle=await job.dir.getFileHandle((partial?'partial':'export')+'-volume-'+i+'.epub',{create:true});
    const writer=await handle.createWritable();
    const cleanup={enabled:clean,removedParagraphs:0,chapters:[]};
    const book={...s,title,scopeLabel:scope,partial,id:split?s.id+':volume:'+encodeURIComponent(g.title):s.id,cleanup};
    if(perVolume){
      const candidate=candidates[i],k=candidate?.asset.hash||candidate?.asset.source;
      const first=allGroups[0]?.title===(split?g.title:selectedGroups[0]?.title);
      const unique=candidate&&(!k||coverKeys.get(k)===1)&&
        (first||!s.cover?.hash||candidate.asset.hash!==s.cover.hash);
      book.cover=unique?await volumeCover(job,c,candidate,i):first?s.cover:null;
      book.coverSource=unique?candidate.kind:book.cover?'catalog-first-volume':null;
      book.coverWarning=book.cover?null:'未找到该卷独立封面；不使用其他卷封面';
    }
    try{
      say('正在生成 '+(i+1)+' / '+groups.length+'：'+title);
      await buildEpub(writer,book,g.records,async j=>{
        const body=await readCachedBody(job,g.records[j]);
        if(!clean)return body;
        const result=cleanChapter(body,counts);
        cleanup.removedParagraphs+=result.removed.length;
        if(result.removed.length)cleanup.chapters.push({url:g.records[j].url,removed:result.removed});
        return result.html;
      },asset=>readImage(job,asset));
      await writer.close();
    }catch(e){await writer.abort().catch(()=>{});throw e;}
    removedTotal+=cleanup.removedParagraphs;
    outputs.push({name:filename,read:()=>handle.getFile()});
  }
  if(outputs.length===1)return {name:outputs[0].name,blob:await outputs[0].read(),removedTotal,volumes:1};
  const handle=await job.dir.getFileHandle((partial?'partial':'export')+'-volumes.zip',{create:true}),writer=await handle.createWritable();
  try{
    say('正在将 '+outputs.length+' 个独立 EPUB 打包为 ZIP');
    await buildZip({write:async bytes=>{if(paused)throw Error('用户暂停');await writer.write(bytes);}},outputs);
    await writer.close();
  }catch(e){await writer.abort().catch(()=>{});throw e;}
  return {name:safeName(base+' — '+outputs.length+'卷'+(partial?'（缓存部分）':''))+'.zip',blob:await handle.getFile(),removedTotal,volumes:outputs.length};
}
async function run(c){
  const job=await load(c),s=job.s;
  await previewCached(job);
  if(s.status==='completed')say('已缓存章节，重新生成 EPUB');
  s.status='running';s.error='';await save(job);
  try{
    if(!s.initialized&&c.mode==='directory'){
      const base={...c};delete base.scope;delete base.directoryOrder;
      if(!hasCatalog(base))throw Error('目录已变化，请重新检查目录');
      const all=catalog.chapters,chosen=new Set(c.scope);
      s.directory=all.map(x=>x.url);s.chapterTitles=Object.fromEntries(all.map(x=>[x.url,x.title]));
      s.pending=selectedChapters(all,chosen).map(x=>x.url);s.expected=s.pending.length;
      s.scopeLabel=scopeLabel(all,chosen);s.title=catalog.title+' — '+s.scopeLabel;s.language=catalog.language;
      if(catalog.cover?.data)s.cover=await storeImage(job,catalog.cover,'images/cover.jpg');
      else s.coverWarning=catalog.cover?.error||'目录页未识别到可见封面';
      s.initialized=true;await save(job);
    }
    while(s.pending.length){
      if(paused)throw Error('用户暂停');
      progress(s);
      await readChapter(job,c);
      await sleep(300);
    }
    if(paused)throw Error('用户暂停');
    if(s.expected!==null&&s.records.length!==s.expected)throw Error('目录章节数量不匹配');
    s.status='packaging';progress(s);
    const output=await packageBook(job,c);
    if(paused)throw Error('用户暂停');
    const name=output.name,blob=URL.createObjectURL(output.blob);
    try{await chrome.downloads.download({url:blob,filename:name,saveAs:true});}catch(e){URL.revokeObjectURL(blob);throw e;}
    // Keep the file-backed blob URL alive for Chrome's download to finish.
    s.status='completed';await save(job);progress(s);
    logEvent('export','completed',{url:c.url,count:s.records.length,volumes:output.volumes,bytes:output.blob.size});
    el('status').textContent+='\n已生成 '+name+'\n独立 EPUB 数量：'+output.volumes+'\n清理推广段落：'+output.removedTotal+'\n'+(c.mode==='directory'?'已导出选定范围：'+s.scopeLabel+'（'+s.records.length+'章）。未选择的章节没有抓取。导出文件内含分页记录。':'仅完成所发现的下一章链，不能确认覆盖整本书。');
    if(c.mode==='directory')await autoReturn(c);
  }catch(e){logEvent('error','job-stopped',{url:c.url,reason:errorKind(e.message),status:paused?'paused':'failed'});s.status=paused?'paused':'failed';s.error=e.message;await save(job);progress(s);}
}
// Independent cache for each reading session/volume.
async function readerJob(c){
  const name=c.readerName||el('reader-name')?.value.trim();
  if(!name)throw Error('请填写书名及卷名，避免不同卷混入同一缓存');
  return load({...c,mode:c.mode==='comic'||el('reader-comic')?.checked?'comic':'reader',readerName:name});
}
async function readerSnapshot(c,options={}){
  if(paused)throw Error('用户暂停');
  const t=await chrome.tabs.get(tabId);
  if(!t.url||!/^https?:/.test(t.url)||new URL(t.url).origin!==c.origin)throw Error('当前阅读器已跳出所选站点，请重新打开插件');
  if(t.pendingUrl)throw Error('阅读器正在跳转');
  const [{result:r}]=await chrome.scripting.executeScript({target:{tabId},func:inspectReader,args:[{...options,comic:c.mode==='comic'||!!el('reader-comic')?.checked,content:c.content}]});
  if(!r||r.error)throw Error(r?.error||'阅读器没有返回结果');
  if(options.action)return r;
  let snapshot=r;
  // Allow lazy images to load through the page's normal scroll behavior.
  const deadline=Date.now()+25000;
  while(snapshot.pendingImages){
    if(paused)throw Error('用户暂停');
    if(Date.now()>deadline)throw Error('漫画或插图尚未加载完整，已保留缓存');
    await chrome.scripting.executeScript({target:{tabId},func:inspectReader,args:[{action:'reveal',comic:c.mode==='comic',content:c.content}]});
    await sleep(500);
    const [{result:next}]=await chrome.scripting.executeScript({target:{tabId},func:inspectReader,args:[{comic:c.mode==='comic',content:c.content}]});
    if(!next||next.error)throw Error(next?.error||'阅读器未返回正文');
    snapshot=next;
  }
  await resolvePageImages(snapshot);
  return snapshot;
}
async function saveReaderFragment(job,r){
  const s=job.s,hash=await digest(pageFingerprint(r));
  if(s.records.some(x=>x.pages[0].hash===hash))return false;
  // Preserve original mixed image/text order for every media type.
  // Only identical page snapshots are skipped; equal-looking images may be
  // intentional repeated panels and must not erase captions or prose.
  if(r.mediaKind==='comic'||s.mode==='comic')s.mediaKind='comic';
  else if(!s.mediaKind)s.mediaKind='novel';
  const n=s.records.length,assets=[];
  let body=r.html;
  for(const [i,image] of (r.images||[]).entries()){
    const asset=await storeImage(job,image,'images/reader-'+n+'-'+i+'.jpg');
    assets.push(asset);body=body.replaceAll('src="'+image.token+'"','src="'+asset.name+'"');
  }
  const name='reader-'+n+'.html';
  await write(job.dir,name,body);
  const u=new URL(r.url);u.hash='miniux-fragment-'+(n+1);
  s.records.push({url:u.href,title:'阅读片段 '+(n+1),pages:[{file:name,url:r.url,hash,bodyHash:await digest(body),textLength:r.textLength,images:assets}]});
  s.title=job.readerName||el('reader-name')?.value.trim()||s.title;s.language=r.language;s.pending=[];s.initialized=true;s.status='partial';
  await save(job);await previewCached(job);return true;
}
async function collectReader(c,continuous=false,initial=null){
  const job=await readerJob(c);await previewCached(job);job.readerName=c.readerName||el('reader-name')?.value.trim();
  await chrome.tabs.update(tabId,{active:true});
  let r=initial||await readerSnapshot(c),added=0;const visited=new Set();
  while(true){
    if(paused)throw Error('用户暂停，已保存片段保留');
    const hash=await digest(pageFingerprint(r));
    if(visited.has(hash))throw Error('阅读器翻页出现循环，已保留缓存');
    visited.add(hash);
    if(await saveReaderFragment(job,r))added++;
    say('正在读取 '+job.readerName+(job.s.mediaKind==='comic'?'（漫画，保留文字）':'')+'：已保存 '+job.s.records.length+' 个片段');
    if(!continuous||!r.next)break;
    if(visited.size>=10000)throw Error('阅读器单次安全页数上限，已保留缓存');
    await readerSnapshot(c,{action:'next',expected:r.next});
    const deadline=Date.now()+12000;
    let changed=null;
    while(Date.now()<deadline){
      if(paused)throw Error('用户暂停，已保存片段保留');
      await sleep(400);
      let candidate;
      try{candidate=await readerSnapshot(c);}catch(e){
        if(/权限|登录|验证|归档|其他站点|跳出|图片|插图/.test(e.message))throw e;
        continue;
      }
      if(await digest(pageFingerprint(candidate))!==hash){changed=candidate;break;}
    }
    if(!changed)throw Error('翻页后未检测到新正文，已保留缓存');
    r=changed;
  }
  return job;
}
async function exportReader(c,existingJob=null,download=true){
  const job=existingJob||await readerJob(c),s=job.s;
  await previewCached(job);
  if(!s.records.length)throw Error('尚无已保存阅读片段');
  const handle=await job.dir.getFileHandle('reader-partial.epub',{create:true}),writer=await handle.createWritable();
  const clean=el('clean-promotions')?.checked!==false;
  try{
    await buildEpub(writer,{...s,scopeLabel:'可见阅读片段（范围未核实）'},s.records,async i=>{
      const body=await readCachedBody(job,s.records[i]);return clean?cleanChapter(body).html:body;
    },asset=>readImage(job,asset));
    await writer.close();
  }catch(e){await writer.abort().catch(()=>{});throw e;}
  const filename=safeName(s.title)+(s.mediaKind==='comic'||s.mode==='comic'?'（漫画片段）':'（阅读片段）')+'.epub';
  const output=await handle.getFile();
  if(!download)return {name:filename,read:async()=>output};
  const blob=URL.createObjectURL(output);
  try{await chrome.downloads.download({url:blob,filename,saveAs:true});}catch(e){URL.revokeObjectURL(blob);throw e;}
  say('已生成 '+filename+'，共 '+s.records.length+' 个阅读片段；不是已核实完整的整卷 EPUB。');
}
async function runNative(c){
  const entry=nativeEpub;
  if(!entry||entry.key!==catalogKey(c))throw Error('请重新识别目录');
  const chosen=catalog.chapters.filter(v=>selection.has(v.url));
  if(!chosen.length)throw Error('请至少选择一卷');
  if(entry.direct){
    const directConfig={...c,readerName:entry.title};
    const job=await collectReader(directConfig,true);
    await exportReader(directConfig,job);
    return;
  }
  const detailTab=tabId,outputs=[];
  for(const v of chosen){
    if(paused)throw Error('用户暂停，缓存保留');
    tabId=detailTab;
    // Reload detail before each volume to reset any same-page reader modal.
    const fresh=await readPage(entry.url,c,true,true);
    if(fresh.kind!=='native-epub'||JSON.stringify(fresh.volumes)!==JSON.stringify(entry.volumes))throw Error('书籍分卷入口发生变化，请重新识别');
    say('打开 '+v.title+' …');
    const [{result:opened}]=await chrome.scripting.executeScript({target:{tabId},func:inspectPage,args:[{...c,directory:true,openNative:{index:v.index,title:v.title,count:entry.volumes.length}}]});
    if(opened?.kind!=='native-opened')throw Error(opened?.error||'无法打开该卷');
    const deadline=Date.now()+20000;
    let initial=null,lastError='';
    while(Date.now()<deadline){
      if(paused)throw Error('用户暂停');
      await sleep(400);
      if(chrome.tabs.query){
        const related=(await chrome.tabs.query({})).filter(t=>t.openerTabId===detailTab&&t.active&&t.url&&t.url.startsWith(c.origin+'/'));
        if(related.length===1)tabId=related[0].id;
      }
      try{initial=await readerSnapshot(c);break;}catch(e){
        lastError=e.message;
        if(/权限|登录|验证|归档|跳出/.test(lastError))throw e;
      }
    }
    if(!initial)throw Error(v.title+'：阅读器未能提取正文。'+lastError+'；未生成整卷文件。');
    const volumeConfig={...c,readerName:entry.title+' '+v.title,readerIndex:v.index};
    const job=await collectReader(volumeConfig,true,initial);
    outputs.push(await exportReader(volumeConfig,job,false));
    // Return to detail for next selected volume; do not close unrelated tabs.
    tabId=detailTab;
  }
  if(outputs.length===1){
    const blob=URL.createObjectURL(await outputs[0].read());
    await chrome.downloads.download({url:blob,filename:outputs[0].name,saveAs:true});
  }else{
    const bundle=await load({...c,mode:'reader-bundle',scope:chosen.map(x=>x.index)});
    const handle=await bundle.dir.getFileHandle('reader-volumes.zip',{create:true}),writer=await handle.createWritable();
    try{await buildZip(writer,outputs);await writer.close();}catch(e){await writer.abort().catch(()=>{});throw e;}
    const blob=URL.createObjectURL(await handle.getFile());
    await chrome.downloads.download({url:blob,filename:safeName(entry.title)+'（未核实整卷）.zip',saveAs:true});
  }
  say('已导出 '+outputs.length+' 卷的可读取内容；动态阅读器无法独立证明整卷完整性，文件已标记为片段。');
  await autoReturn(c);
}
function cachedRecords(s){
  return [...s.records,...(s.active?.pages?.length?[{...s.active,title:(s.active.title||s.chapterTitles?.[s.active.url]||'当前章节')+'（未完成）',partial:true}]:[])];
}
async function exportCached(c){
  if(nativeEpub){
    const entry=nativeEpub;
    const chosen=catalog.chapters.filter(v=>selection.has(v.url));
    const configs=entry.direct?[{...c,readerName:entry.title}]:chosen.map(v=>({...c,readerName:entry.title+' '+v.title,readerIndex:v.index}));
    const outputs=[];let pages=0;
    for(const config of configs){
      const job=await readerJob(config);
      if(!job.s.records.length)continue;
      pages+=job.s.records.length;
      outputs.push(await exportReader(config,job,false));
    }
    if(!outputs.length)throw Error('所选范围暂无已缓存内容');
    let output,name;
    if(outputs.length===1){output=await outputs[0].read();name=outputs[0].name;}
    else{
      const bundle=await load({...c,mode:'reader-partial-bundle',scope:chosen.map(x=>x.index)});
      const handle=await bundle.dir.getFileHandle('cached-volumes.zip',{create:true}),writer=await handle.createWritable();
      try{await buildZip(writer,outputs);await writer.close();}catch(e){await writer.abort().catch(()=>{});throw e;}
      output=await handle.getFile();name=safeName(entry.title)+'（缓存部分）.zip';
    }
    const blob=URL.createObjectURL(output);
    try{await chrome.downloads.download({url:blob,filename:name,saveAs:true});}catch(e){URL.revokeObjectURL(blob);throw e;}
    say('已导出 '+outputs.length+' 卷的 '+pages+' 个缓存片段，续传进度不变。');
    return;
  }
  if(c.mode==='reader'||c.mode==='comic'){await exportReader(c);return;}
  const scoped=c.scope?c:selectedConfig(c),job=await load(scoped),records=cachedRecords(job.s);
  if(!records.length)throw Error('当前选择范围暂无已缓存内容，请保持原来的勾选范围');
  const snapshot={...job,s:{...job.s,records}};
  const output=await packageBook(snapshot,scoped,true);
  if(paused)throw Error('用户暂停');
  const blob=URL.createObjectURL(output.blob);
  try{await chrome.downloads.download({url:blob,filename:output.name,saveAs:true});}catch(e){URL.revokeObjectURL(blob);throw e;}
  say('已导出缓存：'+output.name+'\n完整章节 '+job.s.records.length+' 章'+(job.s.active?.pages?.length?'，另含未完成章节的 '+job.s.active.pages.length+' 个已保存分页':'')+'。\n原有续传进度未改变。');
}
async function returnToDirectory(c){
  const target=catalog?.directoryUrl;
  if(!target||!sameSite(target,c.origin))return false;
  const t=await chrome.tabs.get(tabId);
  if(stripUrl(t.url)!==stripUrl(target))await chrome.tabs.update(tabId,{url:target});
  else if(nativeEpub&&!nativeEpub.direct)await chrome.tabs.reload(tabId);
  return true;
}
async function autoReturn(c){
  try{if(await returnToDirectory(c))el('status').textContent+='\n已返回目录。';}
  catch(e){el('status').textContent+='\n返回目录失败：'+e.message;}
}
function controls(b){running=b;if(el('export-cached'))el('export-cached').disabled=b;if(el('quick-unit'))el('quick-unit').disabled=b;if(el('return-directory'))el('return-directory').hidden=b||!catalog?.directoryUrl;el('pause').hidden=!b;for(const x of el('selection').querySelectorAll('input,button'))x.disabled=b;el('inspect').disabled=b;el('start').disabled=b;el('reset').disabled=b;el('pause').disabled=!b;for(const id of ['url','mode','toc','content','title','clean-promotions','split-volumes','reader-name','reader-capture','reader-run','reader-export','reader-mode','comic-mode','reader-comic','native-epub-open','professional-toggle'])if(el(id))el(id).disabled=b;}
function launch(action,withScope=false,localOnly=false){
  if(running)return;
  let c;try{c=config();if(withScope)c=selectedConfig(c);}catch(e){say(e.message);return;}
  paused=false;controls(true);logEvent('cache','action-start',{url:c.url,mode:c.mode,count:c.scope?.length||0});
  (async()=>{try{
    if(!localOnly)await permission(c);
    const id=await key(c);
    await navigator.locks.request('web-epub:'+id,{ifAvailable:true},async lock=>{if(!lock)throw Error('另一个窗口正在处理这本书');await action(c);});
  }catch(e){logEvent('error','action-failed',{url:c.url,reason:errorKind(e.message)});say(e.message);}finally{controls(false);}})();
}
let professional=false;
if(el('professional-toggle'))el('professional-toggle').onclick=()=>{
  if(running)return;
  professional=!professional;
  el('professional-toggle').setAttribute('aria-pressed',String(professional));
  el('professional-toggle').textContent=professional?'退出专业模式':'专业模式';
  el('advanced').hidden=!professional;
  if(!professional){
    const changed=el('mode').value!=='directory'||['toc','content','title'].some(id=>el(id).value.trim());
    el('mode').value='directory';
    for(const id of ['toc','content','title'])el(id).value='';
    el('clean-promotions').checked=true;el('split-volumes').checked=true;
    if(el('reader-comic'))el('reader-comic').checked=false;
    if(el('native-epub-panel'))el('native-epub-panel').hidden=true;
    if(changed){catalog=null;nativeEpub=null;selection.clear();renderSelection();say('已恢复自动识别，请重新识别目录。');}
  }
};
if(el('return-directory'))el('return-directory').onclick=()=>launch(async c=>{
  if(await returnToDirectory(c))say('已返回目录，已保存进度不变。');
});
if(el('export-cached'))el('export-cached').onclick=()=>launch(exportCached,!nativeEpub,true);
el('inspect').onclick=()=>{if(!running)preview.reset();launch(inspect);};
if(el('native-epub-open'))el('native-epub-open').onclick=()=>launch(async c=>{
  if(nativeEpub&&nativeEpub.key!==catalogKey(c))throw Error('页面已变化，请重新检查');
  const tab=await chrome.tabs.get(tabId);
  if(!tab.url||new URL(tab.url).origin!==c.origin)throw Error('阅读标签页已跳出所选站点，请重新检查');
  await chrome.tabs.update(tabId,{active:true});
  if(tab.windowId!=null)await chrome.windows.update(tab.windowId,{focused:true});
  say('已切换到原网页，请打开所需卷的阅读器，再使用读取按钮。');
});
el('start').onclick=()=>{
  if(!running)preview.reset();
  const mode=el('mode').value;
  if(mode==='reader'||mode==='comic'){
    launch(async c=>{const job=await collectReader(c,true);if(!paused)await exportReader(c,job);});
  }else if(nativeEpub)launch(runNative);
  else launch(run,true);
};
if(el('reader-mode'))el('reader-mode').onclick=()=>{el('native-epub-panel').hidden=false;el('reader-comic').checked=false;el('native-epub-message').textContent='动态阅读器：读取当前打开的阅读界面。';};
if(el('comic-mode'))el('comic-mode').onclick=()=>{el('native-epub-panel').hidden=false;el('reader-comic').checked=true;el('native-epub-message').textContent='漫画模式：打开漫画阅读页，按顺序保存已显示的漫画大图；长条漫画可滚动续存。';};
if(el('reader-capture'))el('reader-capture').onclick=()=>launch(c=>collectReader(c,false));
if(el('reader-run'))el('reader-run').onclick=()=>launch(c=>collectReader(c,true));
if(el('reader-export'))el('reader-export').onclick=()=>launch(exportReader);

el('pause').onclick=()=>{paused=true;el('pause').disabled=true;say('正在暂停，已保存的章节不会丢失。');};
el('reset').onclick=()=>{if(confirm('清除本书已缓存章节？'))launch(async c=>{const j=await load(c);await j.root.removeEntry(j.id,{recursive:true});say('所选范围缓存已清除');},true);};

for(const id of ['url','mode','toc','content','title'])el(id).addEventListener('change',()=>{
  preview.reset();catalog=null;nativeEpub=null;selection.clear();renderSelection();
  if(el('native-epub-panel'))el('native-epub-panel').hidden=!['reader','comic'].includes(el('mode').value);
  if(el('reader-comic'))el('reader-comic').checked=el('mode').value==='comic';
});

if(el('debug-save'))el('debug-save').onclick=async()=>{
  const selected=categories.filter(k=>el('debug-'+k)?.checked);
  if(!selected.length){el('debug-status').textContent='至少选择一类日志';return;}
  const report=exportLog(selected),url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));
  try{await chrome.downloads.download({url,filename:'miniux-debug-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json',saveAs:true});el('debug-status').textContent='已提交 '+report.events.length+' 条日志供保存';}
  catch(e){URL.revokeObjectURL(url);el('debug-status').textContent='日志保存失败';}
};
if(el('debug-clear'))el('debug-clear').onclick=()=>{if(confirm('清除本地调试日志？不影响书籍缓存。')){clearLog();el('debug-status').textContent='已清空日志';}};
