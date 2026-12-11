import assert from 'node:assert/strict';
const origin='https://example.test',A=origin+'/a',B=origin+'/b',index=origin+'/index',detail=origin+'/detail';
class Element{
  constructor(tag=''){this.tag=tag;this.value='';this.disabled=false;this.textContent='';this.children=[];}
  append(...x){this.children.push(...x);}
  replaceChildren(){this.children=[];}
  setAttribute(){}
  addEventListener(){}
  querySelectorAll(){return [];}
}
const input=Object.fromEntries(['url','mode','toc','content','title','progress','status','inspect','start','pause','reset','selection','chapter-groups','selection-count','select-all','select-none','image-permission','image-import-panel','image-files','image-import-message','clean-promotions','split-volumes','end-confirm-panel','end-confirm','end-view','end-cancel','quick-unit','quick-range','quick-apply','export-cached','return-directory'].map(k=>[k,new Element()]));
input.url.value=detail;input.mode.value='directory';input['clean-promotions'].checked=true;
globalThis.document={getElementById:k=>input[k],createElement:t=>new Element(t),createTextNode:t=>t};
globalThis.location={search:'?tab=1'};
const dirs=new Map();let files=new Map();
class Dir{
  async getDirectoryHandle(k){if(!dirs.has(k))dirs.set(k,{dir:new Dir(),files:new Map()});const d=dirs.get(k);files=d.files;return d.dir;}
  async getFileHandle(k,opts){if(!files.has(k)&&!opts?.create)throw new DOMException('missing','NotFoundError');return {
    getFile:async()=>new Blob([files.get(k)]),
    createWritable:async()=>{let parts=[];return {write:async data=>parts.push(data),close:async()=>files.set(k,new Blob(parts)),abort:async()=>{}}}
  };}
}
Object.defineProperty(globalThis,'navigator',{value:{storage:{getDirectory:async()=>new Dir()},locks:{request:async(n,o,fn)=>fn({})}}});
let directoryStillLoading=true,url=detail,page=1, fail=true, downloaded=false, challenge=false, focused=0, clicks=0, imageChapter=false, imagePermission=false, imageFailure=false, imageRequests=0, snapshotHasImage=false, snapshots=0;const navigations=[];let lastFilename='';let stalledEnd=false,stallClicked=false,clockOffset=0;const realNow=Date.now;Date.now=()=>realNow()+(stallClicked?(clockOffset+=10000):0);
const base={pageNumber:null,pageTotal:null,nextPage:null,nextChapter:null,nextUnknown:null,language:'zh'};
globalThis.chrome={
  permissions:{contains:async()=>imagePermission,request:async({permissions})=>{if(permissions?.includes("pageCapture"))imagePermission=true;return true;}},
  tabs:{get:async()=>({id:1,url,status:directoryStillLoading&&(url===detail||url===index)?'loading':'complete'}),update:async(_,o)=>{if(o.active)focused++;if(o.url){url=o.url;page=1;navigations.push(url);}},reload:async()=>{page=1;},create:async o=>{url=o.url;page=1;navigations.push(url);return {id:1,url,status:'complete'};}},
  scripting:{executeScript:async ({func,args})=>{
    if(func.name==='clickNextPage'){clicks++;if(stalledEnd&&url===B)stallClicked=true;else page++;return [{result:true}];}
    if(challenge&&url===A&&page===1)return [{result:{url,kind:'verification',error:'需要人工完成网站安全验证'}}];
    if(args[0].directory&&url===detail)return [{result:{...base,url,kind:'directory-entry',directoryUrl:index}}];
    if(args[0].directory)return [{result:{...base,url,title:'Fixture',cover:{data:'data:image/jpeg;base64,/9j/AA==',source:index+'/cover.jpg'},chapters:[{url:A,title:'第一卷 A'},{url:B,title:'第二卷 插图'}]}}];
    if(url===B&&imageChapter)return [{result:{...base,url,title:'B',html:'<img src="miniux-image-0.jpg"/>',textLength:0,images:[{token:'miniux-image-0.jpg',source:'https://pictures.test/'+(snapshotHasImage?'q.jpg':'p.jpg'),needsDownload:true}],pageNumber:stalledEnd?null:1,pageTotal:stalledEnd?null:1,nextPage:stalledEnd?{kind:'click',index:0}:null}}];
    if(url===A&&page===2&&fail)return [{result:{error:'网页提示：书籍下架通知'}}];
    return [{result:{...base,url,title:url===A?'A':'B',html:'<p>'+((url===A?'A':'B')+' page '+page+' ').repeat(20)+'</p>',pageNumber:page,pageTotal:url===A?3:1,
      nextPage:url===A&&page<3?{kind:'click',index:0}:null,nextChapter:url===A&&page===3?{kind:'url',url:B}:null}}];
  }},
  pageCapture:{saveAsMHTML:async()=>{snapshots++;return new Blob(['MIME-Version: 1.0\r\nContent-Type: multipart/related; boundary="fixture"\r\n\r\n--fixture\r\nContent-Type: text/html\r\n\r\n<html></html>\r\n'+(snapshotHasImage?'--fixture\r\nContent-Type: image/jpeg\r\nContent-Transfer-Encoding: base64\r\nContent-Location: https://pictures.test/q.jpg\r\n\r\n/9j/2Q==\r\n':'')+'--fixture--\r\n']);}},
  downloads:{download:async({filename})=>{downloaded=true;lastFilename=filename;}}
};
globalThis.fetch=async()=>{imageRequests++;return imageFailure?new Response('denied',{status:403}):new Response(new Uint8Array([255,216,255,217]),{headers:{'Content-Type':'image/jpeg'}});};
globalThis.createImageBitmap=async()=>({width:1,height:1,close(){}});
globalThis.FileReader=class{async readAsDataURL(blob){this.result='data:image/jpeg;base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64');this.onload();}};
await import('../app.js');
async function wait(){for(let i=0;i<150;i++){if(!input.start.disabled)return;await new Promise(r=>setTimeout(r,100));}throw Error('timeout: '+input.status.textContent);}
input.inspect.onclick();await wait();
assert.ok(navigations.includes(index));assert.match(input.status.textContent,/已从书籍详情页进入目录/);
directoryStillLoading=false;console.log('Directory ready while peripheral resources remain loading: passed.');
input['select-all'].onclick();
input.start.onclick();await wait();
let s=JSON.parse(await files.get('progress.json').text());
assert.equal(s.status,'failed');assert.equal(s.active.pages.length,1);assert.equal(s.records.length,0);assert.equal(downloaded,false);
const beforePartial=await files.get('progress.json').text();
const navCount=navigations.length;
input['export-cached'].onclick();await wait();
assert.equal(downloaded,true);assert.match(lastFilename,/缓存部分/);
assert.equal(await files.get('progress.json').text(),beforePartial);
assert.equal(navigations.length,navCount);
assert.ok(files.has('partial-volume-0.epub'));
const partialText=new TextDecoder().decode(await files.get('partial-volume-0.epub').arrayBuffer());
assert.match(partialText,/未完成/);assert.match(partialText,/"partial": true/);
downloaded=false;
console.log('Partial export: saved active page, incomplete label, untouched resume state, no navigation passed.');

