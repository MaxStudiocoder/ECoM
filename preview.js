// Render an isolated, read-only sample of the actual cached export content.
// Never mount arbitrary source HTML or load remote resources in the UI.
export function createPreview(doc,readBody,readAsset){
  const el=id=>doc.getElementById(id),panel=el('preview-panel');
  if(!panel)return {reset(){},async add(){}};
  let samples=[],index=0,revision=0,urls=[];
  const cap=3;
  function clearImages(){for(const url of urls)URL.revokeObjectURL(url);urls=[];}
  function reset(){
    revision++;clearImages();samples=[];index=0;el('preview-paper').replaceChildren();
    panel.hidden=true;el('preview-count').textContent='0 / 0';
  }
  async function render(){
    const rev=++revision,sample=samples[index],paper=el('preview-paper');
    clearImages();paper.replaceChildren();
    el('preview-count').textContent=(index+1)+' / '+samples.length;
    el('preview-prev').disabled=index===0;el('preview-next').disabled=index>=samples.length-1;
    if(!sample)return;
    el('preview-caption').textContent=sample.title||'正文';
    const temp=doc.createDocumentFragment(),created=[];
    try{
      const body=await readBody(sample);
      if(rev!==revision)return;
      const parsed=doc.createElement('template');parsed.innerHTML=body;
      const allowed=new Set('P DIV SPAN H1 H2 H3 H4 H5 H6 BLOCKQUOTE BR HR B I EM STRONG RUBY RT SUP SUB PRE CODE UL OL LI FIGURE FIGCAPTION TABLE TBODY THEAD TR TD TH A'.split(' '));
      const forbidden=new Set('SCRIPT STYLE IFRAME OBJECT EMBED SVG VIDEO AUDIO FORM BUTTON INPUT LINK META BASE TEMPLATE'.split(' '));
      const assets=new Map(sample.page.images.map(a=>[a.name,a]));
      let remaining=40000,images=0,visited=0,truncated=false;
      async function walk(node,parent){
        if(rev!==revision)return;
        if(++visited>5000){truncated=true;return;}
        if(node.nodeType===3){
          const text=node.data.slice(0,remaining);remaining-=text.length;
          if(text)parent.append(doc.createTextNode(text));
          if(text.length<node.data.length)truncated=true;
          return;
        }
        if(node.nodeType!==1||forbidden.has(node.tagName)||node.hidden||node.getAttribute('aria-hidden')==='true')return;
        if(node.tagName==='IMG'){
          const asset=assets.get(node.getAttribute('src'));
          if(!asset||images>=8||asset.byteLength>12000000){truncated=true;return;}
          const bytes=await readAsset(sample.job,asset);
          if(rev!==revision)return;
          const url=URL.createObjectURL(new Blob([bytes],{type:'image/jpeg'}));created.push(url);
          const img=doc.createElement('img');img.src=url;img.alt=node.getAttribute('alt')||'插图';parent.append(img);images++;return;
        }
        const tag=node.tagName==='A'?'span':node.tagName.toLowerCase();
        const target=allowed.has(node.tagName)?doc.createElement(tag):parent;
        if(target!==parent)parent.append(target);
        for(const child of node.childNodes)await walk(child,target);
      }
      for(const node of parsed.content.childNodes)await walk(node,temp);
      if(rev!==revision){for(const url of created)URL.revokeObjectURL(url);return;}
      urls=created;paper.append(temp);
      if(truncated){const p=doc.createElement('p');p.className='preview-note';p.textContent='预览已截取部分内容，完整导出不受影响。';paper.append(p);}
    }catch(e){
      for(const url of created)URL.revokeObjectURL(url);
      if(rev===revision)paper.textContent='预览暂不可用：'+e.message;
    }
  }
  el('preview-prev').onclick=()=>{if(index>0){index--;void render();}};
  el('preview-next').onclick=()=>{if(index<samples.length-1){index++;void render();}};
  async function add(job,title,page){
    if(samples.length>=cap||samples.some(x=>x.job.id===job.id&&x.page.file===page.file))return;
    samples.push({job,title,page});
    panel.hidden=false;
    if(samples.length===1)await render();
    else{el('preview-count').textContent=(index+1)+' / '+samples.length;el('preview-next').disabled=index>=samples.length-1;}
  }
  return {reset,add};
}
