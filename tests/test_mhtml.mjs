import assert from 'node:assert/strict';
import {archiveImages} from '../mhtml.js';
const urls=Array.from({length:15},(_,i)=>'https://pictures.test/'+(122012+i)+'.jpg');
const text='MIME-Version: 1.0\r\nContent-Type: multipart/related;\r\n boundary="fixture"\r\n\r\n'+[...urls,'https://other.test/unrelated.jpg'].map(url=>'--fixture\r\nContent-Type: image/jpeg\r\nContent-Location: '+url+'\r\nContent-Transfer-Encoding: base64\r\n\r\n/9j/\r\n2Q==\r\n').join('')+'--fixture--\r\n';
const images=archiveImages(text,urls);
assert.equal(images.size,15);
for(const url of urls)assert.deepEqual(new Uint8Array(await images.get(url).arrayBuffer()),new Uint8Array([255,216,255,217]));
assert.ok(!images.has('https://other.test/unrelated.jpg'));
console.log('15 exact image locations extracted, unrelated resources discarded.');
