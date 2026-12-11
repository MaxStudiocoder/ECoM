import {buildEpub,buildZip} from '../epub.js';
import {open,readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {inflateRawSync} from 'node:zlib';
const path=process.argv[2];
const files=[];
for(let i=0;i<2;i++){
  const parts=[];
  await buildEpub({write:async x=>parts.push(x)},{id:'urn:fixture:'+i,title:'测试 第'+(i+1)+'卷',language:'zh'},[{title:'章节',url:'https://example.test/'+i}],async()=>'<p>正文 '+i+'</p>');
  files.push({name:'测试 第'+(i+1)+'卷.epub',read:async()=>new Blob(parts)});
}
const f=await open(path,'w');
try{await buildZip({write:async x=>f.writeFile(x)},files);}finally{await f.close();}

const zip=await readFile(path);
let pos=0;
for(const member of files){
  assert.equal(zip.readUInt32LE(pos),0x04034b50);
  assert.equal(zip.readUInt16LE(pos+4),20);
  assert.equal(zip.readUInt16LE(pos+8),8);
  const size=zip.readUInt32LE(pos+18),nameLen=zip.readUInt16LE(pos+26),extraLen=zip.readUInt16LE(pos+28);
  assert.equal(zip.subarray(pos+30,pos+30+nameLen).toString('utf8'),member.name);
  const start=pos+30+nameLen+extraLen;
  const decoded=inflateRawSync(zip.subarray(start,start+size));
  assert.deepEqual(decoded,Buffer.from(await (await member.read()).arrayBuffer()));
  assert.equal(decoded.readUInt16LE(8),0);
  pos=start+size;
}
assert.equal(zip.readUInt32LE(pos),0x02014b50);
console.log('DEFLATE outer archive; UTF-8 names and unchanged EPUB payload verified');