fail=false;challenge=true;input.start.onclick();
for(let i=0;i<50&&!input.status.textContent.includes('等待网站安全验证');i++)await new Promise(r=>setTimeout(r,100));
assert.ok(input.status.textContent.includes('等待网站安全验证'));
assert.ok(focused>0);assert.equal(downloaded,false);
const beforeClicks=clicks;const beforeNav=navigations.length;
await new Promise(r=>setTimeout(r,1200));
assert.equal(clicks,beforeClicks);assert.equal(navigations.length,beforeNav);
s=JSON.parse(await files.get('progress.json').text());assert.equal(s.active.pages.length,1);assert.equal(s.records.length,0);
challenge=false;await wait();
console.log('Localized verification: manual wait, no navigation or clicks or saved challenge, automatic resume passed.');
s=JSON.parse(await files.get('progress.json').text());
assert.equal(s.status,'completed',input.status.textContent);assert.equal(s.records.length,2);assert.equal(s.records[0].pages.length,3);assert.equal(s.records[1].pages.length,1);assert.equal(downloaded,true);
assert.ok((await files.get('export-volume-0.epub').arrayBuffer()).byteLength>1000);
console.log('Mock Chrome integration: failure on page 2, resume, 3+1 pages grouped into 2 EPUB chapters passed.');

