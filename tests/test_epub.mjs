import {buildEpub} from '../epub.js';
import {open} from 'node:fs/promises';
import assert from 'node:assert/strict';
const target=process.argv[2];
const f=await open(target,'w');
const order=[3,1,2,...Array.from({length:12},(_,i)=>i+4)];
const records=order.map(i=>({title:'Chapter '+i,url:'https://example.com/ch/'+i}));
let calls=0;
try{await buildEpub({write:async bytes=>{await f.writeFile(bytes);}}, {id:'urn:test',title:'15 chapter fixture',language:'en'},records,async i=>{
 assert.equal(i,calls++);return '<p>'+('test content '.repeat(24000))+'</p><a href="https://example.com/ch/1#section">next</a>';
});}finally{await f.close();}
assert.equal(calls,15);
console.log('15 chapters written');
