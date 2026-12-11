// Group by actual catalog volume metadata, falling back to title prefixes.
export function groupChapters(chapters){
  const groups=new Map();
  for(const chapter of chapters){
    const prefix=chapter.title.match(/^\s*(第\s*[〇零一二两兩三四五六七八九十百千0-9０-９]+\s*[卷冊册]|(?:vol(?:ume)?\.?|book)\s*\d+|卷\s*[0-9]+)(?=\s|[：:、.\-]|$|[\u4e00-\u9fff])/i);
    const volume=(chapter.volume||prefix?.[1]||'未分卷').trim();
    if(!groups.has(volume))groups.set(volume,[]);
    groups.get(volume).push(chapter);
  }
  return [...groups].map(([title,chapters])=>({title,chapters}));
}
export function selectedChapters(chapters,selection){
  return chapters.filter(c=>selection.has(c.url));
}
export function scopeLabel(chapters,selection){
  const selected=selectedChapters(chapters,selection);
  if(!selected.length)return '';
  if(selected.length===chapters.length)return '全部目录';
  const groups=groupChapters(chapters);
  const matched=groups.filter(g=>g.chapters.some(c=>selection.has(c.url)));
  if(matched.length===1&&matched[0].chapters.every(c=>selection.has(c.url)))return matched[0].title;
  if(matched.every(g=>g.chapters.every(c=>selection.has(c.url))))return matched.map(g=>g.title).join('、');
  return '选定'+selected.length+'章';
}
export function directoryBoundary(all,current){
  const i=all.indexOf(current);
  if(i<0)throw Error('当前章节不在原始目录中');
  return all.slice(i+1);
}

// One-based positions in the displayed directory; validate the entire input
// before replacing the selection. Never silently clamp a requested range.
export function parseRange(value,total){
  const input=String(value).trim().replace(/[，、；;]/g,',').replace(/[－–—~～至]/g,'-');
  if(!input)throw Error('请输入范围，例如 1-5,8');
  const selected=new Set();
  for(const piece of input.split(',')){
    const m=piece.trim().match(/^(\d+)\s*(?:-\s*(\d+))?$/);
    if(!m)throw Error('范围格式错误：'+piece);
    const first=Number(m[1]),last=Number(m[2]||m[1]);
    if(!Number.isSafeInteger(first)||!Number.isSafeInteger(last)||first<1||last<first||last>total)
      throw Error('范围必须在 1-'+total+' 之间，且起点不大于终点');
    for(let i=first;i<=last;i++)selected.add(i-1);
  }
  return [...selected].sort((a,b)=>a-b);
}
