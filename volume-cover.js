// A volume's cover must come from that volume, not the shared catalog cover.
export function coverCandidate(group){
  const titleOf=r=>r.catalogTitle||r.title||'';
  const assets=r=>r.pages.flatMap(p=>p.images||[]);
  const explicit=group.records.find(r=>/封面|cover/i.test(titleOf(r))&&assets(r).length);
  if(explicit)return {asset:assets(explicit)[0],kind:'volume-cover-chapter'};
  const illustration=group.records.find(r=>/(?:插[图圖]|彩[图圖]|illustrations?)/i.test(titleOf(r))&&assets(r).length);
  if(illustration)return {asset:assets(illustration)[0],kind:'volume-illustration',alternate:assets(illustration)[1]};
  return null;
}
// Verified jacket panel bounds for the existing edition of book 5121.
// Fractions refer to the full image width; never apply to other books/sizes.
export const jacketBounds={
  '2735x1200':[57/330,155/330],
  '2248x1200':[0,98/272],
  '2222x1200':[59/268,157/268],
  '2253x1200':[57/272,159/272],
  '2514x1083':[58/337,162/337],
  '2215x1173':[59/274,162/274],
  '2726x1173':[59/337,162/337],
  '2777x1200':[59/336,162/336],
  '2736x1200':[58/331,160/331]
};
export function jacketCrop(url,width,height,alternate=false){
  const u=new URL(url);
  if(!/(^|\.)huanmengacg\.com$/i.test(u.hostname)||!/^\/index\.php\/book\/info\/5121\/?$/.test(u.pathname))return null;
  const bounds=alternate?({'2756x1200':[71/413,194/413],'2222x1200':[0,121/333]})[width+'x'+height]:jacketBounds[width+'x'+height];
  return bounds?[Math.round(width*bounds[0]),Math.round(width*bounds[1])]:null;
}
