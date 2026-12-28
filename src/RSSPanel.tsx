import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from './supabase';
import { Rss, Plus, RefreshCw, Trash2, ExternalLink, Clock3, ShieldCheck } from 'lucide-react';

type FeedSource = { id:string; title:string; url:string; enabled:boolean; addedAt:string };
type FeedItem = { id:string; title:string; link:string; summary:string; publishedAt:string|null; imageUrl?:string; sourceTitle:string; sourceUrl:string };
const DEFAULT_FEED:FeedSource={id:'blogger-nasar721',title:'مدونة ناصر - Blogger',url:'https://nasar721.blogspot.com/feeds/posts/default?alt=rss',enabled:true,addedAt:'2026-12-28T00:00:00.000Z'};
const storageKey=(owner:string)=>`nasser-rss-sources:${owner}`;
const validFeedUrl=(raw:string)=>{try{const u=new URL(raw.trim());return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!!u.hostname&&!['localhost','127.0.0.1','::1'].includes(u.hostname.toLowerCase());}catch{return false;}};

export default function RSSPanel({user}:{user:any}){
 const owner=String(user?.id||'guest');
 const [sources,setSources]=useState<FeedSource[]>([]);
 const [items,setItems]=useState<FeedItem[]>([]);
 const [url,setUrl]=useState('');
 const [title,setTitle]=useState('');
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState('');
 const [lastUpdated,setLastUpdated]=useState<string|null>(null);
 useEffect(()=>{try{const raw=localStorage.getItem(storageKey(owner));const saved=raw?JSON.parse(raw):null;setSources(Array.isArray(saved)?saved:[DEFAULT_FEED]);}catch{setSources([DEFAULT_FEED]);}},[owner]);
 useEffect(()=>{try{localStorage.setItem(storageKey(owner),JSON.stringify(sources));}catch{setMessage('تعذر حفظ قائمة المصادر على هذا الجهاز.');}},[sources,owner]);
 const fetchSource=useCallback(async(source:FeedSource)=>{const {data,error}=await supabase.functions.invoke('rss-feed',{body:{feed_url:source.url}});if(error||!data?.ok)throw new Error(data?.error||error?.message||'تعذر قراءة موجز RSS');return (data.items||[]).map((item:any)=>({...item,sourceTitle:source.title,sourceUrl:source.url})) as FeedItem[];},[]);
 const refresh=useCallback(async()=>{if(!user){setItems([]);setMessage('سجّل الدخول لربط المصادر وقراءة الموجز.');setBusy(false);return;}const active=sources.filter(s=>s.enabled);if(!active.length){setItems([]);setMessage('فعّل مصدرًا واحدًا على الأقل.');return;}setBusy(true);setMessage('');const results=await Promise.allSettled(active.map(fetchSource));const loaded:FeedItem[]=[];const errors:string[]=[];results.forEach((result,index)=>{if(result.status==='fulfilled')loaded.push(...result.value);else errors.push(active[index].title+': '+result.reason.message);});const unique=new Map<string,FeedItem>();for(const item of loaded){const key=item.link||item.id;if(!unique.has(key))unique.set(key,item);}const sorted=[...unique.values()].sort((a,b)=>new Date(b.publishedAt||0).getTime()-new Date(a.publishedAt||0).getTime());setItems(sorted);setLastUpdated(new Date().toISOString());setMessage(errors.length?('تم جلب بعض المصادر، وتعذر جلب: '+errors.join('، ')):(`تم جلب ${sorted.length} مادة من ${active.length} مصدر.`));setBusy(false);},[sources,fetchSource,user?.id]);
 useEffect(()=>{if(sources.length)void refresh();},[owner,sources.length]);
 const addSource=()=>{const value=url.trim();if(!validFeedUrl(value)){setMessage('أدخل رابط موجز HTTPS صالحًا، دون بيانات دخول أو منفذ مخصص.');return;}if(sources.some(s=>s.url===value)){setMessage('هذا المصدر مضاف بالفعل.');return;}const next:FeedSource={id:crypto.randomUUID(),title:title.trim()||new URL(value).hostname,url:value,enabled:true,addedAt:new Date().toISOString()};setSources(prev=>[...prev,next]);setUrl('');setTitle('');setMessage('أُضيف المصدر. جارٍ تحديث الموجز...');};
 const counts=useMemo(()=>({sources:sources.length,active:sources.filter(s=>s.enabled).length,items:items.length}),[sources,items]);
 return <section className="panel" style={{padding:18}}>
  <div style={{display:'flex',justifyContent:'space-between',gap:12,alignItems:'center',flexWrap:'wrap'}}><div style={{display:'flex',gap:10,alignItems:'center'}}><Rss size={23}/><div><h3 style={{margin:'0 0 4px'}}>مدير مصادر RSS</h3><p className="muted" style={{margin:0}}>اربط المدونات والمواقع واعرض أحدث المواد في مكان واحد.</p></div></div><button className="outline" onClick={()=>void refresh()} disabled={busy||!sources.some(s=>s.enabled)}><RefreshCw size={15}/>{busy?'جارٍ التحديث...':'تحديث الموجز'}</button></div>
  <div className="stats-grid" style={{margin:'16px 0'}}><div className="stat-card"><b>{counts.sources}</b><span>المصادر</span></div><div className="stat-card"><b>{counts.active}</b><span>مصادر مفعّلة</span></div><div className="stat-card"><b>{counts.items}</b><span>مواد مسترجعة</span></div></div>
  <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(180px,1fr))',gap:10,marginBottom:12}}><label>اسم المصدر<input value={title} onChange={e=>setTitle(e.target.value)} placeholder="مثال: أخبار التقنية"/></label><label style={{gridColumn:'span 1'}}>رابط RSS / Atom<input value={url} onChange={e=>setUrl(e.target.value)} placeholder="https://example.com/feed.xml" dir="ltr"/></label></div>
  <button className="primary" onClick={addSource} disabled={!url.trim()}><Plus size={16}/>إضافة وربط المصدر</button>
  <div style={{display:'grid',gap:8,marginTop:16}}>{sources.map(source=><div key={source.id} className="post-row" style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12,flexWrap:'wrap'}}><div style={{minWidth:0,flex:1}}><b>{source.title}</b><div className="muted" dir="ltr" style={{fontSize:12,overflowWrap:'anywhere'}}>{source.url}</div></div><div style={{display:'flex',gap:8,alignItems:'center'}}><label style={{display:'flex',gap:6,alignItems:'center'}}><input type="checkbox" checked={source.enabled} onChange={e=>setSources(prev=>prev.map(s=>s.id===source.id?{...s,enabled:e.target.checked}:s))}/>مفعّل</label>{source.id!=='blogger-nasar721'&&<button className="outline" title="حذف المصدر" onClick={()=>setSources(prev=>prev.filter(s=>s.id!==source.id))}><Trash2 size={15}/></button>}</div></div>)}</div>
  {message&&<div className="notice" role="status" style={{marginTop:14}}><ShieldCheck size={17}/><span>{message}</span></div>}
  {lastUpdated&&<p className="muted" style={{fontSize:12,display:'flex',gap:6,alignItems:'center'}}><Clock3 size={13}/>آخر تحديث: {new Date(lastUpdated).toLocaleString('ar')}</p>}
  <div style={{display:'grid',gap:10,marginTop:14}}>{items.map(item=><article key={item.sourceUrl+item.id} className="post-row" style={{padding:14,border:'1px solid var(--border,#ddd)',borderRadius:12}}><small className="muted">{item.sourceTitle} · {item.publishedAt?new Date(item.publishedAt).toLocaleString('ar'):'تاريخ غير متاح'}</small><h4 style={{margin:'7px 0'}}>{item.title}</h4><p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{item.summary}</p><a href={item.link} target="_blank" rel="noopener noreferrer">قراءة المصدر <ExternalLink size={13}/></a></article>)}</div>
  {!items.length&&!busy&&<div className="empty-state"><Rss size={25}/><b>لا توجد مواد معروضة بعد</b><span>أضف رابط RSS أو حدّث المصدر المضاف مسبقًا.</span></div>}
  <p className="muted" style={{fontSize:12,marginTop:14}}>تُحفظ قائمة المصادر على هذا الجهاز وبشكل منفصل لكل حساب. القراءة فقط؛ لا يتم نسخ المقالات أو إعادة نشرها تلقائيًا. التحديث يعمل عند فتح هذا القسم أو الضغط على زر التحديث.</p>
 </section>;
}
