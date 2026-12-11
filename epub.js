const enc=new TextEncoder();
const xml=s=>String(s??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g,'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const table=Uint32Array.from({length:256},(_,i)=>{for(let j=0;j<8;j++)i=(i>>>1)^((i&1)?0xedb88320:0);return i>>>0;});
function crc32(data){let c=0xffffffff;for(const b of data)c=(c>>>8)^table[(c^b)&255];return (c^0xffffffff)>>>0;}
function buf(n){const bytes=new Uint8Array(n);const d=new DataView(bytes.buffer);return {bytes,u16:(o,v)=>d.setUint16(o,v,true),u32:(o,v)=>d.setUint32(o,v,true)};}
// EPUB members stay stored (including the mandatory first mimetype entry).
// Outer multi-volume archives use standard raw DEFLATE, which macOS Archive
// Utility recognizes reliably. Buffer at most one compressed member at a time.
function zipWriter(writer,{compress=false}={}){
  let offset=0;const central=[];
  const write=async b=>{const n=b.byteLength;await writer.write(b);offset+=n;if(offset>=0xffffffff)throw Error('ZIP exceeds ZIP32 limit (4 GiB)');};
  async function entry(name,content){
    const fn=enc.encode(name);
    const data=typeof content==='string'?enc.encode(content.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g,'')):content;
    const isBlob=data instanceof Blob,length=isBlob?data.size:data.length,at=offset;
    if(length>=0xffffffff||fn.length>65535)throw Error('ZIP member exceeds ZIP32 limits');
    let crc;
    if(isBlob){let c=0xffffffff,n=0;for await(const chunk of data.stream()){n+=chunk.byteLength;for(const v of chunk)c=(c>>>8)^table[(c^v)&255];}if(n!==length)throw Error('ZIP member read size mismatch');crc=(c^0xffffffff)>>>0;}
    else crc=crc32(data);
    let payload=data,method=0;
    if(compress){
      const source=isBlob?data:new Blob([data]);
      payload=await new Response(source.stream().pipeThrough(new CompressionStream('deflate-raw'))).blob();
      method=8;
    }
    const payloadBlob=payload instanceof Blob,packed=payloadBlob?payload.size:payload.length;
    if(packed>=0xffffffff)throw Error('ZIP compressed member exceeds ZIP32 limits');
    const needed=method===8?20:10;
    const now=new Date(),year=Math.max(1980,Math.min(2107,now.getFullYear()));
    const date=((year-1980)<<9)|((now.getMonth()+1)<<5)|now.getDate();
    const time=(now.getHours()<<11)|(now.getMinutes()<<5)|(now.getSeconds()>>1);
    const h=buf(30);h.u32(0,0x04034b50);h.u16(4,needed);h.u16(6,0x800);h.u16(8,method);h.u16(10,time);h.u16(12,date);h.u32(14,crc);h.u32(18,packed);h.u32(22,length);h.u16(26,fn.length);
    await write(h.bytes);await write(fn);
    const start=offset;
    if(payloadBlob){for await(const chunk of payload.stream())await write(chunk);}else await write(payload);
    if(offset-start!==packed)throw Error('ZIP member write size mismatch');
    const c=buf(46);c.u32(0,0x02014b50);c.u16(4,0x0314);c.u16(6,needed);c.u16(8,0x800);c.u16(10,method);c.u16(12,time);c.u16(14,date);c.u32(16,crc);c.u32(20,packed);c.u32(24,length);c.u16(28,fn.length);c.u32(38,0x81a40000);c.u32(42,at);central.push([c.bytes,fn]);
  }
  async function finish(){
    if(central.length>65535)throw Error('ZIP32 entry count exceeded');
    const start=offset;for(const pair of central)for(const part of pair)await write(part);
    const size=offset-start,e=buf(22);e.u32(0,0x06054b50);e.u16(8,central.length);e.u16(10,central.length);e.u32(12,size);e.u32(16,start);await write(e.bytes);
  }
  return {entry,finish};
}
export async function buildZip(writer,files){
  const zip=zipWriter(writer,{compress:true});
  for(const file of files)await zip.entry(file.name,await file.read());
  await zip.finish();
}
export async function buildEpub(writer,book,records,readChapter,readImage){
  const {entry,finish}=zipWriter(writer);
  if(!records.length||records.length>65530)throw Error('Invalid chapter count');
  await entry('mimetype','application/epub+zip');
  await entry('META-INF/container.xml','<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  const locations=new Map(records.map((r,i)=>[r.url,'page-'+(i+1)+'.xhtml']));
  const manifest=[],spine=[],toc=[];
  if(book.cover){
    if(!readImage)throw Error('Missing cover reader');
    await entry('images/cover.jpg',await readImage(book.cover));
    await entry('cover.xhtml','<html xmlns="http://www.w3.org/1999/xhtml"><head><title>封面</title></head><body style="text-align:center"><img src="images/cover.jpg" alt="封面" style="max-width:100%;height:auto"/></body></html>');
    manifest.push('<item id="cover-image" href="images/cover.jpg" media-type="image/jpeg" properties="cover-image"/>','<item id="cover-page" href="cover.xhtml" media-type="application/xhtml+xml"/>');
    spine.push('<itemref idref="cover-page"/>');
  }
  let imageCount=0;
  for(let i=0;i<records.length;i++){
    const r=records[i],body=await readChapter(i),name=locations.get(r.url);
    for(const p of r.pages||[])for(const asset of p.images||[]){
      if(!readImage)throw Error('Missing illustration reader');
      await entry(asset.name,await readImage(asset));
      manifest.push('<item id="image'+(++imageCount)+'" href="'+xml(asset.name)+'" media-type="image/jpeg"/>');
    }
    if(!body)throw Error('Missing cached chapter '+(i+1));
    const html=body.replace(/href="([^"]*)"/g,(m,v)=>{const [base,hash]=v.replace(/&amp;/g,'&').split('#');return locations.has(base)?'href="'+locations.get(base)+(hash?'#'+xml(hash):'')+'"':m;});
    await entry(name,'<html xmlns="http://www.w3.org/1999/xhtml"><head><title>'+xml(r.title)+'</title></head><body><h1>'+xml(r.title)+'</h1>'+html+'<p><a href="'+xml(r.url)+'">来源</a></p></body></html>');
    manifest.push('<item id="p'+i+'" href="'+name+'" media-type="application/xhtml+xml"/>');
    spine.push('<itemref idref="p'+i+'"/>');
    toc.push('<li><a href="'+name+'">'+xml(r.title)+'</a></li>');
  }
  await entry('nav.xhtml','<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>目录</title></head><body><nav epub:type="toc"><h1>目录</h1><ol>'+toc.join('')+'</ol></nav></body></html>');
  await entry('book.opf','<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">'+xml(book.id)+'</dc:identifier><dc:title>'+xml(book.title)+'</dc:title><dc:language>'+xml(book.language||'und')+'</dc:language><meta property="dcterms:modified">'+new Date().toISOString().replace(/\.\d+Z$/,'Z')+'</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>'+manifest.join('')+'</manifest><spine>'+spine.join('')+'</spine></package>');
  await entry('META-INF/miniux-report.json',JSON.stringify({title:book.title,scope:book.scopeLabel,partial:!!book.partial,cover:!!book.cover,coverSource:book.coverSource||null,coverWarning:book.coverWarning||null,cleanup:book.cleanup||null,
    chapters:records.map(r=>({title:r.title,url:r.url,partial:!!r.partial,endConfirmation:r.endConfirmation||null,pages:(r.pages||[]).map(p=>({url:p.url,textLength:p.textLength,images:p.images?.length||0}))}))},null,2));
  await finish();
}
