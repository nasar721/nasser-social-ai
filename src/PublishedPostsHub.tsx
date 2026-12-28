import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { RefreshCw, ExternalLink, FileText, Facebook, MessageCircle, Globe, Rss, ShieldCheck } from 'lucide-react';

type Platform = 'all' | 'x' | 'facebook' | 'mastodon' | 'blogger';
type Post = { id:string; platform:Exclude<Platform,'all'>; text:string; date:string|null; url:string|null; status:string; account?:string };
const labels:Record<Platform,string>={all:'الكل',x:'X',facebook:'Facebook',mastodon:'Mastodon',blogger:'Blogger'};
const icons:Record<Exclude<Platform,'all'>,any>={x:MessageCircle,facebook:Facebook,mastodon:Globe,blogger:Rss};
const localXPosts=(userId:string):Post[]=>{try{const value=JSON.parse(localStorage.getItem(`nasser-x-published-posts:${userId}`)||'[]');return Array.isArray(value)?value.filter((p:any)=>p&&typeof p.text==='string').map((p:any)=>({id:String(p.id),platform:'x' as const,text:p.text,date:p.published_at||null,url:p.url||null,status:p.status||'published'})):[];}catch{return[];}};

export default function PublishedPostsHub({user}:{user:User|null}){
 const [platform,setPlatform]=useState<Platform>('all');
 const [posts,setPosts]=useState<Post[]>([]);
 const [busy,setBusy]=useState(false);
 const [messages,setMessages]=useState<string[]>([]);
 const load=useCallback(async()=>{
  if(!user){setPosts([]);setMessages(['سجّل الدخول لعرض منشورات حساباتك المرتبطة.']);return;}
  setBusy(true);const next:Post[]=localXPosts(user.id);const notes:string[]=[];
  const [mastodon,blogger,facebook]=await Promise.all([
   supabase.functions.invoke('mastodon-oauth',{body:{action:'status'}}),
   supabase.functions.invoke('blogger-feed',{body:{}}),
   supabase.from('facebook_adkar_publish_log').select('id,content,provider_post_id,published_at,status,social_account_id').eq('user_id',user.id).eq('status','published').order('published_at',{ascending:false}).limit(50)
  ]);
  const mAccounts=Array.isArray(mastodon.data?.accounts)?mastodon.data.accounts:[];
  const activeM=mAccounts.find((a:any)=>a.connection_status==='connected');
  if(activeM){
   const result=await supabase.functions.invoke('mastodon-oauth',{body:{action:'statuses',account_id:activeM.id}});
   if(!result.error&&!result.data?.error&&Array.isArray(result.data?.statuses)){
    for(const p of result.data.statuses)next.push({id:String(p.id),platform:'mastodon',text:String(p.content||'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim(),date:p.created_at||null,url:p.url||null,status:'published',account:activeM.display_name});
   }else notes.push('تعذر تحميل منشورات Mastodon؛ يمكنك إعادة التحديث.');
  }else notes.push('لا يوجد حساب Mastodon متصل.');
  if(!facebook.error&&Array.isArray(facebook.data)){
   for(const p of facebook.data)next.push({id:String(p.id),platform:'facebook',text:String(p.content||''),date:p.published_at||null,url:p.provider_post_id?('https://www.facebook.com/'+encodeURIComponent(String(p.provider_post_id))):null,status:'published'});
  }else notes.push('تعذر قراءة سجل Facebook أو لا تتوفر صلاحية قراءة السجل.');
  if(!blogger.error&&blogger.data?.connected&&Array.isArray(blogger.data.posts)){
   for(const p of blogger.data.posts)next.push({id:String(p.id),platform:'blogger',text:String(p.title||p.summary||'مقال منشور'),date:p.publishedAt||null,url:p.link||null,status:'published'});
  }else notes.push('Blogger متاح للقراءة فقط؛ لم يتم تضمين مقالاته أو تعذر جلب الموجز.');
  next.sort((a,b)=>new Date(b.date||0).getTime()-new Date(a.date||0).getTime());
  setPosts(next);setMessages(notes);setBusy(false);
 },[user?.id]);
 useEffect(()=>{void load();},[load]);
 const visible=useMemo(()=>platform==='all'?posts:posts.filter(p=>p.platform===platform),[posts,platform]);
 const counts=useMemo(()=>({all:posts.length,x:posts.filter(p=>p.platform==='x').length,facebook:posts.filter(p=>p.platform==='facebook').length,mastodon:posts.filter(p=>p.platform==='mastodon').length,blogger:posts.filter(p=>p.platform==='blogger').length}),[posts]);
 return <section className="panel" style={{padding:18}}>
  <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12,flexWrap:'wrap'}}>
   <div><h3 style={{margin:'0 0 5px'}}>مركز المنشورات</h3><p className="muted" style={{margin:0}}>يعرض سجل X المحفوظ على هذا الجهاز، ومنشورات Mastodon، وسجل نشر Facebook، ومقالات Blogger المتاحة.</p></div>
   <button className="outline" disabled={busy||!user} onClick={()=>void load()}><RefreshCw size={15}/>{busy?'جارٍ التحديث...':'تحديث المنشورات'}</button>
  </div>
  <div style={{display:'flex',gap:8,flexWrap:'wrap',margin:'18px 0'}}>
   {(['all','x','facebook','mastodon','blogger'] as Platform[]).map(key=><button key={key} className={platform===key?'primary':'outline'} onClick={()=>setPlatform(key)}>{labels[key]} · {counts[key]}</button>)}
  </div>
  {messages.length>0&&<div className="notice" style={{marginBottom:14}}><ShieldCheck size={18}/><div>{messages.map((m,i)=><span key={i} style={{display:'block'}}>{m}</span>)}</div></div>}
  {visible.length? <div style={{display:'grid',gap:12}}>
   {visible.map(post=>{const Icon=icons[post.platform];return <article key={post.platform+post.id} className="post-row" style={{padding:14,border:'1px solid var(--border,#ddd)',borderRadius:12}}>
    <div style={{display:'flex',justifyContent:'space-between',gap:10,alignItems:'center',flexWrap:'wrap'}}><b style={{display:'flex',alignItems:'center',gap:8}}><Icon size={17}/>{labels[post.platform]}</b><span className="status">{post.status==='published'?'منشور':'الحالة: '+post.status}</span></div>
    <p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{post.text||'لا يوجد نص متاح لهذا السجل.'}</p>
    <small className="muted">{post.date?new Date(post.date).toLocaleString('ar'):'التاريخ غير متاح'}{post.account?' · '+post.account:''}</small>
    {post.url&&<p style={{marginBottom:0}}><a href={post.url} target="_blank" rel="noopener noreferrer">فتح المنشور <ExternalLink size={14}/></a></p>}
   </article>})}
  </div>:<div className="empty-state"><FileText size={26}/><b>لا توجد منشورات في هذا العرض</b><span>قد تكون المنصة غير متصلة أو أن سجلها لا يحتوي منشورات متاحة حاليًا.</span></div>}
  <p className="muted" style={{marginTop:16,fontSize:12}}>ملاحظة: X لا يسترجع الخط الزمني العام من واجهته هنا؛ تظهر المنشورات التي ينشرها التطبيق بعد هذا التحديث، ويُحفظ سجلها محليًا على هذا الجهاز. لم يتم تنفيذ أي نشر من هذه الصفحة.</p>
 </section>;
}
