import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode, type FormEvent } from 'react';
import type { User } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { getAuthRedirectUrl } from './authRedirect';
const MastodonPanel = lazy(() => import('./MastodonPanel'));
const XPanel = lazy(() => import('./XPanel'));
const FacebookPanel = lazy(() => import('./FacebookPanel'));
const InsightsPanel = lazy(() => import('./InsightsPanel'));
const ReportsPanel = lazy(() => import('./ReportsPanel'));
const CommentsPanel = lazy(() => import('./CommentsPanel'));
const ScheduledPostsPanel = lazy(() => import('./ScheduledPostsPanel'));
const BloggerPanel = lazy(() => import('./BloggerPanel'));
const PublishedPostsHub = lazy(() => import('./PublishedPostsHub'));
const RSSPanel = lazy(() => import('./RSSPanel'));
const AdditionalPlatformsPanel = lazy(() => import('./AdditionalPlatformsPanel'));
const IslamicContentPanel = lazy(() => import('./IslamicContentPanel'));
const MemoryPanel = lazy(() => import('./MemoryPanel'));
import { Activity, BarChart3, Bot, Brain, CalendarDays, ChevronLeft, CircleHelp, FileText, Gauge, LayoutDashboard, Link2, MessageCircle, Plus, Search, Settings, ShieldCheck, Sparkles, Users, WandSparkles, BookOpen, Upload, Download, Trash2, Save, CheckCircle2, Send, X, LoaderCircle } from 'lucide-react';

type Post = { id: string; body: string; published_at?: string; permalink?: string; metrics?: Record<string, number>; source?: string };
type Draft = { id: string; title: string; body: string; status: 'draft' | 'ready'; updatedAt: string; plannedFor?: string | null };
const nav = [['نظرة عامة',LayoutDashboard],['منشوراتي',FileText],['مساعد المحتوى',Bot],['تحليل المحتوى',BarChart3],['منشئ المنشورات',WandSparkles],['التعليقات والجمهور',MessageCircle],['التقويم التحريري',CalendarDays],['التقارير',FileText],['المكتبة الإسلامية',BookOpen],['الذاكرة المركزية',Brain],['التكاملات',Link2],['الإعدادات',Settings]] as const;
const starterIdeas = ['قصة قصيرة من واقع العمل تحمل درسًا عمليًا','سؤال تفاعلي يفتح نقاشًا محترمًا مع الجمهور','معلومة مفيدة مرتبطة بمجال اهتمام متابعيك'];
const MAX_IMPORT_BYTES = 10 * 1024 * 1024;
function readStored<T>(key:string, fallback:T):T { try { const raw=localStorage.getItem(key); return raw ? JSON.parse(raw) as T : fallback; } catch { return fallback; } }
const readFile = (file: File) => new Promise<string>((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result ?? '')); r.onerror = reject; r.readAsText(file); });
function parseCSV(text: string): Post[] {
  const source = text.replace(/^\\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') { cell += '"'; i++; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && cell.length === 0) quoted = true;
    else if (char === ',') { row.push(cell); cell = ''; }
    else if (char === '\\n' || char === '\\r') {
      if (char === '\\r' && source[i + 1] === '\\n') i++;
      row.push(cell); cell = '';
      if (row.some(value => value.trim())) rows.push(row);
      row = [];
    } else cell += char;
  }
  row.push(cell);
  if (row.some(value => value.trim())) rows.push(row);
  if (quoted) throw new Error('ملف CSV يحتوي على اقتباس غير مكتمل.');
  if (rows.length < 2) return [];
  const headers = rows[0].map(value => value.trim().toLowerCase());
  const pick = (values: string[], names: string[]) => {
    const index = headers.findIndex(header => names.some(name => header.includes(name)));
    return index >= 0 ? values[index] ?? '' : '';
  };
  return rows.slice(1).map((values, index) => {
    const body = pick(values, ['message', 'text', 'content', 'body', 'المنشور', 'النص']);
    const date = pick(values, ['created_time', 'date', 'published', 'التاريخ']);
    const link = pick(values, ['permalink', 'url', 'الرابط']);
    const metric = (names: string[]) => {
      const value = Number(pick(values, names));
      return Number.isFinite(value) && value > 0 ? value : 0;
    };
    return { id: `csv-${Date.now()}-${index}`, body, published_at: date || undefined, permalink: link || undefined,
      metrics: { likes: metric(['like', 'reaction', 'الإعجاب']), comments: metric(['comment', 'تعليق']), shares: metric(['share', 'مشاركة']) },
      source: 'manual_import' };
  }).filter(post => post.body.trim());
}