input['quick-unit'].value='volume';input['quick-range'].value='1';
input['quick-apply'].onclick();
assert.match(input['selection-count'].textContent,/已选 1 \/ 2/);
input['quick-range'].value='99';input['quick-apply'].onclick();
assert.match(input['selection-count'].textContent,/已选 1 \/ 2/);
console.log('Quick selection: valid volume, invalid range retains selection passed.');
input['select-none'].onclick();
const firstVolume=input['chapter-groups'].children[0].children[0].children[0];
firstVolume.checked=true;firstVolume.onchange();
navigations.length=0;downloaded=false;
input.start.onclick();await wait();
s=JSON.parse(await files.get('progress.json').text());
assert.equal(s.status,'completed',input.status.textContent);
assert.equal(s.expected,1);assert.equal(s.records.length,1);assert.equal(s.records[0].pages.length,3);
assert.equal(s.scopeLabel,'第一卷');assert.ok(s.title.endsWith('第一卷'));
assert.ok(!navigations.includes(B));assert.equal(downloaded,true);
assert.equal(dirs.size,2);
console.log('First-volume-only UI selection: all 3 pages exported, second volume not visited, separate cache passed.');

// Same schema/cache: a failed illustration leaves all completed text intact.
input['select-all'].onclick();
const oldKey=[...dirs.keys()][0];
const old=dirs.get(oldKey).files;
let state=JSON.parse(await old.get('progress.json').text());
state.records=state.records.slice(0,1);state.pending=[B];state.active=null;state.status='failed';
old.set('progress.json',new Blob([JSON.stringify(state)]));
imageChapter=true;imageFailure=true;downloaded=false;navigations.length=0;
input.start.onclick();
for(let i=0;i<50&&!input['image-permission'].onclick;i++)await new Promise(r=>setTimeout(r,100));
assert.ok(input['image-permission'].onclick);
input['image-permission'].onclick();
for(let i=0;i<50&&!input['image-files'].onchange;i++)await new Promise(r=>setTimeout(r,100));
assert.ok(input['image-files'].onchange);assert.match(input['image-import-message'].textContent,/快照未包含/);
state=JSON.parse(await old.get('progress.json').text());
assert.equal(state.records.length,1);assert.equal(downloaded,false);
const deniedRequests=imageRequests;
input['image-files'].files=[new File([new Uint8Array([255,216,255,217])],'wrong.jpg',{type:'image/jpeg'})];
await input['image-files'].onchange();
assert.match(input['image-import-message'].textContent,/未匹配/);assert.equal(downloaded,false);
input['image-files'].files=[new File([new Uint8Array([255,216,255,217])],'p.jpg',{type:'image/jpeg'})];
await input['image-files'].onchange();await wait();
assert.equal(imageRequests,deniedRequests);
state=JSON.parse(await old.get('progress.json').text());
assert.equal(state.status,'completed',input.status.textContent);assert.equal(state.records.length,2);
assert.equal(state.records[1].pages[0].images.length,1);assert.equal(downloaded,true);
assert.ok(!navigations.includes(A));assert.equal(dirs.size,2);
console.log('Missing archive image: local import, wrong filename rejection, no image network requests, prior text and embedded image passed.');
assert.equal(imageRequests,0);assert.equal(snapshots,2);


state.records=state.records.slice(0,1);state.pending=[B];state.active=null;state.status='failed';
old.set('progress.json',new Blob([JSON.stringify(state)]));
snapshotHasImage=true;downloaded=false;navigations.length=0;
input.start.onclick();await wait();
state=JSON.parse(await old.get('progress.json').text());
assert.equal(state.status,'completed',input.status.textContent);
assert.equal(state.records.length,2);assert.equal(state.records[1].pages[0].images.length,1);
assert.equal(downloaded,true);assert.equal(url,index);assert.equal(snapshots,3);assert.equal(imageRequests,0);
assert.ok(!navigations.includes(A));assert.equal(dirs.size,2);
console.log('Native page snapshot image extraction, no independent network requests, existing text cache reused passed.');

