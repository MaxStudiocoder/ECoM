import assert from 'node:assert/strict';
import {cleanChapter,scanPromotions} from '../cleanup.js';
const source='<p>本文来自 幻梦轻小说</p><p>(http://www.huanmengacg.com)</p><p>录入：示例</p>';
const story='<p>「最新最全的日本动漫轻小说」他读了出来。</p><p>普通正文。</p><p><img src="images/a.jpg"/></p>';
const ad='<p>最新最全的日本动漫轻小说 幻梦轻小说</p><p>(http://www.huanmengacg.com)</p><p> 更多轻小说与TXT下载，尽在幻梦轻小说网（www.huanmengacg.com）</p>';
const mixed='<p><a href="https://www.huanmengacg.com/">幻梦轻小说，全网最全免费轻小说</a> ---------本文来自 幻梦轻小说(http://www.huanmengacg.com)</p>';
const res=cleanChapter(source+story+ad+mixed);
assert.equal(res.removed.length,7);
assert.equal(res.html,'<p>录入：示例</p>'+story);
const generic='<p>更多小说与TXT下载，尽在 www.example.test</p>';
const counts=new Map();
for(let i=0;i<3;i++)scanPromotions(story+generic,counts);
assert.equal(cleanChapter(story+generic,counts).html,story);
assert.equal(cleanChapter(story+generic,new Map()).html,story+generic);
assert.equal(cleanChapter('<p>他说欢迎收藏本站。</p>',counts).removed.length,0);
assert.equal(cleanChapter('<p>更多小说与TXT下载，尽在 www.example.test<img src="a.jpg"/></p>',counts).removed.length,0);
console.log('Promotion cleanup: known slogans, repeated cross-site ads, attribution, dialogue and image preservation passed.');

assert.equal(cleanChapter('<p>本文来自 其他网站</p><p>作者：示例</p>').html,'<p>本文来自 其他网站</p><p>作者：示例</p>');
assert.equal(cleanChapter('<p>本文来自 幻梦轻小说</p><p>https://example.com</p><p>正文</p>').html,'<p>https://example.com</p><p>正文</p>');

const pre='<p>正常段落</p>'.repeat(8);
assert.equal(cleanChapter(pre+source+story).html,pre+'<p>录入：示例</p>'+story);
assert.equal(cleanChapter(pre+'<p>本文来自 幻梦轻小说</p>').html,pre+'<p>本文来自 幻梦轻小说</p>');
assert.equal(cleanChapter(source+'<p>https://example.org</p>').html,'<p>录入：示例</p><p>https://example.org</p>');
assert.equal(cleanChapter('<p>本文來自 幻夢輕小說（https://huanmengacg.com/）</p>'+story).html,story);
assert.equal(cleanChapter('<p>本文来自 幻梦轻小说 作者：某人</p>').removed.length,0);