function assessDraft(text:string){
 const value=text.trim();
 const lines=value.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
 const hashtags=[...value.matchAll(/#[\p{L}\p{N}_]+/gu)].map(match=>match[0].toLowerCase());
 const unique=new Set(hashtags);
 const checks=[
  {label:'افتتاحية واضحة',ok:!!lines[0]&&lines[0].length>=12&&lines[0].length<=150,tip:'ابدأ بسؤال أو فائدة واضحة تلفت الانتباه.'},
  {label:'طول مناسب للقراءة',ok:value.length>=80&&value.length<=1200,tip:'أضف تفاصيل مفيدة أو اختصر التكرار؛ لا يوجد طول مثالي ثابت لكل منصة.'},
  {label:'دعوة للتفاعل',ok:/(ما رأيك|شاركنا|أخبرنا|اكتب|هل توافق|تابع|جرّب|احفظ)/i.test(value),tip:'أضف سؤالًا أو خطوة بسيطة تناسب هدف المنشور.'},
  {label:'تنسيق مريح',ok:lines.length>=2,tip:'قسّم النص إلى فقرات قصيرة لتسهيل القراءة.'},
  {label:'وسوم غير مكررة',ok:hashtags.length===unique.size,tip:'احذف الوسوم المكررة، واستخدم الوسوم المرتبطة بالموضوع فقط.'},
  {label:'عدد وسوم معتدل',ok:hashtags.length<=5,tip:'قلّل الوسوم إلى الأكثر صلة بدل حشدها.'},
 ];
 return {checks,score:Math.round(checks.filter(item=>item.ok).length/checks.length*100),hashtags:hashtags.length,links:(value.split("https://").length-1+value.split("http://").length-1)};
}

function runLocalTask(task:'improve'|'ideas'|'shorten'|'hooks'|'proofread', content:string):string {
 const clean=content.replace(/[ \t]+/g,' ').replace(/\n{3,}/g,'\n\n').trim();
 if(task==='ideas') return ['1. حوّل الفكرة إلى نصيحة عملية قصيرة: '+clean.slice(0,110), '2. اطرح سؤالًا يطلب تجربة الجمهور مع الموضوع.', '3. قدّم قائمة من ثلاث خطوات أو أخطاء شائعة مرتبطة بالفكرة.'].join('\n\n');
 if(task==='hooks') return ['هل تعرف ما الذي يجعل هذه الفكرة مهمة؟','خطوة واحدة قد تغيّر طريقة تعاملك مع هذا الموضوع.','قبل أن تبدأ، انتبه إلى هذه النقطة.','ثلاثة أمور تستحق أن تعرفها عن هذا الموضوع.','ما الذي يغفل عنه كثيرون عند الحديث عن هذه الفكرة؟'].join('\n');
 if(task==='shorten') { const sentences=clean.split(/(?<=[.!؟])\s+/).filter(Boolean); return (sentences.length>2?sentences.slice(0,2).join(' '):clean).slice(0,Math.max(160,Math.ceil(clean.length*.65))).trim(); }
 if(task==='proofread') return clean.replace(/\s+([،؛.!؟])/g,'$1').replace(/([،؛.!؟])(?=\S)/g,'$1 ').replace(/([!?؟.])\1+/g,'$1').replace(/ {2,}/g,' ');
 return clean.split(/\n+/).map(line=>line.trim()).filter(Boolean).join('\n\n');
}
function localChatReply(prompt:string):string {
 const value=prompt.trim();
 const normalized=value.toLocaleLowerCase('ar');
 if(/^(مرحبا|مرحباً|السلام عليكم|اهلا|أهلا|سلام)/.test(value)) return 'أهلًا بك! أنا المساعد المحلي في Nasser Social AI. أعمل دون مفتاح API ودون إرسال نصوصك إلى مزوّد خارجي. أستطيع مساعدتك بقوالب وأفكار وخطط تحريرية ومراجعة أساسية.';
 if(/خطة|جدول|تقويم/.test(normalized)) return 'خطة محتوى بسيطة لمدة 5 أيام:\n\n1. معلومة مفيدة مرتبطة بمجالك.\n2. سؤال يفتح نقاشًا محترمًا.\n3. نصيحة عملية قابلة للتطبيق.\n4. قصة أو تجربة موثوقة مع درس واضح.\n5. ملخص أسبوعي مع دعوة للتفاعل.\n\nراجع دقة المعلومات، ولا تنشر تلقائيًا دون مراجعة.';
 if(/فكرة|أفكار|مواضيع|موضوعات/.test(normalized)) return 'إليك أفكارًا قابلة للتطوير:\n\n1. خطأ شائع في مجالك وكيفية تجنبه.\n2. ثلاث نصائح للمبتدئين.\n3. سؤال للجمهور عن تجاربهم.\n4. مقارنة بين طريقتين مع توضيح المزايا والقيود.\n5. معلومة قصيرة مع مصدر موثوق.\n\nأضف المجال أو الجمهور للحصول على اقتراحات أدق.';
 if(/هاشتاق|وسوم/.test(normalized)) return 'اختر 3 إلى 5 وسوم مرتبطة مباشرة بموضوع المنشور، وامزج بين وسم عام وآخر متخصص ووسم خاص بعلامتك. تجنب الوسوم غير المرتبطة أو تكرارها.';
 if(/اكتب|صياغة|منشور/.test(normalized)) return 'قالب منشور قابل للتعديل:\n\n**افتتاحية:** ابدأ بسؤال أو فائدة واضحة.\n\n**الفكرة:** اشرح نقطة واحدة بلغة بسيطة، وأضف مثالًا موثوقًا إن توفر.\n\n**الخاتمة:** ما رأيك؟ شاركنا تجربتك أو سؤالك.\n\nأرسل موضوع المنشور والجمهور المقصود لأرتّب لك مسودة أولية.';
 if(/حلل|تحليل|قيّم|تقييم/.test(normalized)) return 'لتحليل منشور، افحص هذه العناصر: وضوح الفكرة، قوة الافتتاحية، القيمة المقدمة، سهولة القراءة، ملاءمة النبرة، ودعوة التفاعل. أرسل نص المنشور وسأساعدك بمراجعة تحريرية أساسية.';
 if(/حسن|حسّن|اختصر|دقق|صحح/.test(normalized)) return 'ألصق النص بعد وصف المطلوب (تحسين، اختصار، أو تدقيق). يمكنني إجراء تنسيق ومراجعة لغوية أساسية محليًا، لكنني لا أستبدل المراجعة البشرية أو التحقق من الحقائق.';
 return 'أستطيع مساعدتك محليًا في إعداد أفكار محتوى، وخطة أسبوعية، وقوالب منشورات، وعناوين افتتاحية، ومراجعة نصوص أساسية.\n\nملاحظة: هذه نسخة محلية تعتمد على قواعد وقوالب؛ ليست نموذجًا توليديًا متصلًا بالإنترنت، لذلك لا تختلق معلومات حديثة ولا تعتبر نتائجها تحققًا من الحقائق.';
}

export default function App(){
 const [active,setActive]=useState<string>(()=>{try{const saved=sessionStorage.getItem('nsa_active_page');return saved&&['نظرة عامة','مساعد المحتوى','تحليل المحتوى','منشئ المنشورات','التعليقات والجمهور','التقويم التحريري','التقارير','المكتبة الإسلامية','الذاكرة المركزية','التكاملات','الإعدادات'].includes(saved)?saved:'نظرة عامة';}catch{return 'نظرة عامة';}});
 const [user,setUser]=useState<User|null>(null); const [authEmail,setAuthEmail]=useState(''); const [authBusy,setAuthBusy]=useState(false); const [cloudState,setCloudState]=useState('جارٍ التحقق من الاتصال السحابي...'); const [aiBusy,setAiBusy]=useState(false);
 const [storageOwner,setStorageOwner]=useState('guest');
 const [sessionReady,setSessionReady]=useState(false);
 const [posts,setPosts]=useState<Post[]>([]);
 const [drafts,setDrafts]=useState<Draft[]>([]);
 const [title,setTitle]=useState(''); const [body,setBody]=useState(''); const [editingId,setEditingId]=useState<string|null>(null); const [query,setQuery]=useState(''); const [draftSearch,setDraftSearch]=useState(''); const [draftStatus,setDraftStatus]=useState('all'); const [draftSort,setDraftSort]=useState('newest'); const [message,setMessage]=useState(''); const [assistantOpen,setAssistantOpen]=useState(false);
 const fileRef=useRef<HTMLInputElement>(null);
 const storageOwnerRef=useRef('guest'); const hydratedRef=useRef(false); const postsRef=useRef(posts); const draftsRef=useRef(drafts);
 useEffect(()=>{postsRef.current=posts;},[posts]); useEffect(()=>{draftsRef.current=drafts;},[drafts]);
 useEffect(()=>{if(!sessionReady)return;try{localStorage.setItem(`nsa_posts:${storageOwner}`,JSON.stringify(posts));localStorage.setItem(`nsa_drafts:${storageOwner}`,JSON.stringify(drafts));localStorage.setItem('nsa_local_owner',storageOwner);}catch{setMessage('تعذر حفظ بعض البيانات محليًا؛ صدّر نسخة احتياطية للاحتفاظ بها.');}},[posts,drafts,storageOwner,sessionReady]);
 useEffect(()=>{let alive=true; const applySession=(session:any)=>{const nextOwner=session?.user?.id??'guest';const currentOwner=storageOwnerRef.current;if(!hydratedRef.current||nextOwner!==currentOwner){if(hydratedRef.current){try{localStorage.setItem(`nsa_posts:${currentOwner}`,JSON.stringify(postsRef.current));localStorage.setItem(`nsa_drafts:${currentOwner}`,JSON.stringify(draftsRef.current));}catch{}}
 const loadOwnerData=<T,>(scopedKey:string,legacyKey:string):T=>{const scoped=readStored<T|null>(scopedKey,null);if(scoped!==null)return scoped; if(nextOwner==='guest'){const legacy=readStored<T|null>(legacyKey,null);if(legacy!==null){try{localStorage.setItem(scopedKey,JSON.stringify(legacy));localStorage.removeItem(legacyKey);}catch{}return legacy;}}return (Array.isArray([])?[]:null) as T;};
 const nextPosts=loadOwnerData<Post[]>(`nsa_posts:${nextOwner}`,'nsa_posts');const nextDrafts=loadOwnerData<Draft[]>(`nsa_drafts:${nextOwner}`,'nsa_drafts');postsRef.current=nextPosts;draftsRef.current=nextDrafts;setPosts(nextPosts);setDrafts(nextDrafts);storageOwnerRef.current=nextOwner;setStorageOwner(nextOwner);setTitle('');setBody('');setEditingId(null);hydratedRef.current=true;setSessionReady(true);
 }setUser(session?.user??null);setCloudState(session?.user?'متصل بالسحابة':'لم تسجل الدخول');};supabase.auth.getSession().then(({data})=>{if(alive)applySession(data.session);});const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,session)=>{if(alive)applySession(session);});return()=>{alive=false;subscription.unsubscribe();};},[]);
 useEffect(()=>{
  if(!user||!sessionReady)return;
  let active=true;
  void (async()=>{
   const {data,error}=await supabase.from('content_drafts')
    .select('id,title,body,status,updated_at,planned_for')
    .eq('user_id',user.id)
    .in('status',['draft','ready'])
    .order('updated_at',{ascending:false})
    .limit(200);
   if(!active)return;
   if(error){setMessage('تعذر تحميل المسودات السحابية؛ احتفظنا بالنسخة المحلية.');return;}
   const cloudDrafts:Draft[]=(data||[]).map((row:any)=>({
    id:String(row.id),
    title:String(row.title||'مسودة جديدة'),
    body:String(row.body||''),
    status:row.status==='ready'?'ready':'draft',
    updatedAt:String(row.updated_at||new Date().toISOString()),
    plannedFor:row.planned_for||null,
   }));
   if(!cloudDrafts.length)return;
   setDrafts(current=>{
    const byId=new Map(current.map(item=>[item.id,item]));
    for(const item of cloudDrafts)byId.set(item.id,item);
    return [...byId.values()].sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
   });
   setMessage(`تمت مزامنة ${cloudDrafts.length} مسودة من حسابك السحابي.`);
  })();
  return()=>{active=false;};
 },[user?.id,sessionReady]);
 useEffect(()=>{
  let alive=true;
  let removeListener:(()=>void)|undefined;
  const processAuthUrl=async(rawUrl:string)=>{
   let callback:URL;
   try{callback=new URL(rawUrl);}catch{return;}
   if(callback.protocol!=='com.nasar721.nassersocialai:')return;
   void Browser.close().catch(()=>undefined);
   const code=callback.searchParams.get('code');
   const tokenHash=callback.searchParams.get('token_hash');
   const otpType=callback.searchParams.get('type');
   const hash=new URLSearchParams(callback.hash.replace(/^#/,''));
   const errorMessage=callback.searchParams.get('error_description')||callback.searchParams.get('error');
   if(errorMessage){if(alive)setMessage('تعذر إكمال تسجيل الدخول: '+errorMessage);return;}
   if(callback.searchParams.get('provider')==='x'&&callback.searchParams.get('connected')==='1'){
    if(alive)setMessage('تم ربط حساب X بنجاح.');
    window.location.reload();
    return;
   }
   let error:null|{message:string}=null;
   if(code){({error}=await supabase.auth.exchangeCodeForSession(code));}
   else if(tokenHash&&otpType){({error}=await supabase.auth.verifyOtp({token_hash:tokenHash,type:otpType as 'magiclink'}));}
   else if(hash.get('access_token')&&hash.get('refresh_token')){
    ({error}=await supabase.auth.setSession({access_token:hash.get('access_token')!,refresh_token:hash.get('refresh_token')!}));
   }else return;
   if(alive&&error)setMessage('تعذر إكمال تسجيل الدخول: '+error.message);
  };
  void CapacitorApp.addListener('appUrlOpen',({url})=>{void processAuthUrl(url);}).then(handle=>{
   if(alive)removeListener=()=>{void handle.remove();};else void handle.remove();
  }).catch(error=>console.warn('Android auth callback listener failed:',error));
  void CapacitorApp.getLaunchUrl().then(launch=>{if(launch?.url)void processAuthUrl(launch.url);}).catch(error=>console.warn('Android launch URL check failed:',error));
  return()=>{alive=false;removeListener?.();};
 },[]);
 useEffect(()=>{if(!user)return; let alive=true; (async()=>{setCloudState('جارٍ تحميل المسودات السحابية...'); const {data,error}=await supabase.from('content_drafts').select('id,title,body,status,updated_at,planned_for').order('updated_at',{ascending:false}); if(!alive)return; if(error){setCloudState('تعذر تحميل المسودات السحابية');setMessage('تعذر تحميل المسودات: '+error.message);return;} const remote=(data||[]).map((d:any)=>({id:d.id,title:d.title,body:d.body,status:(d.status==='ready'?'ready':'draft') as Draft['status'],updatedAt:d.updated_at,plannedFor:d.planned_for??null})); setDrafts(prev=>{const map=new Map(prev.map(d=>[d.id,d])); for(const d of remote){const local=map.get(d.id); if(!local||new Date(d.updatedAt).getTime()>new Date(local.updatedAt).getTime())map.set(d.id,d);} return [...map.values()].sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));}); setCloudState('تم تحميل السحابة مع الحفاظ على النسخ المحلية الأحدث');})(); return ()=>{alive=false;};},[user?.id]);
 useEffect(()=>{if(active==='مساعد المحتوى')setAssistantOpen(true);},[active]);
 useEffect(()=>{document.title='NASSER | Nasser Social AI';},[]);
 const totals=useMemo(()=>posts.reduce((a,p)=>({likes:a.likes+(p.metrics?.likes||0),comments:a.comments+(p.metrics?.comments||0),shares:a.shares+(p.metrics?.shares||0)}),{likes:0,comments:0,shares:0}),[posts]);
 const engagement=totals.likes+totals.comments+totals.shares;
 const quality=useMemo(()=>assessDraft(body),[body]);
 const filtered=posts.filter(p=>p.body.toLowerCase().includes(query.toLowerCase()));
 const duplicateDraftIds=useMemo(()=>{const counts=new Map<string,number>();const key=(d:Draft)=>[d.title,d.body].map(v=>v.normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim()).join('|');drafts.forEach(d=>counts.set(key(d),(counts.get(key(d))||0)+1));return new Set(drafts.filter(d=>(counts.get(key(d)) ?? 0)>1).map(d=>d.id));},[drafts]);
 const visibleDrafts=useMemo(()=>{const term=draftSearch.trim().toLocaleLowerCase();const list=drafts.filter(d=>(draftStatus==='all'||d.status===draftStatus)&&(!term||d.title.toLocaleLowerCase().includes(term)||d.body.toLocaleLowerCase().includes(term)));return list.sort((a,b)=>draftSort==='oldest'?a.updatedAt.localeCompare(b.updatedAt):draftSort==='scheduled'?(a.plannedFor||'9999').localeCompare(b.plannedFor||'9999'):b.updatedAt.localeCompare(a.updatedAt));},[drafts,draftSearch,draftStatus,draftSort]);
 async function importFile(file?:File){if(!file)return;if(file.size>MAX_IMPORT_BYTES){setMessage('حجم الملف يتجاوز الحد المسموح (10 ميغابايت).');return;}const ownerAtStart=storageOwnerRef.current;try{const raw=await readFile(file);if(storageOwnerRef.current!==ownerAtStart){setMessage('تغير الحساب أثناء قراءة الملف؛ أُلغيت عملية الاستيراد لحماية بيانات الحسابات.');return;}let imported:Post[]=[];if(file.name.toLowerCase().endsWith('.json')){const parsed=JSON.parse(raw);const arr=Array.isArray(parsed)?parsed:(parsed.data||parsed.posts||parsed);if(!Array.isArray(arr))throw new Error('صيغة JSON غير مدعومة');imported=arr.map((p:any,i:number)=>({id:String(p.id||`json-${Date.now()}-${i}`),body:String(p.message||p.text||p.content||p.body||''),published_at:p.created_time||p.date||p.published_at,permalink:p.permalink_url||p.permalink,metrics:{likes:Number(p.likes?.summary?.total_count??p.likes??0)||0,comments:Number(p.comments?.summary?.total_count??p.comments??0)||0,shares:Number(p.shares?.count??p.shares??0)||0},source:'manual_import'})).filter(p=>p.body);}else imported=parseCSV(raw);if(!imported.length)throw new Error('لم نعثر على منشورات. تأكد من وجود عمود للنص مثل message أو text أو content.');if(storageOwnerRef.current!==ownerAtStart){setMessage('تغير الحساب أثناء قراءة الملف؛ أُلغيت عملية الاستيراد لحماية بيانات الحسابات.');return;}const known=new Set(postsRef.current.map(p=>p.permalink||`${p.published_at||''}|${p.body.trim()}`));const unique=imported.filter(p=>{const key=p.permalink||`${p.published_at||''}|${p.body.trim()}`;if(known.has(key))return false;known.add(key);return true;});if(storageOwnerRef.current!==ownerAtStart)return;postsRef.current=[...unique,...postsRef.current];setPosts(prev=>storageOwnerRef.current===ownerAtStart?[...unique,...prev]:prev);setMessage(unique.length?`تم استيراد ${unique.length} منشورًا جديدًا، وتجاوز ${imported.length-unique.length} مكررًا.`:'كل المنشورات في الملف موجودة مسبقًا.');setActive('تحليل المحتوى');}catch(e){setMessage(e instanceof Error?e.message:'تعذر قراءة الملف.');}}
 async function saveDraft(){if(!body.trim()){setMessage('اكتب محتوى المسودة أولًا.');return;}const d:Draft={id:(user&&editingId&&!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(editingId))?crypto.randomUUID():(editingId||crypto.randomUUID()),title:title.trim()||'مسودة جديدة',body:body.trim(),status:'draft',updatedAt:new Date().toISOString()};setDrafts(prev=>editingId?prev.map(x=>x.id===editingId?d:x):[d,...prev]);if(user){const payload={id:d.id,user_id:user.id,title:d.title,body:d.body,status:d.status,planned_for:d.plannedFor??null,updated_at:d.updatedAt};const result=await supabase.from('content_drafts').upsert(payload,{onConflict:'id'});if(result.error)setMessage('حُفظت محليًا، لكن تعذرت المزامنة: '+result.error.message);else setMessage('حُفظت المسودة وتزامنت مع السحابة.');}else setMessage('حُفظت المسودة على هذا الجهاز. سجّل الدخول لمزامنتها سحابيًا.');setTitle('');setBody('');setEditingId(null);}
 async function sendGoogleLogin(){setAuthBusy(true);try{const native=Capacitor.isNativePlatform();const {data,error}=await supabase.auth.signInWithOAuth({provider:'google',options:{redirectTo:getAuthRedirectUrl(),skipBrowserRedirect:native}});if(error)throw error;if(native&&data.url){if(Capacitor.isPluginAvailable('Browser')){try{await Browser.open({url:data.url});}catch(browserError){console.warn('Capacitor Browser unavailable; falling back to in-app OAuth navigation:',browserError);window.location.assign(data.url);}}else{console.warn('Capacitor Browser plugin is not registered; using OAuth navigation fallback.');window.location.assign(data.url);}}else if(native&&!data.url)throw new Error('لم يُرجع خادم المصادقة رابط تسجيل الدخول.');}catch(error){setMessage('تعذر بدء تسجيل الدخول عبر Google: '+(error instanceof Error?error.message:'خطأ غير معروف'));}finally{setAuthBusy(false);}}
 async function sendMagicLink(){if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(authEmail)){setMessage('أدخل بريدًا إلكترونيًا صحيحًا.');return;}setAuthBusy(true);const {error}=await supabase.auth.signInWithOtp({email:authEmail,options:{emailRedirectTo:getAuthRedirectUrl()}});setAuthBusy(false);setMessage(error?'تعذر إرسال رابط الدخول: '+error.message:'أرسلنا رابط دخول إلى بريدك. افتحه على هذا الجهاز لإكمال تسجيل الدخول.');}
 async function logout(){await supabase.auth.signOut();setMessage('تم تسجيل الخروج.');}
 async function runAI(task:'improve'|'ideas'|'shorten'|'hooks'|'proofread'){
  const source=body.trim();if(!source){setMessage('اكتب نصًا أولًا ليعمل عليه المساعد.');return;}
  setAiBusy(true);
  try{
   if(user){
    const {data,error}=await supabase.functions.invoke('content-assistant',{body:{task,content:source,audience:'الجمهور المستهدف للعلامة NASSER',tone:'احترافي وواضح وجذاب'}});
    if(error||typeof data?.result!=='string'||!data.result.trim())throw new Error(data?.error||error?.message||'ai_response_unavailable');
    setBody(data.result.trim());setMessage('اكتمل التحرير بالذكاء الاصطناعي عبر الخدمة السحابية. راجع الحقائق والنص قبل الحفظ أو الجدولة.');
   }else{setBody(runLocalTask(task,source));setMessage('عولج النص محليًا بقواعد أساسية. سجّل الدخول لتفعيل التحرير التوليدي السحابي.');}
  }catch{setBody(runLocalTask(task,source));setMessage('تعذر الوصول إلى المساعد السحابي؛ عُرض بديل محلي أساسي. راجع النتيجة يدويًا.');}
  finally{setAiBusy(false);}
 }
 async function checkAI(){
  if(!user){setMessage('المساعد المحلي متاح. سجّل الدخول لفحص الخدمة التوليدية السحابية.');return;}
  setAiBusy(true);try{const {data,error}=await supabase.functions.invoke('content-assistant',{body:{task:'health'}});if(error||!data?.ok)throw new Error('health_check_failed');setMessage(data.configured?.openai?'المساعد السحابي متصل ومهيأ.':'الخدمة متاحة لكن مفتاح مزوّد الذكاء الاصطناعي غير مضبوط.');}catch{setMessage('تعذر فحص المساعد السحابي الآن؛ يمكنك متابعة التحرير المحلي.');}finally{setAiBusy(false);}
 }
 async function scheduleDraft(id:string,value:string){const plannedFor=value?new Date(value).toISOString():null;const draft=drafts.find(item=>item.id===id);if(!draft)return;setDrafts(prev=>prev.map(item=>item.id===id?{...item,plannedFor}:item));if(user){const {error}=await supabase.from('content_drafts').upsert({id,user_id:user.id,title:draft.title,body:draft.body,status:draft.status,planned_for:plannedFor,updated_at:new Date().toISOString()},{onConflict:'id'});if(error){setMessage('حُفظ الموعد محليًا لكن تعذرت مزامنته: '+error.message);return;}}setMessage(plannedFor?'تم حفظ موعد الخطة التحريرية.':'تم إلغاء موعد الخطة التحريرية.');}
 async function deleteDraft(id:string){const isRemoteId=/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(id);if(user&&isRemoteId){const {error}=await supabase.from('content_drafts').delete().eq('id',id);if(error){setMessage('تعذر حذف المسودة من السحابة: '+error.message);return;}}setDrafts(prev=>prev.filter(x=>x.id!==id));setMessage(user&&isRemoteId?'تم حذف المسودة من الجهاز والسحابة.':'تم حذف المسودة من هذا الجهاز.');}
 function downloadReport(){const data={schema:'nasser-social-ai-backup',version:1,generated_at:new Date().toISOString(),posts,drafts,summary:{posts_count:posts.length,engagement:totals}};const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='nasser-social-ai-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 function exportPostsCSV(){const q=(v:unknown)=>{let value=String(v??'');if(/^[\\s]*[=+@]/.test(value)||/^[\\s]*-[0-9]/.test(value))value="'"+value;return `"${value.replace(/"/g,'""')}"`;};const lines=[['message','published_at','permalink','likes','comments','shares'].join(','),...posts.map(p=>[p.body,p.published_at,p.permalink,p.metrics?.likes||0,p.metrics?.comments||0,p.metrics?.shares||0].map(q).join(','))];const blob=new Blob(['\\uFEFF'+lines.join('\\r\\n')],{type:'text/csv;charset=utf-8'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='nasser-social-ai-posts.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 async function restoreBackup(file?:File){if(!file)return;if(file.size>MAX_IMPORT_BYTES){setMessage('حجم النسخة الاحتياطية يتجاوز 10 ميغابايت.');return;}const ownerAtStart=storageOwnerRef.current;try{const raw=await readFile(file);if(storageOwnerRef.current!==ownerAtStart){setMessage('تغير الحساب أثناء قراءة النسخة؛ أُلغيت الاستعادة لحماية بيانات الحسابات.');return;}const data=JSON.parse(raw);if(data.schema!=='nasser-social-ai-backup'||data.version!==1||!Array.isArray(data.posts)||!Array.isArray(data.drafts))throw new Error('ملف النسخة الاحتياطية غير صالح أو غير مدعوم.');if(data.posts.length>10000||data.drafts.length>5000)throw new Error('تحتوي النسخة على عدد سجلات يتجاوز الحد الآمن.');const validPosts=data.posts.every((p:any)=>p&&typeof p.id==='string'&&typeof p.body==='string'&&(!p.metrics||typeof p.metrics==='object'));const validDrafts=data.drafts.every((d:any)=>d&&typeof d.id==='string'&&typeof d.title==='string'&&typeof d.body==='string'&&(d.status==='draft'||d.status==='ready')&&typeof d.updatedAt==='string');if(!validPosts||!validDrafts)throw new Error('تحتوي النسخة على سجلات غير مكتملة أو بصيغة غير صحيحة.');if(storageOwnerRef.current!==ownerAtStart)return;if(!confirm(`سيتم استبدال البيانات المحلية الحالية بـ ${data.posts.length} منشور و${data.drafts.length} مسودة. لن تُرفع المسودات إلى السحابة تلقائيًا. هل تتابع؟`))return;if(storageOwnerRef.current!==ownerAtStart){setMessage('تغير الحساب؛ أُلغيت الاستعادة.');return;}setPosts(data.posts);setDrafts(data.drafts);setMessage('تمت استعادة النسخة الاحتياطية محليًا بنجاح.');}catch(e){setMessage(e instanceof Error?e.message:'تعذرت استعادة الملف.');}}
 const go=(s:string)=>{setActive(s);try{sessionStorage.setItem('nsa_active_page',s);}catch{}setMessage('');};
 if(!sessionReady)return <div className="shell"><main className="main" role="status" aria-live="polite"><div className="panel" style={{maxWidth:560,margin:'12vh auto',textAlign:'center'}}><div className="bot-icon"><ShieldCheck size={24}/></div><h2>جارٍ التحقق من جلسة الحساب</h2><p>نجهّز مساحة العمل الخاصة بك قبل عرض المنشورات والمسودات أو السماح بتعديلها.</p></div></main></div>;
 return <div className="shell"><aside className="sidebar"><div className="brand"><div className="brand-mark identity-monogram" aria-label="NASSER">N</div><div className="brand-copy"><b>NASSER <span>SOCIAL AI</span></b><small>منصة إدارة المحتوى الذكية</small><small className="brand-tagline">من الواقع إلى التأثير</small></div></div><div className="workspace"><span className="avatar">N</span><div><b>NASSER</b><small>ناصر منصور ثابت أحمد ضوره</small></div><ChevronLeft size={16}/></div><div className="nav-label">القائمة الرئيسية</div><nav>{nav.map(([label,Icon])=><button key={label} className={active===label?'selected':''} onClick={()=>go(label)}><Icon size={18}/>{label}{label==='التكاملات'&&<i>1</i>}</button>)}</nav><div className="sidebar-bottom"><div className="secure"><ShieldCheck size={18}/><div><b>حسابك محمي</b><small>لا تحفظ كلمة مرور فيسبوك</small></div></div><small className="version">الإصدار · 0.6.0</small></div></aside>
 <main className="main"><header><div className="crumb">مساحة العمل <span>/</span> {active}</div><div className="header-actions"><span className="tag">{cloudState}</span>{user?<button className="outline" onClick={()=>void logout()}>تسجيل الخروج</button>:<button className="primary" onClick={()=>go('الإعدادات')}>تسجيل الدخول</button>}<button className="icon-btn" title="مساعدة"><CircleHelp size={18}/></button><button className="profile" type="button" aria-label="هوية NASSER"><span className="avatar">N</span><span><b>NASSER</b><small style={{display:"block",fontSize:10,opacity:.75}}>ناصر منصور ثابت أحمد ضوره</small></span></button></div></header>
 {message&&<div className="toast" role="status"><CheckCircle2 size={17}/>{message}<button onClick={()=>setMessage('')}>×</button></div>}
 {active==='نظرة عامة'&&<><section className="welcome"><div><div className="eyebrow"><Sparkles size={14}/> مركز القيادة الذكي</div><h1>مرحبًا بك في <em>NASSER SOCIAL AI</em></h1><p>حوّل بيانات المحتوى إلى قرارات أوضح وأفكار أقوى وخطة نشر منظمة.</p></div><button className="primary" onClick={()=>go('التكاملات')}><Plus size={17}/> ربط مصدر بيانات</button></section><div className="notice"><ShieldCheck size={19}/><div><b>الخصوصية أولًا</b><span>لا يتصل التطبيق بحسابك الشخصي تلقائيًا. استورد بياناتك بنفسك أو استخدم تكاملًا رسميًا مصرحًا به. لن نطلب كلمة مرورك أو رموز الدخول.</span></div></div><div className="section-title"><div><h2>ملخص الأداء</h2><p>المؤشرات محسوبة من الملفات المستوردة إلى هذا الجهاز.</p></div><button className="ghost" onClick={()=>go('التقارير')}>عرض التقارير <ChevronLeft size={16}/></button></div><div className="stats">{[['المنشورات المستوردة',String(posts.length),'من ملفاتك',FileText],['إجمالي التفاعل',String(engagement),'إعجابات وتعليقات ومشاركات',Activity],['المسودات المحفوظة',String(drafts.length),'محفوظة محليًا',Users],['متوسط التفاعل',posts.length?String(Math.round(engagement/posts.length)):'—','لكل منشور',Gauge]].map(([label,value,note,Icon]:any)=><article className="stat" key={label}><div className="stat-top"><span>{label}</span><Icon size={19}/></div><strong>{value}</strong><small>{note}</small></article>)}</div><div className="grid"><article className="panel chart-panel"><div className="panel-head"><div><h3>أحدث المنشورات</h3><p>آخر ما استوردته من بيانات</p></div><span className="tag">{posts.length} منشور</span></div>{posts.length?<div className="post-list">{posts.slice(0,4).map(p=><div className="post-row" key={p.id}><p>{p.body.slice(0,150)}{p.body.length>150?'…':''}</p><small>{p.published_at||'تاريخ غير متاح'} · تفاعل: {(p.metrics?.likes||0)+(p.metrics?.comments||0)+(p.metrics?.shares||0)}</small></div>)}</div>:<div className="empty-chart"><div className="chart-icon"><BarChart3 size={30}/></div><b>لوحة التحليل جاهزة لاستقبال بياناتك</b><span>استورد ملف CSV أو JSON لبدء التحليل.</span><button className="outline" onClick={()=>go('التكاملات')}>إعداد مصدر البيانات <ChevronLeft size={15}/></button></div>}</article><article className="panel assistant-panel"><div className="bot-icon"><Bot size={23}/></div><h3>مساعد المحتوى الذكي</h3><p>أنشئ مسودات وأفكارًا قابلة للتعديل والحفظ.</p>{starterIdeas.map((idea,i)=><button className="prompt prompt-button" key={idea} onClick={()=>{setTitle(`فكرة منشور ${i+1}`);setBody(idea);go('منشئ المنشورات');}}><Sparkles size={16}/><span>{idea}</span><ChevronLeft size={15}/></button>)}<button className="primary full" onClick={()=>{setAssistantOpen(true);}}>فتح مساعد المحتوى</button></article></div></>}
 {active==='مساعد المحتوى'&&<><PageTitle title="مساعد المحتوى" desc="افتح المساعد المحلي لإعداد الأفكار والمسودات ومراجعة النصوص."/><div className="panel settings-panel"><h3>مساعد Nasser المحلي</h3><p>المساعد متاح دون تسجيل دخول، ويعمل حاليًا بقواعد وقوالب محلية أساسية.</p><button className="primary" onClick={()=>setAssistantOpen(true)}>فتح المحادثة</button></div></>}
 {active==='تحليل المحتوى'&&<><PageTitle title="تحليل المحتوى" desc="استعرض مؤشرات صفحات Facebook الرسمية والمنشورات المستوردة." action={<button className="primary" onClick={()=>fileRef.current?.click()}><Upload size={16}/> استيراد بيانات</button>}/><Suspense fallback={<div className="panel" role="status">جارٍ تحميل لوحة التحليلات...</div>}><InsightsPanel user={user}/></Suspense><div className="stats">{[['المنشورات',posts.length],['الإعجابات',totals.likes],['التعليقات',totals.comments],['المشاركات',totals.shares]].map(([l,v])=><article className="stat" key={String(l)}><div className="stat-top">{l}</div><strong>{v}</strong></article>)}</div><div className="panel"><div className="toolbar"><div className="searchbox"><Search size={16}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="ابحث داخل المنشورات..."/></div><span className="muted">{filtered.length} نتيجة</span></div>{filtered.length?<div className="table-wrap"><table><thead><tr><th>محتوى المنشور</th><th>التاريخ</th><th>الإعجابات</th><th>التعليقات</th><th>المشاركات</th></tr></thead><tbody>{filtered.map(p=><tr key={p.id}><td className="content-cell">{p.body}</td><td>{p.published_at||'—'}</td><td>{p.metrics?.likes||0}</td><td>{p.metrics?.comments||0}</td><td>{p.metrics?.shares||0}</td></tr>)}</tbody></table></div>:<Empty title="لا توجد منشورات مستوردة" text="استورد ملف CSV أو JSON يحتوي على منشوراتك لعرض التحليل."/>}</div></>}
 {active==='منشئ المنشورات'&&<><PageTitle title="منشئ المنشورات" desc="اكتب المحتوى واحفظه كمسودة. النشر إلى الملف الشخصي غير متاح تلقائيًا."/><div className="editor-layout"><section className="panel editor"><label>عنوان المسودة<input value={title} onChange={e=>setTitle(e.target.value)} placeholder="مثال: فكرة منشور الأسبوع"/></label><label>نص المنشور<textarea rows={9} value={body} onChange={e=>setBody(e.target.value)} placeholder="اكتب فكرتك هنا..."/></label><section className="panel" style={{margin:'12px 0'}}><div className="panel-head"><div><h3>فحص جودة المحتوى</h3><p>تقييم محلي سريع؛ لا يرسل نصك إلى أي خدمة.</p></div><strong>{body.trim()?quality.score+'%':'—'}</strong></div><div className="stats">{quality.checks.map(check=><article className="stat" key={check.label}><div className="stat-top"><span>{check.label}</span><span aria-label={check.ok?'مكتمل':'يحتاج مراجعة'}>{check.ok?'✓':'○'}</span></div><small>{check.ok?'مستوفى':check.tip}</small></article>)}</div><small className="muted">الوسوم: {quality.hashtags} · الروابط: {quality.links} · النتيجة إرشادية وليست معيارًا رسميًا للمنصات.</small></section><div className="editor-bottom"><span>{body.length} حرفًا</span><button className="outline" disabled={aiBusy} onClick={()=>void runAI('improve')}>{aiBusy?'جارٍ العمل...':'تحسين بالذكاء الاصطناعي'}</button><button className="outline" disabled={aiBusy} onClick={()=>void runAI('ideas')}>أفكار إضافية</button><button className="outline" disabled={aiBusy} onClick={()=>void runAI('hooks')}>عناوين جذابة</button><button className="outline" disabled={aiBusy} onClick={()=>void runAI('shorten')}>اختصار</button><button className="outline" disabled={aiBusy} onClick={()=>void runAI('proofread')}>تدقيق لغوي</button><button className="outline" disabled={aiBusy} onClick={()=>void checkAI()}>فحص المساعد</button><button className="primary" onClick={()=>void saveDraft()}><Save size={16}/> {editingId?'تحديث المسودة':'حفظ المسودة'}</button>{editingId&&<button className="outline" onClick={()=>{setEditingId(null);setTitle('');setBody('');}}>إلغاء التعديل</button>}</div></section><aside className="panel tips"><div className="bot-icon"><Bot size={22}/></div><h3>قواعد منشور فعّال</h3><ul><li>ابدأ بجملة تلفت الانتباه دون مبالغة.</li><li>قدّم فكرة واحدة واضحة وقيمة ملموسة.</li><li>اختم بسؤال مناسب يشجع الحوار.</li><li>راجع المعلومات قبل النشر.</li></ul><button className="outline" onClick={()=>setBody(b=>b+(b?'\n\n':'')+'ما رأيك؟ شاركنا وجهة نظرك في التعليقات.')}>إضافة سؤال ختامي</button></aside></div><div className="section-title subhead"><div><h2>مركز إدارة المسودات</h2><p>ابحث وصنّف ورتّب المسودات، مع تنبيه للمحتوى المتطابق دون حذفه تلقائيًا.</p></div><span className="tag">{drafts.length} مسودة</span></div><div className="panel draft-manager"><div className="draft-toolbar"><div className="searchbox"><Search size={16}/><input value={draftSearch} onChange={e=>setDraftSearch(e.target.value)} placeholder="ابحث في العنوان أو النص..."/></div><select aria-label="تصفية حسب الحالة" value={draftStatus} onChange={e=>setDraftStatus(e.target.value)}><option value="all">كل الحالات</option><option value="draft">مسودة</option><option value="ready">جاهزة</option></select><select aria-label="ترتيب المسودات" value={draftSort} onChange={e=>setDraftSort(e.target.value)}><option value="newest">الأحدث تعديلًا</option><option value="oldest">الأقدم تعديلًا</option><option value="scheduled">حسب الموعد</option></select></div><small className="muted">{visibleDrafts.length} نتيجة · المسودات المتشابهة تُعلّم للمراجعة ولا تُحذف تلقائيًا.</small></div><div className="draft-grid">{visibleDrafts.map(d=><article className="panel draft" key={d.id}><div className="draft-title-row"><b>{d.title}</b>{duplicateDraftIds.has(d.id)&&<span className="status duplicate-status">محتوى متطابق محتمل</span>}</div><p>{d.body}</p><small>{new Date(d.updatedAt).toLocaleString('ar')} · {d.status==='ready'?'جاهزة':'مسودة'}{d.plannedFor?' · موعد: '+new Date(d.plannedFor).toLocaleString('ar'):''}</small><div><button className="outline" onClick={()=>{setEditingId(d.id);setTitle(d.title);setBody(d.body);window.scrollTo({top:0,behavior:'smooth'});}}>تعديل</button><button className="icon-btn danger" title="حذف" onClick={()=>void deleteDraft(d.id)}><Trash2 size={15}/></button></div></article>)}</div>{drafts.length===0&&<Empty title="لا توجد مسودات بعد" text="أنشئ أول مسودة واحفظها للرجوع إليها لاحقًا."/>}{drafts.length>0&&visibleDrafts.length===0&&<Empty title="لا توجد نتائج مطابقة" text="غيّر كلمات البحث أو مرشح الحالة لعرض مسودات أخرى."/>}</>}
 {active==='التعليقات والجمهور'&&<><PageTitle title="التعليقات والجمهور" desc="أضف التعليقات التي تملك حق استخدامها، وابحث فيها وفرزها محليًا."/><Suspense fallback={<div className="panel" role="status">جارٍ تحميل مساحة الجمهور...</div>}><CommentsPanel key={user?.id??'guest'} ownerId={user?.id??'guest'}/></Suspense></>}
 {active==='التقويم التحريري'&&<><PageTitle title="التقويم التحريري" desc="نظّم أفكارك ومسوداتك. هذه النسخة لا تنشر تلقائيًا."/><div className="panel"><div className="calendar-head"><CalendarDays size={25}/><div><b>خطة محتوى مرنة</b><p>اختر مسودة من استوديو المحتوى وحدد موعد نشرها يدويًا في منصتك.</p></div></div>{drafts.length?[...drafts].sort((a,b)=>(a.plannedFor||'9999').localeCompare(b.plannedFor||'9999')).map(d=><div className="post-row" key={d.id}><b>{d.title}</b><p>{d.body.slice(0,130)}</p><small>{d.plannedFor?('موعد مخطط: '+new Date(d.plannedFor).toLocaleString('ar')):'غير مجدول'} · آخر تعديل: {new Date(d.updatedAt).toLocaleDateString('ar')}</small><label>موعد النشر المقترح<input type="datetime-local" value={d.plannedFor?new Date(new Date(d.plannedFor).getTime()-new Date(d.plannedFor).getTimezoneOffset()*60000).toISOString().slice(0,16):''} onChange={e=>void scheduleDraft(d.id,e.target.value)}/></label></div>):<Empty title="لا توجد عناصر في التقويم" text="أنشئ مسودات أولًا لتظهر هنا ضمن خطة المحتوى."/>}</div></>}
 {active==='منشوراتي'&&<><PageTitle title="منشوراتي" desc="واجهة موحدة لمراجعة المنشورات المنشورة عبر المنصات المرتبطة. تُعرض البيانات المتاحة فقط، مع توضيح أي قيود في سجل كل منصة."/><Suspense fallback={<div className="panel" role="status">جارٍ تحميل المنشورات...</div>}><PublishedPostsHub user={user}/></Suspense></>}{active==='المكتبة الإسلامية'&&<><PageTitle title="المكتبة الإسلامية" desc="مكتبة مركزية للأذكار والأدعية والرقية، قابلة للبحث وتحويل النصوص إلى مسودات للمراجعة."/><Suspense fallback={<div className="panel" role="status">جارٍ تحميل المكتبة الإسلامية...</div>}><IslamicContentPanel onCreateDraft={(draftTitle,draftBody)=>{setTitle(draftTitle);setBody(draftBody);go('منشئ المنشورات');}}/></Suspense></>}{active==='الذاكرة المركزية'&&<><PageTitle title="الذاكرة المركزية" desc="سجّل قرارات المشاريع وتفضيلات العمل في ذاكرة خاصة بحسابك، مع تحكم كامل في التعديل والأرشفة والحذف."/><Suspense fallback={<div className="panel" role="status">جارٍ تحميل الذاكرة...</div>}><MemoryPanel user={user}/></Suspense></>}{active==='التقارير'&&<><PageTitle title="التقارير" desc="تقارير موحدة تفصل بين البيانات المستوردة ومؤشرات المنصات الرسمية وسجل النشر."/><Suspense fallback={<div className="panel" role="status">جارٍ تحميل مركز التقارير...</div>}><ReportsPanel user={user} posts={posts} draftsCount={drafts.length}/></Suspense></>}
 {active==='التكاملات'&&<><PageTitle title="التكاملات ومصادر البيانات" desc="اختر التكامل الذي تريد إدارته؛ الأقسام مطوية لتسهيل الوصول وتقليل التمرير."/><div className="integration-accordion-list"><Suspense fallback={<div className="panel" role="status">جارٍ تحميل التكاملات...</div>}><IntegrationAccordion title="Blogger" description="قراءة المقالات واستيرادها إلى المسودات"><BloggerPanel user={user}/></IntegrationAccordion><IntegrationAccordion title="الحسابات الاجتماعية الإضافية" description="Instagram وThreads وLinkedIn وTikTok وYouTube وTelegram وPinterest"><AdditionalPlatformsPanel/></IntegrationAccordion><IntegrationAccordion title="مصادر RSS / Atom" description="إضافة وربط موجزات المدونات والمواقع في مكان واحد"><RSSPanel user={user}/></IntegrationAccordion><IntegrationAccordion title="المنشورات المجدولة" description="إدارة المنشورات والمواعيد"><ScheduledPostsPanel user={user}/></IntegrationAccordion><IntegrationAccordion title="X" description="ربط حساب X وإدارة المنشورات"><XPanel user={user}/></IntegrationAccordion><IntegrationAccordion title="Mastodon" description="إدارة اتصال Mastodon"><MastodonPanel user={user}/></IntegrationAccordion><IntegrationAccordion title="Facebook" description="إدارة صفحات Facebook والربط الرسمي"><FacebookPanel user={user}/></IntegrationAccordion></Suspense></div><div className="panel import-panel"><div className="upload-icon"><Upload size={23}/></div><div><h3>استيراد ملف بيانات</h3><p>يدعم التطبيق ملفات CSV وJSON. تبقى البيانات في تخزين المتصفح في هذه النسخة.</p><button className="primary" onClick={()=>fileRef.current?.click()}><Upload size={16}/> اختيار ملف</button><button className="outline" onClick={()=>setMessage('CSV: أعمدة مقترحة message أو text وcreated_time وpermalink_url وlikes وcomments وshares. JSON: مصفوفة من الكائنات التي تحتوي على message أو text.')}>عرض الصيغ المدعومة</button></div></div><input ref={fileRef} type="file" accept=".csv,.json,text/csv,application/json" hidden onChange={e=>{void importFile(e.target.files?.[0]);e.currentTarget.value='';}}/><div className="notice"><ShieldCheck size={18}/><div><b>تنبيه أمني</b><span>لا ترفع ملفات تحتوي على كلمات مرور أو رموز جلسات أو بيانات خاصة لا تحتاجها للتحليل. لا تضع مفاتيح سرية في الواجهة الأمامية.</span></div></div></>}
 {active==='الإعدادات'&&<><PageTitle title="الإعدادات" desc="إعدادات النسخة المحلية وإدارة بيانات مساحة العمل."/><div className="panel settings-panel"><h3>تسجيل الدخول والمزامنة السحابية</h3><p>أدخل بريدك الإلكتروني لإرسال رابط دخول آمن. لا نطلب كلمة مرور فيسبوك.</p>{user?<p>تم تسجيل الدخول: {user.email||user.id}. حالة السحابة: {cloudState}</p>:<><div className="settings-actions"><button className="primary" disabled={authBusy} onClick={()=>void sendGoogleLogin()}>{authBusy?'جارٍ التحويل...':'المتابعة باستخدام Google'}</button><input type="email" value={authEmail} onChange={e=>setAuthEmail(e.target.value)} placeholder="البريد الإلكتروني"/><button className="outline" disabled={authBusy} onClick={()=>void sendMagicLink()}>{authBusy?'جارٍ الإرسال...':'إرسال رابط الدخول بالبريد'}</button></div><small className="muted">قد يتطلب تسجيل Google تفعيل مزوّد Google في إعدادات Supabase أولًا.</small></>}</div><div className="panel settings-panel"><h3>إدارة البيانات المحلية</h3><p>المسودات والمنشورات المستوردة محفوظة في تخزين المتصفح على هذا الجهاز فقط.</p><div className="settings-actions"><button className="outline" onClick={downloadReport}><Download size={15}/> تصدير نسخة احتياطية</button><button className="outline" onClick={()=>document.getElementById('restore-backup-input')?.click()}><Upload size={15}/> استعادة نسخة</button><button className="outline" onClick={exportPostsCSV}><Download size={15}/> تصدير المنشورات CSV</button><input id="restore-backup-input" type="file" accept="application/json,.json" hidden onChange={e=>{void restoreBackup(e.target.files?.[0]);e.currentTarget.value='';}}/><button className="outline danger" onClick={()=>{if(confirm('هل تريد حذف جميع المنشورات المستوردة؟'))setPosts([]);}}><Trash2 size={15}/> حذف المنشورات المستوردة</button><button className="outline danger" onClick={()=>{if(confirm('هل تريد حذف جميع المسودات؟'))setDrafts([]);}}><Trash2 size={15}/> حذف المسودات</button></div></div><div className="panel settings-panel"><h3>حالة الربط</h3><p>المساعد المحلي يعمل دون مفتاح API أو رصيد، وتبقى معالجة النصوص على جهازك. تكامل Meta ينتظر إعداد تطبيق OAuth وموافقات الصلاحيات.</p><span className="status">وضع محلي تجريبي</span></div></>}
 <footer>© 2026 NASSER SOCIAL AI <span>مصمم لإدارة المحتوى بمسؤولية وخصوصية</span></footer></main><AssistantDock user={user} open={assistantOpen} onOpenChange={setAssistantOpen}/></div>
}

type AssistantMessage = { role: 'assistant' | 'user'; content: string; createdAt?: string };
const assistantSuggestions = ['اقترح لي أفكار منشورات لهذا الأسبوع','اكتب لي منشورًا احترافيًا عن الذكاء الاصطناعي','راجع هذا النص وحسّن افتتاحيته'];
function AssistantDock({user,open,onOpenChange}:{user:User|null;open:boolean;onOpenChange:(open:boolean)=>void}) {
 const [input,setInput]=useState('');
 const [busy,setBusy]=useState(false);
 const [notice,setNotice]=useState('');
 const [messages,setMessages]=useState<AssistantMessage[]>(()=>readStored<AssistantMessage[]>('nsa_assistant_messages',[{role:'assistant',content:'مرحبًا! أنا مساعد Nasser المحلي. أساعدك بقوالب المحتوى والأفكار والخطط والمراجعة الأساسية، دون مفتاح API أو إرسال نصوصك إلى خدمة خارجية.'}]));
 const endRef=useRef<HTMLDivElement|null>(null);
 useEffect(()=>{try{localStorage.setItem('nsa_assistant_messages',JSON.stringify(messages.slice(-81)));}catch{}},[messages]);
 useEffect(()=>{if(open)endRef.current?.scrollIntoView({behavior:'smooth',block:'end'});},[messages,busy,open]);
 async function sendMessage(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  const prompt=input.trim();
  if(!prompt||busy)return;
  setBusy(true);
  setInput('');
  setNotice('');
  const createdAt=new Date().toISOString();
  setMessages(prev=>[...prev,{role:'user',content:prompt,createdAt}]);
  try{
   if(!user){
    const reply=localChatReply(prompt);
    setMessages(prev=>[...prev,{role:'assistant',content:reply,createdAt}]);
    setNotice('وضع محلي: سجّل الدخول لتفعيل الردود التوليدية عبر OpenAI. لم يُرسل نصك إلى خدمة خارجية.');
    return;
   }
   const history=messages.slice(-8).map(item=>({role:item.role,content:item.content}));
   const {data,error}=await supabase.functions.invoke('content-assistant',{body:{task:'chat',content:prompt,history}});
   if(error) throw error;
   if(typeof data?.result!=='string'||!data.result.trim()) throw new Error('empty_ai_response');
   setMessages(prev=>[...prev,{role:'assistant',content:data.result.trim(),createdAt}]);
   setNotice('تم الرد بواسطة OpenAI عبر Supabase.');
  }catch(error){
   const reply=localChatReply(prompt);
   setMessages(prev=>[...prev,{role:'assistant',content:reply,createdAt}]);
   const detail=error instanceof Error?error.message:'تعذر الاتصال بالخدمة';
   setNotice('تعذر الوصول إلى OpenAI ('+detail+'). عُرض رد محلي بديل؛ لا تعتبره ردًا توليديًا أو تحققًا من الحقائق.');
  }finally{
   setBusy(false);
  }
 }
 return <div className="assistant-dock">
  {open&&<section className="assistant-window" role="dialog" aria-label="مساعد Nasser Social AI">
   <div className="assistant-head">
    <div className="assistant-identity"><span className="assistant-avatar"><Bot size={21}/></span><div><b>مساعد Nasser الذكي</b><small>{user?'مسجّل الدخول — OpenAI عبر Supabase':'وضع محلي — دون تسجيل دخول'}</small></div></div>
    <div className="assistant-head-actions"><button className="assistant-close" type="button" aria-label="مسح سجل المحادثة" title="مسح سجل المحادثة" onClick={()=>{if(window.confirm('هل تريد مسح سجل المساعد المحفوظ على هذا الجهاز؟')){setMessages([{role:'assistant',content:'بدأنا محادثة جديدة. كيف أساعدك في إعداد المحتوى؟'}]);setNotice('تم مسح سجل المحادثة من هذا الجهاز.');}}}><Trash2 size={16}/></button><button className="assistant-close" type="button" aria-label="إغلاق المساعد" onClick={()=>onOpenChange(false)}><X size={18}/></button></div>
   </div>
   <div className="assistant-intro"><Sparkles size={15}/> {user?'يرسل طلبات المحادثة إلى OpenAI عبر Supabase. لا ينشر ولا يغيّر إعدادات حساباتك.':'الوضع المحلي متاح؛ سجّل الدخول لتفعيل OpenAI. لا ينشر ولا يغيّر إعدادات حساباتك.'}</div>
   <div className="assistant-messages" aria-live="polite">
    {messages.map((item,index)=><div className={`assistant-message ${item.role}`} key={`${item.createdAt??'welcome'}-${index}`}><div className="assistant-bubble"><span>{item.content}</span><small>{item.createdAt?new Date(item.createdAt).toLocaleTimeString('ar',{hour:'2-digit',minute:'2-digit'}):'رسالة ترحيبية'}</small></div></div>)}
    {messages.length===1&&!busy&&<div className="assistant-suggestions" aria-label="اقتراحات للبدء">{assistantSuggestions.map(suggestion=><button type="button" key={suggestion} onClick={()=>setInput(suggestion)}>{suggestion}</button>)}</div>}
    {busy&&<div className="assistant-message assistant"><span className="assistant-thinking"><LoaderCircle size={15}/> جارٍ التحضير...</span></div>}
    <div ref={endRef}/>
   </div>
   {notice&&<div className="assistant-notice">{notice}</div>}
   <form className="assistant-composer" onSubmit={sendMessage}>
    <textarea value={input} onChange={event=>setInput(event.target.value)} onKeyDown={event=>{if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();event.currentTarget.form?.requestSubmit();}}} placeholder="اكتب طلبك هنا..." rows={2} maxLength={2000}/>
    <button type="submit" aria-label="إرسال الرسالة" disabled={!input.trim()}><Send size={17}/></button>
   </form>
   <div className="assistant-footnote">عند نجاح الاتصال: ردود توليدية عبر OpenAI. عند تعذّره: رد محلي بديل موضّح. راجع المعلومات قبل النشر.</div>
  </section>}
  <button className={`assistant-launch ${open?'is-open':''}`} type="button" onClick={()=>onOpenChange(!open)} aria-expanded={open} aria-label={open?'إغلاق المساعد الذكي':'فتح المساعد الذكي'}>
   {open?<X size={20}/>:<Bot size={21}/>}<span>{open?'إغلاق':'المساعد الذكي'}</span>
  </button>
 </div>;
}

function PageTitle({title,desc,action}:{title:string;desc:string;action?:ReactNode}){return <section className="page-title"><div><div className="eyebrow"><Sparkles size={14}/> NASSER SOCIAL AI</div><h1>{title}</h1><p>{desc}</p></div>{action}</section>}
function IntegrationAccordion({title,description,children}:{title:string;description:string;children:ReactNode}){return <details className="integration-accordion"><summary><span className="integration-accordion-copy"><b>{title}</b><small>{description}</small></span><span className="integration-accordion-action">فتح القسم</span></summary><div className="integration-accordion-content">{children}</div></details>}
function Empty({title,text}:{title:string;text:string}){return <div className="empty-state"><div className="chart-icon"><FileText size={25}/></div><b>{title}</b><span>{text}</span></div>}