// Re-export existing complete cache as two independent volumes, with no navigation.
input['split-volumes'].checked=true;downloaded=false;navigations.length=0;
input.start.onclick();await wait();
assert.equal(downloaded,true);assert.ok(lastFilename.endsWith('.zip'));
assert.ok(old.has('export-volume-0.epub')&&old.has('export-volume-1.epub')&&old.has('export-volumes.zip'));
assert.equal(navigations.length,0);assert.equal(dirs.size,2);
const zipBytes=new Uint8Array(await old.get('export-volumes.zip').arrayBuffer());
assert.deepEqual([...zipBytes.slice(0,4)],[80,75,3,4]);
// Both EPUBs use distinct cover assets; the original illustration is retained.
function entries(bytes){
  const result=new Map(),view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  for(let i=0;i+30<=bytes.length&&view.getUint32(i,true)===0x04034b50;){
    const n=view.getUint16(i+26,true),x=view.getUint16(i+28,true),size=view.getUint32(i+18,true);
    const name=new TextDecoder().decode(bytes.slice(i+30,i+30+n)),start=i+30+n+x;
    result.set(name,bytes.slice(start,start+size));i=start+size;
  }
  return result;
}
const v1=entries(new Uint8Array(await old.get('export-volume-0.epub').arrayBuffer()));
const v2=entries(new Uint8Array(await old.get('export-volume-1.epub').arrayBuffer()));
assert.ok(v1.has('images/cover.jpg')&&v2.has('images/cover.jpg'));
assert.notDeepEqual(v1.get('images/cover.jpg'),v2.get('images/cover.jpg'));
assert.equal(JSON.parse(new TextDecoder().decode(v2.get('META-INF/miniux-report.json'))).coverSource,'volume-illustration');
assert.deepEqual(v2.get('images/cover.jpg'),v2.get(state.records[1].pages[0].images[0].name));

console.log('Split volume UI: two separate EPUBs in one ZIP, existing cache reused, no network navigation.');

// Emulate an existing cache whose last directory chapter has one saved
// image page and a non-functional next button. No earlier chapter re-read.
state=JSON.parse(await old.get('progress.json').text());
const last=state.records.pop();
state.active={url:B,title:last.title,pages:last.pages};state.pending=[B];state.status='failed';
old.set('progress.json',new Blob([JSON.stringify(state)]));
stalledEnd=true;downloaded=false;navigations.length=0;
input.start.onclick();
for(let i=0;i<100&&!input['end-confirm'].onclick;i++)await new Promise(r=>setTimeout(r,100));
assert.ok(input['end-confirm'].onclick,input.status.textContent);
assert.equal(downloaded,false);
input['end-cancel'].onclick();await wait();stallClicked=false;
state=JSON.parse(await old.get('progress.json').text());
assert.equal(state.records.length,1);assert.equal(state.active.pages.length,1);assert.equal(state.status,'failed');
input.start.onclick();
for(let i=0;i<100&&!input['end-confirm'].onclick;i++)await new Promise(r=>setTimeout(r,100));
assert.ok(input['end-confirm'].onclick,input.status.textContent);
input['end-confirm'].onclick();await wait();stallClicked=false;Date.now=realNow;
state=JSON.parse(await old.get('progress.json').text());
assert.equal(state.status,'completed',input.status.textContent);
assert.equal(state.records.length,2);assert.equal(state.records[1].pages.length,1);
assert.equal(state.records[1].endConfirmation,'user-confirmed-final-page');
assert.equal(downloaded,true);assert.ok(!navigations.includes(A));assert.equal(dirs.size,2);
console.log('Stalled final button: cancel retains checkpoint, explicit confirmation completes without re-reading earlier chapter.');
