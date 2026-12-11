import {buildEpub} from '../epub.js';
import {open,readFile} from 'node:fs/promises';
const [target,jpg]=process.argv.slice(2);const f=await open(target,'w');const bytes=await readFile(jpg);
try{await buildEpub({write:async b=>{await f.writeFile(b);}}, {id:'urn:image-test',title:'Image fixture',language:'zh',cover:{name:'images/cover.jpg'}},[{title:'第一章',url:'https://example.test/ch1',pages:[{url:'https://example.test/ch1',textLength:12,images:[{name:'images/ch1.jpg'}]},{url:'https://example.test/ch1_2',textLength:8,images:[]}]}],async()=>'<p>Page one</p><img src="images/ch1.jpg"/><p>Page two</p>',async()=>bytes);}finally{await f.close();}
