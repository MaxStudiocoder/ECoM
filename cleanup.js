// Conservative cleanup of standalone promotional paragraphs only.
// Never rewrite prose or remove image blocks or author/translator credits.
// Repetitive known-site source headers are recorded in the export report.
const normalize=s=>s.replace(/&amp;/g,'&').replace(/&nbsp;/g,' ').replace(/&#160;/g,' ').replace(/\s+/g,' ').trim();
const plain=s=>normalize(s.replace(/<[^>]+>/g,''));
const credit=/(?:本文来自|本文來自|转载自|轉載自|录入|錄入|翻译|翻譯|校对|校對|版权|版權|作者|译者|譯者|copyright|translated by|source:)/i;
const address=/^[(（]?\s*(?:https?:\/\/)?(?:www\.)?[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s)）]*)?\s*[)）]?$/i;
const promotion=/(?:最新最全|全网最全|全網最全|更多.{0,35}(?:TXT|电子书|電子書|小说|小說).{0,35}(?:下载|下載|尽在|盡在)|(?:请|請)(?:记住|記住|收藏|关注|關注).{0,25}(?:网址|網址|本站|本[站網网])|(?:免费|免費|海量).{0,20}(?:小说|小說|轻小说|輕小說).{0,20}(?:下载|下載|阅读|閱讀)|(?:read more|download more).{0,50}(?:novels|ebooks|books))/i;
const exact=(s)=>/^(?:最新最全的日本动漫轻小说\s*幻梦轻小说(?:\s*\(https?:\/\/www\.huanmengacg\.com\))?(?:\s*更多轻小说与TXT下载，尽在幻梦轻小说网[（(]www\.huanmengacg\.com[）)])?|更多轻小说与TXT下载，尽在幻梦轻小说网[（(]www\.huanmengacg\.com[）)]|幻梦轻小说[，,]全网最全免费轻小说)$/i.test(s);
function paragraphs(html){return [...html.matchAll(/<p(?:\s[^>]*)?>([\s\S]*?)<\/p>/gi)].map(m=>({raw:m[0],body:m[1],text:plain(m[1]),at:m.index}));}
const safe=p=>!/<(?:img|svg|table|video|audio|math|br|object|iframe)\b/i.test(p.body)&&p.text.length>0&&p.text.length<=230;
const qualifies=p=>safe(p)&&!credit.test(p.text)&&promotion.test(p.text)&&!/[「『“”]/.test(p.text);
function genericCandidate(ps,i){
  const p=ps[i];
  // Unknown websites: require a boundary block, an explicit marketing phrase,
  // and a URL/link nearby; recurrence alone is not sufficient.
  return qualifies(p)&&(i<6||i>=ps.length-6)&&
    (/<a\b/i.test(p.body)||/(?:https?:\/\/|www\.)/i.test(p.text)||address.test(ps[i+1]?.text||''));
}
export function scanPromotions(html,counts){
  const ps=paragraphs(html);
  for(const t of new Set(ps.filter((p,i)=>genericCandidate(ps,i)).map(p=>p.text)))counts.set(t,(counts.get(t)||0)+1);
}
export function cleanChapter(html,counts=new Map()){
  const ps=paragraphs(html),removed=[],edits=[];
  const hit=new Set();
  for(let i=0;i<ps.length;i++){
    const p=ps[i];
    if(!safe(p)||credit.test(p.text))continue;
    if(exact(p.text)||(genericCandidate(ps,i)&&(counts.get(p.text)||0)>=3)){
      hit.add(i);
    }
  }
  // The known site inserts this boilerplate before every chapter. Only
  // remove the exact standalone source header near the beginning or with
  // matching URL evidence (including repeated headers on later pages).
  // Its original text remains in the export report, with chapter URLs.
  const sourceHeader=/^本文[来來]自\s*幻[梦夢][轻輕]小[说說](?:\s*[（(]https?:\/\/(?:www\.)?huanmengacg\.com\/?[）)])?$/i;
  const siteAddress=/^[（(]?\s*https?:\/\/(?:www\.)?huanmengacg\.com\/?\s*[）)]?$/i;
  for(let i=0;i<ps.length;i++){
    if(safe(ps[i])&&sourceHeader.test(ps[i].text)){
      const next=ps[i+1];
      const paired=next&&safe(next)&&siteAddress.test(next.text)&&!html.slice(ps[i].at+ps[i].raw.length,next.at).trim();
      if(i>=6&&!paired&&!/huanmengacg\.com/i.test(ps[i].text))continue;
      hit.add(i);
      if(paired)hit.add(i+1);
    }
  }
  // Remove bare promotional URL only when immediately following a removed
  // advert; an identical URL after a credit remains intact.
  for(let i=1;i<ps.length;i++)if(hit.has(i-1)&&!address.test(ps[i-1].text)&&(!sourceHeader.test(ps[i-1].text)||siteAddress.test(ps[i].text))&&address.test(ps[i].text)&&safe(ps[i])&&!html.slice(ps[i-1].at+ps[i-1].raw.length,ps[i].at).trim())hit.add(i);
  for(const i of hit){const p=ps[i];edits.push({at:p.at,end:p.at+p.raw.length,value:''});removed.push(p.text);}
  // A mixed illustration-page header contains both a promotional link and
  // an explicit source credit. Retain any non-boilerplate credit.
  for(const p of ps){
    if(!safe(p)||!credit.test(p.text))continue;
    const m=/^\s*<a\b[^>]*>\s*幻梦轻小说[，,]全网最全免费轻小说\s*<\/a>\s*-*\s*(?=本文来自)/i.exec(p.body);
    if(m){
      const rest=p.body.slice(m[0].length);
      const boilerplate=sourceHeader.test(plain(rest));
      edits.push({at:p.at,end:p.at+p.raw.length,value:boilerplate?'':p.raw.replace(p.body,rest)});
      removed.push('幻梦轻小说，全网最全免费轻小说');
      if(boilerplate)removed.push(plain(rest));
    }
  }
  for(const e of edits.sort((a,b)=>b.at-a.at))html=html.slice(0,e.at)+e.value+html.slice(e.end);
  return {html,removed};
}
