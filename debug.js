// Local bounded diagnostic events. No page bodies, cookies, headers, or image data.
export const categories=['navigation','directory','image','pagination','cache','export','error'];
const limit=2000,key='miniux-debug-v1';
let events=[];
try{const saved=JSON.parse(localStorage.getItem(key)||'[]');if(Array.isArray(saved))events=saved.slice(-limit);}catch{}
export function safeUrl(value){
  try{const u=new URL(value);return /^https?:$/.test(u.protocol)?u.origin+u.pathname:'';}catch{return '';}
}
export function errorKind(value){
  const s=String(value||'');
  for(const [pattern,kind] of [[/占位|懒加载|尚未加载.*图|图片尚未加载/,'image-loading'],[/图片|插图|快照|MHTML/,'image'],[/广告|跳转|网址变化/,'navigation'],[/验证|解锁|权限|登录|归档/,'access'],[/目录|分卷/,'directory'],[/分页|下一页|循环/,'pagination'],[/缓存|损坏/,'cache'],[/超时/,'timeout'],[/暂停/,'paused'],[/下架/,'unavailable']])if(pattern.test(s))return kind;
  return 'other';
}
export function logEvent(category,event,fields={}){
  if(!categories.includes(category))return;
  const data={time:new Date().toISOString(),category,event};
  for(const [k,v] of Object.entries(fields)){
    if(k.endsWith('Url')||k==='url'||k==='source')data[k]=safeUrl(v);
    else if(typeof v==='number'||typeof v==='boolean'||v===null)data[k]=v;
    else if(['kind','strategy','reason','status','mode'].includes(k)&&typeof v==='string')data[k]=v.slice(0,80);
  }
  events.push(data);if(events.length>limit)events.splice(0,events.length-limit);
  try{localStorage.setItem(key,JSON.stringify(events));}catch{}
}
export function exportLog(selected=categories){
  return {format:1,version:'0.1.27',exportedAt:new Date().toISOString(),retention:limit,categories:selected,events:events.filter(x=>selected.includes(x.category))};
}
export function clearLog(){events=[];try{localStorage.removeItem(key);}catch{}}
