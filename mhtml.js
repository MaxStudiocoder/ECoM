// Read only explicitly requested, already-rendered image resources from a
// Chrome-generated MHTML snapshot. Never execute or persist the page archive.
function headers(block){
  const result=new Map();
  for(const line of block.replace(/\r?\n[ \t]+/g,' ').split(/\r?\n/)){
    const i=line.indexOf(':');if(i>0)result.set(line.slice(0,i).toLowerCase(),line.slice(i+1).trim());
  }
  return result;
}
function splitHeaders(part){
  const m=/\r?\n\r?\n/.exec(part);
  if(!m)return null;
  return [headers(part.slice(0,m.index)),part.slice(m.index+m[0].length)];
}
export function archiveImages(text,sources){
  const out=new Map(), wanted=new Set(sources);
  const top=splitHeaders(text);
  if(!top)throw Error('网页快照格式错误');
  const match=/\bboundary\s*=\s*(?:"([^"]+)"|([^;\s]+))/i.exec(top[0].get('content-type')||'');
  if(!match)throw Error('网页快照缺少 MIME 边界');
  const boundary=match[1]||match[2];
  const marker='--'+boundary;
  const lines=top[1].split(/\r?\n/);
  let part=[];
  const consume=()=>{
    const parsed=splitHeaders(part.join('\n'));part=[];
    if(!parsed)return;
    const [h,body]=parsed;
    const location=h.get('content-location');
    if(!wanted.has(location)||out.has(location))return;
    const type=(h.get('content-type')||'').split(';')[0].trim().toLowerCase();
    if(!/^image\/(?:jpeg|jpg|png|webp|gif|avif|bmp|x-ms-bmp)$/.test(type))return;
    if((h.get('content-transfer-encoding')||'').toLowerCase()!=='base64')return;
    const base64=body.replace(/\s/g,'');
    if(!base64||base64.length>Math.ceil(32*1024*1024/3)*4)return;
    try{
      const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
      if(bytes.length<=32*1024*1024)out.set(location,new Blob([bytes],{type}));
    }catch{}
  };
  let started=false;
  for(const line of lines){
    if(line===marker||line===marker+'--'){
      if(started)consume();
      if(line===marker+'--')break;
      started=true;
    }else if(started)part.push(line);
  }
  return out;
}
