// Pure navigation decisions; directory entries define chapter boundaries.
export function chooseNext(r, current, remaining, mode){
  const known=new Set(remaining);
  const later=target=>target?.kind==='url'&&known.has(target.url);
  let page=r.nextPage, chapter=r.nextChapter;
  if(page?.kind==='external'||chapter?.kind==='external'||r.nextUnknown?.kind==='external')throw Error('导航指向其他站点，停止导出');
  if(later(page)){chapter=page;page=null;}
  if(r.nextUnknown){
    if(later(r.nextUnknown))chapter=chapter||r.nextUnknown;
    else if(!page&&!chapter) {
      // A bare rel=next does not tell us whether it is a page or chapter.
      // In directory mode the next listed chapter must be a boundary;
      // otherwise require a page indicator before following it.
      if(r.pageNumber!==null&&r.pageTotal!==null&&r.pageNumber<r.pageTotal)page=r.nextUnknown;
      else throw Error('无法判断下一链接是章内分页还是下一章，请检查网页导航');
    }
  }
  if(r.pageNumber!==null&&r.pageTotal!==null&&r.pageNumber<r.pageTotal&&!page)
    throw Error('网页显示尚有后续分页，但未找到下一页');
  if(r.pageNumber!==null&&r.pageTotal!==null&&r.pageNumber===r.pageTotal&&page){
    // A last-page placeholder is common at the end of the directory. Only
    // accept an explicit page counter, never an untested URL to another page.
    if(mode==='directory'&&remaining.length===0&&page.kind==='click'&&!chapter&&!r.nextUnknown)page=null;
    else throw Error('分页指示与下一页链接冲突，请检查网页');
  }
  if(page?.kind==='url'&&page.url===current)throw Error('分页链接循环');
  if(page)return {page,chapter:null};
  if(chapter?.kind==='click'&&mode==='chain')throw Error('下一章是脚本按钮，无法确认章间边界；请使用目录模式');
  if(mode==='directory'&&chapter?.kind==='url'&&remaining.length&&chapter.url!==remaining[0])
    throw Error('下一章链接与目录顺序不一致，请检查章节是否缺失');
  return {page:null,chapter:chapter?.kind==='url'?chapter.url:''};
}

// A stalled button is not proof of the end of a book. Only the actual last
// directory entry, with no evidence of another page, may be user-confirmed.
export function canConfirmEnd(mode,remaining,pending,index,cachedCount,r,target){
  return mode==='directory'&&remaining.length===0&&pending===1&&
    index===cachedCount&&index>0&&target?.kind==='click'&&
    (r.pageTotal==null||r.pageTotal===index)&&
    (r.pageNumber==null||r.pageNumber===index)&&!r.nextChapter&&!r.nextUnknown;
}
