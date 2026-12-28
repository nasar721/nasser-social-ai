import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from './supabase';
import { Rss, Plus, RefreshCw, Trash2, ExternalLink, Clock3, ShieldCheck } from 'lucide-react';

type FeedSource = { id:string; title:string; url:string; enabled:boolean; addedAt:string };
type FeedItem = { id:string; title:string; link:string; summary:string; publishedAt:string|null; imageUrl?:string; sourceTitle:string; sourceUrl:string };
type DbFeedSource = { id:string; title:string; feed_url:string; enabled:boolean; created_at:string };
const DEFAULT_FEED:FeedSource={id:'blogger-nasar721',title:'مدونة ناصر - Blogger',url:'https://nasar721.blogspot.com/feeds/posts/default?alt=rss',enabled:true,addedAt:'2026-12-28T00:00:00.000Z'};
const storageKey=(owner:string)=>`nasser-rss-sources:${owner}`;
const validFeedUrl=(raw:string)=>{try{const u=new URL(raw.trim());return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!!u.hostname&&!['localhost','127.0.0.1','::1'].includes(u.hostname.toLowerCase());}catch{return false;}};

export default function RSSPanel({user}:{user:{id:string}|null}){
 const owner=String(user?.id||'guest');
 const [sources,setSources]=useState<FeedSource[]>([]);
 const [items,setItems]=useState<FeedItem[]>([]);
 const [url,setUrl]=useState('');
 const [title,setTitle]=useState('');
 const [busy,setBusy]=useState(false);
 const [loadingSources,setLoadingSources]=useState(true);
 const [loadedOwner,setLoadedOwner]=useState('');
 const [message,setMessage]=useState('');
 const [lastUpdated,setLastUpdated]=useState<string|null>(null);

 useEffect(()=>{
  let alive=true;
  const load=async()=>{
   setLoadingSources(true);setLoadedOwner('');setSources([]);setItems([]);
   let local:FeedSource[]=[DEFAULT_FEED];
   try{const raw=localStorage.getItem(storageKey(owner));const saved=raw?JSON.parse(raw):null;if(Array.isArray(saved))local=saved;}catch{}
   if(!user){if(alive){setSources(local);setLoadedOwner(owner);setLoadingSources(false);}return;}
   const {data,error}=await supabase.from('rss_feed_sources').select('id,title,feed_url,enabled,created_at').eq('user_id',user.id).order('created_at',{ascending:true});
   if(!alive)return;
   if(error){setSources(local);setLoadedOwner(owner);setMessage('تعذر مزامنة المصادر السحابية؛ عُرضت النسخة المحفوظة على هذا الجهاز.');setLoadingSources(false);return;}
   if((data||[]).length){
    const remote=(data as DbFeedSource[]).map(row=>({id:row.id,title:row.title,url:row.feed_url,enabled:row.enabled,addedAt:row.created_at}));
    setSources(remote);setLoadedOwner(owner);
    try{localStorage.setItem(storageKey(owner),JSON.stringify(remote));}catch{}
   }else{
    const seed=local.length?local:[DEFAULT_FEED];
    const {data:inserted,error:insertError}=await supabase.from('rss_feed_sources').insert(seed.map(s=>({user_id:user.id,title:s.title,feed_url:s.url,enabled:s.enabled}))).select('id,title,feed_url,enabled,created_at');
    if(!alive)return;
    if(!insertError&&inserted?.length){
     const remote=(inserted as DbFeedSource[]).map(row=>({id:row.id,title:row.title,url:row.feed_url,enabled:row.enabled,addedAt:row.created_at}));
     setSources(remote);setLoadedOwner(owner);try{localStorage.setItem(storageKey(owner),JSON.stringify(remote));}catch{}
    }else{setSources(seed);setLoadedOwner(owner);setMessage('تعذر حفظ المصادر السحابية الآن؛ ستظل القائمة المحلية متاحة.');}
   }
   setLoadingSources(false);
  };
  void load();
  return()=>{alive=false;};
 },[owner,user?.id]);

 useEffect(()=>{if(loadedOwner!==owner)return;try{localStorage.setItem(storageKey(owner),JSON.stringify(sources));}catch{setMessage('تعذر حفظ قائمة المصادر على هذا الجهاز.');}},[sources,owner,loadedOwner]);

 const fetchSource=useCallback(async(source:FeedSource)=>{
  const {data,error}=await supabase.functions.invoke('rss-feed',{body:{feed_url:source.url}});
  if(error||!data?.ok)throw new Error(data?.error||error?.message||'تعذر قراءة موجز RSS');
  return (data.items||[]).map((item:any)=>({...item,sourceTitle:source.title,sourceUrl:source.url})) as FeedItem[];
 },[]);

 const refresh=useCallback(async()=>{
  if(!user){setItems([]);setMessage('سجّل الدخول لمزامنة المصادر وقراءة الموجز.');setBusy(false);return;}
  const active=sources.filter(s=>s.enabled);
  if(!active.length){setItems([]);setMessage('فعّل مصدرًا واحدًا على الأقل.');return;}
  setBusy(true);setMessage('');
  const results=await Promise.allSettled(active.map(fetchSource));
  const loaded:FeedItem[]=[];const errors:string[]=[];
  results.forEach((result,index)=>{if(result.status==='fulfilled')loaded.push(...result.value);else errors.push(active[index].title+': '+result.reason.message);});
  const unique=new Map<string,FeedItem>();
  for(const item of loaded){const key=item.link||item.id;if(!unique.has(key))unique.set(key,item);}
  const sorted=[...unique.values()].sort((a,b)=>new Date(b.publishedAt||0).getTime()-new Date(a.publishedAt||0).getTime());
  setItems(sorted);setLastUpdated(new Date().toISOString());
  setMessage(errors.length?('تم جلب بعض المصادر، وتعذر جلب: '+errors.join('، ')):(`تم جلب ${sorted.length} مادة من ${active.length} مصدر.`));
  setBusy(false);
 },[sources,fetchSource,user?.id]);

 useEffect(()=>{if(!loadingSources&&user&&sources.length)void refresh();},[owner,loadingSources,sources,refresh,user?.id]);

 const addSource=async()=>{
  const value=url.trim();
  if(!validFeedUrl(value)){setMessage('أدخل رابط موجز HTTPS صالحًا، دون بيانات دخول أو منفذ مخصص.');return;}
  if(sources.some(s=>s.url===value)){setMessage('هذا المصدر مضاف بالفعل.');return;}
  const next:FeedSource={id:globalThis.crypto?.randomUUID?.()||`rss-${Date.now()}`,title:title.trim()||new URL(value).hostname,url:value,enabled:true,addedAt:new Date().toISOString()};
  setSources(prev=>[...prev,next]);setUrl('');setTitle('');setMessage('أُضيف المصدر. جارٍ حفظه وتحديث الموجز...');
  if(user){
   const {data,error}=await supabase.from('rss_feed_sources').insert({user_id:user.id,title:next.title,feed_url:next.url,enabled:true}).select('id,title,feed_url,enabled,created_at').single();
   if(error){setMessage('أُضيف المصدر محليًا، لكن تعذرت مزامنته سحابيًا: '+error.message);return;}
   const saved=data as DbFeedSource;
   setSources(prev=>prev.map(s=>s.url===value?{id:saved.id,title:saved.title,url:saved.feed_url,enabled:saved.enabled,addedAt:saved.created_at}:s));
  }
 };

 const toggleSource=async(source:FeedSource,enabled:boolean)=>{
  setSources(prev=>prev.map(s=>s.id===source.id?{...s,enabled}:s));
  if(user){const {error}=await supabase.from('rss_feed_sources').update({enabled}).eq('user_id',user.id).eq('feed_url',source.url);if(error)setMessage('حُدّث المصدر على الجهاز، لكن تعذرت مزامنته: '+error.message);}
 };

 const removeSource=async(source:FeedSource)=>{
  if(source.url===DEFAULT_FEED.url){setMessage('المصدر الافتراضي لمدونتك لا يُحذف؛ يمكنك إيقافه.');return;}
  setSources(prev=>prev.filter(s=>s.id!==source.id));
  if(user){const {error}=await supabase.from('rss_feed_sources').delete().eq('user_id',user.id).eq('feed_url',source.url);if(error)setMessage('حُذف المصدر من الجهاز، لكن تعذرت مزامنته سحابيًا: '+error.message);}
 };

 const counts=useMemo(()=>({sources:sources.length,active:sources.filter(s=>s.enabled).length,items:items.length}),[sources,items]);
 return <section className="panel" style={{padding:18}}>
  <div style={{display:'flex',justifyContent:'space-between',gap:12,alignItems:'center',flexWrap:'wrap'}}><div style={{display:'flex',gap:10,alignItems:'center'}}><Rss size={23}/><div><h3 style={{margin:'0 0 4px'}}>مدير مصادر RSS / Atom</h3><p className="muted" style={{margin:0}}>اربط المدونات والمواقع واعرض أحدث المواد في مكان واحد.</p></div></div><button className="outline" onClick={()=>void refresh()} disabled={busy||loadingSources||!sources.some(s=>s.enabled)}><RefreshCw size={15}/>{busy?'جارٍ التحديث...':'تحديث الموجز'}</button></div>
  <div className="stats-grid" style={{margin:'16px 0'}}><div className="stat-card"><b>{counts.sources}</b><span>المصادر</span></div><div className="stat-card"><b>{counts.active}</b><span>مصادر مفعّلة</span></div><div className="stat-card"><b>{counts.items}</b><span>مواد مسترجعة</span></div></div>
  <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(180px,1fr))',gap:10,marginBottom:12}}><label>اسم المصدر<input value={title} onChange={e=>setTitle(e.target.value)} placeholder="مثال: أخبار التقنية"/></label><label>رابط RSS / Atom<input value={url} onChange={e=>setUrl(e.target.value)} placeholder="https://example.com/feed.xml" dir="ltr"/></label></div>
  <button className="primary" onClick={()=>void addSource()} disabled={!url.trim()||loadingSources}><Plus size={16}/>إضافة وربط المصدر</button>
  <div style={{display:'grid',gap:8,marginTop:16}}>{sources.map(source=><div key={source.id} className="post-row" style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12,flexWrap:'wrap'}}><div style={{minWidth:0,flex:1}}><b>{source.title}</b><div className="muted" dir="ltr" style={{fontSize:12,overflowWrap:'anywhere'}}>{source.url}</div></div><div style={{display:'flex',gap:8,alignItems:'center'}}><label style={{display:'flex',gap:6,alignItems:'center'}}><input type="checkbox" checked={source.enabled} onChange={e=>void toggleSource(source,e.target.checked)}/>مفعّل</label>{source.url!==DEFAULT_FEED.url&&<button className="outline" title="حذف المصدر" onClick={()=>void removeSource(source)}><Trash2 size={15}/></button>}</div></div>)}</div>
  {message&&<div className="notice" role="status" style={{marginTop:14}}><ShieldCheck size={17}/><span>{message}</span></div>}
  {lastUpdated&&<p className="muted" style={{fontSize:12,display:'flex',gap:6,alignItems:'center'}}><Clock3 size={13}/>آخر تحديث: {new Date(lastUpdated).toLocaleString('ar')}</p>}
  <div style={{display:'grid',gap:10,marginTop:14}}>{items.map(item=><article key={item.sourceUrl+item.id} className="post-row" style={{padding:14,border:'1px solid var(--border,#ddd)',borderRadius:12}}><small className="muted">{item.sourceTitle} · {item.publishedAt?new Date(item.publishedAt).toLocaleString('ar'):'تاريخ غير متاح'}</small><h4 style={{margin:'7px 0'}}>{item.title}</h4><p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{item.summary}</p><a href={item.link} target="_blank" rel="noopener noreferrer">قراءة المصدر <ExternalLink size={13}/></a></article>)}</div>
  {!items.length&&!busy&&!loadingSources&&<div className="empty-state"><Rss size={25}/><b>لا توجد مواد معروضة بعد</b><span>أضف رابط RSS أو حدّث المصدر المضاف مسبقًا.</span></div>}
  <p className="muted" style={{fontSize:12,marginTop:14}}>تُزامن قائمة المصادر مع حسابك عبر قاعدة البيانات، مع نسخة محلية احتياطية. القراءة فقط؛ لا يتم نسخ المقالات أو إعادة نشرها تلقائيًا. التحديث يعمل عند فتح هذا القسم أو الضغط على زر التحديث.</p>
 </section>;
}
