import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode, type FormEvent } from 'react';
import type { User } from '@supabase/supabase-js';
import { supabase } from './supabase';
const MastodonPanel = lazy(() => import('./MastodonPanel'));
const XPanel = lazy(() => import('./XPanel'));
const FacebookPanel = lazy(() => import('./FacebookPanel'));
const InsightsPanel = lazy(() => import('./InsightsPanel'));
const ReportsPanel = lazy(() => import('./ReportsPanel'));
const ScheduledPostsPanel = lazy(() => import('./ScheduledPostsPanel'));
import { Activity, BarChart3, Bot, CalendarDays, ChevronLeft, CircleHelp, FileText, Gauge, LayoutDashboard, Link2, MessageCircle, Plus, Search, Settings, ShieldCheck, Sparkles, Users, WandSparkles, Upload, Download, Trash2, Save, CheckCircle2, Send, X, LoaderCircle } from 'lucide-react';

type Post = { id: string; body: string; published_at?: string; permalink?: string; metrics?: Record<string, number>; source?: string };
type Draft = { id: string; title: string; body: string; status: 'draft' | 'ready'; updatedAt: string; plannedFor?: string | null };
type AudienceComment = { id: string; body: string; created_at?: string };
const nav = [['نظرة عامة',LayoutDashboard],['تحليل المحتوى',BarChart3],['منشئ المنشورات',WandSparkles],['التعليقات والجمهور',MessageCircle],['التقويم التحريري',CalendarDays],['التقارير',FileText],['التكاملات',Link2],['الإعدادات',Settings]] as const;
const starterIdeas = ['قصة قصيرة من واقع العمل تحمل درسًا عمليًا','سؤال تفاعلي يفتح نقاشًا محترمًا مع الجمهور','معلومة مفيدة مرتبطة بمجال اهتمام متابعيك'];
const MAX_IMPORT_BYTES = 10 * 1024 * 1024;
const AUTH_REDIRECT_ORIGINS = new Set([
  'https://nasser-social-ai.vercel.app',
  'https://nasser-social-ai-git-feat-safe-multiplatform-scheduler-nasar721.vercel.app',
  'http://localhost:3000',
]);
function getAuthRedirectUrl(): string {
  const origin = window.location.origin;
  return AUTH_REDIRECT_ORIGINS.has(origin) ? `${origin}/` : 'https://nasser-social-ai.vercel.app/';
}

function readStored<T>(key:string, fallback:T):T { try { const raw=localStorage.getItem(key); return raw ? JSON.parse(raw) as T : fallback; } catch { return fallback; } }
function draftStorageKey(owner:string){return owner==='anonymous'?'nsa_drafts':`nsa_drafts_user_${owner}`;}
function workspaceStorageKey(prefix:string,owner:string){return owner==='anonymous'?prefix:`${prefix}_user_${owner}`;}
const readFile = (file: File) => new Promise<string>((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result ?? '')); r.onerror = reject; r.readAsText(file); });
function parseCSV(text: string): Post[] {
  const source = text.replace(/^\uFEFF/, '');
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
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[i + 1] === '\n') i++;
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
    const body = pick(values, ['message', 'text', 'content', 'body', 'comment', 'feedback', 'تعليق', 'المنشور', 'النص']);
    const date = pick(values, ['created_time', 'date', 'published', 'التاريخ']);
    const link = pick(values, ['permalink', 'url', 'الرابط']);
    const metric = (names: string[]) => {
      const column = headers.findIndex(header => names.some(name => header.includes(name)));
      if (column < 0) return undefined;
      const raw = values[column] ?? '';
      if (!raw.trim()) return undefined;
      const value = Number(raw);
      return Number.isFinite(value) && value >= 0 ? value : undefined;
    };
    const likes = metric(['like', 'reaction', 'الإعجاب']);
    const comments = metric(['comment', 'تعليق']);
    const shares = metric(['share', 'مشاركة']);
    const metrics = Object.fromEntries(Object.entries({ likes, comments, shares }).filter((entry): entry is [string, number] => entry[1] !== undefined));
    return { id: `csv-${Date.now()}-${index}`, body, published_at: date || undefined, permalink: link || undefined,
      ...(Object.keys(metrics).length ? { metrics } : {}),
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
 const [active,setActive]=useState<string>(()=>{try{const saved=sessionStorage.getItem('nsa_active_page');return saved&&['نظرة عامة','تحليل المحتوى','منشئ المنشورات','التعليقات والجمهور','التقويم التحريري','التقارير','التكاملات','الإعدادات'].includes(saved)?saved:'نظرة عامة';}catch{return 'نظرة عامة';}});
 const [user,setUser]=useState<User|null>(null); const [authEmail,setAuthEmail]=useState(''); const [authBusy,setAuthBusy]=useState(false); const [cloudState,setCloudState]=useState('جارٍ التحقق من الاتصال السحابي...'); const [aiBusy,setAiBusy]=useState(false);
 const [posts,setPosts]=useState<Post[]>(()=>readStored<Post[]>('nsa_posts',[])); const [postsOwner,setPostsOwner]=useState('anonymous');
 const [audienceComments,setAudienceComments]=useState<AudienceComment[]>(()=>readStored<AudienceComment[]>('nsa_audience_comments',[])); const [commentsOwner,setCommentsOwner]=useState('anonymous');
 const activeWorkspaceOwner=user?.id??'anonymous';
 const [drafts,setDrafts]=useState<Draft[]>(()=>readStored<Draft[]>('nsa_drafts',[])); const [draftsOwner,setDraftsOwner]=useState('anonymous'); const activeDraftOwner=user?.id??'anonymous';
 const [title,setTitle]=useState(''); const [body,setBody]=useState(''); const [editingId,setEditingId]=useState<string|null>(null); const [query,setQuery]=useState(''); const [draftSearch,setDraftSearch]=useState(''); const [draftStatus,setDraftStatus]=useState('all'); const [draftSort,setDraftSort]=useState('newest'); const [message,setMessage]=useState('');
 const fileRef=useRef<HTMLInputElement>(null); const audienceFileRef=useRef<HTMLInputElement>(null);
 useEffect(()=>{if(postsOwner!==activeWorkspaceOwner)return;try{localStorage.setItem(workspaceStorageKey('nsa_posts',activeWorkspaceOwner),JSON.stringify(posts));}catch{setMessage('تعذر حفظ المنشورات محليًا؛ تحقق من مساحة التخزين.');}},[posts,postsOwner,activeWorkspaceOwner]);
 useEffect(()=>{if(postsOwner===activeWorkspaceOwner)return;setPosts(readStored<Post[]>(workspaceStorageKey('nsa_posts',activeWorkspaceOwner),[]));setPostsOwner(activeWorkspaceOwner);},[activeWorkspaceOwner,postsOwner]);
 useEffect(()=>{if(commentsOwner!==activeWorkspaceOwner)return;try{localStorage.setItem(workspaceStorageKey('nsa_audience_comments',activeWorkspaceOwner),JSON.stringify(audienceComments));}catch{setMessage('تعذر حفظ التعليقات محليًا؛ تحقق من مساحة التخزين.');}},[audienceComments,commentsOwner,activeWorkspaceOwner]);
 useEffect(()=>{if(commentsOwner===activeWorkspaceOwner)return;setAudienceComments(readStored<AudienceComment[]>(workspaceStorageKey('nsa_audience_comments',activeWorkspaceOwner),[]));setCommentsOwner(activeWorkspaceOwner);},[activeWorkspaceOwner,commentsOwner]);
 useEffect(()=>{if(draftsOwner!==activeDraftOwner)return; try{localStorage.setItem(draftStorageKey(activeDraftOwner),JSON.stringify(drafts));}catch{setMessage('تعذر حفظ المسودات محليًا؛ تحقق من مساحة التخزين.');}},[drafts,draftsOwner,activeDraftOwner]);
  useEffect(()=>{if(draftsOwner===activeDraftOwner)return; setDrafts(readStored<Draft[]>(draftStorageKey(activeDraftOwner),[])); setDraftsOwner(activeDraftOwner); setEditingId(null); setTitle(''); setBody('');},[activeDraftOwner,draftsOwner]);
 useEffect(()=>{let alive=true; supabase.auth.getSession().then(({data})=>{if(alive){setUser(data.session?.user??null);setCloudState(data.session?.user?'متصل بالسحابة':'لم تسجل الدخول');}}); const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,session)=>{setUser(session?.user??null);setCloudState(session?.user?'متصل بالسحابة':'لم تسجل الدخول');}); return ()=>{alive=false;subscription.unsubscribe();};},[]);
 useEffect(()=>{if(!user||draftsOwner!==user.id)return; let alive=true; (async()=>{setCloudState('جارٍ تحميل المسودات السحابية...'); const {data,error}=await supabase.from('content_drafts').select('id,title,body,status,updated_at,planned_for').eq('user_id',user.id).order('updated_at',{ascending:false}); if(!alive)return; if(error){setCloudState('تعذر تحميل المسودات السحابية');setMessage('تعذر تحميل المسودات: '+error.message);return;} const remote=(data||[]).map((d:any)=>({id:d.id,title:d.title,body:d.body,status:(d.status==='ready'?'ready':'draft') as Draft['status'],updatedAt:d.updated_at,plannedFor:d.planned_for??null})); setDrafts(prev=>{const map=new Map(prev.map(d=>[d.id,d])); for(const d of remote){const local=map.get(d.id); if(!local||new Date(d.updatedAt).getTime()>new Date(local.updatedAt).getTime())map.set(d.id,d);} return [...map.values()].sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));}); setCloudState('تم تحميل السحابة مع الحفاظ على النسخ المحلية الأحدث');})(); return ()=>{alive=false;};},[user?.id,draftsOwner]);
 const totals=useMemo(()=>posts.reduce((a,p)=>({likes:a.likes+(p.metrics?.likes||0),comments:a.comments+(p.metrics?.comments||0),shares:a.shares+(p.metrics?.shares||0)}),{likes:0,comments:0,shares:0}),[posts]);
 const engagement=totals.likes+totals.comments+totals.shares;
 const audienceInsights=useMemo(()=>{const positive=['ممتاز','رائع','شكرا','شكراً','أحب','جميل','مفيد','مبدع','نجاح','مميز'];const negative=['سيء','سيئ','مشكلة','فشل','ضعيف','صعب','للأسف','خطأ','متأخر'];const stop=new Set(['هذا','هذه','ذلك','تلك','على','إلى','الى','من','في','عن','مع','ما','ماذا','كيف','هل','أنا','نحن','انت','أنت','هو','هي','كان','كانت','يكون','كل','قد','لم','لن','لا','ماهو','الذي','التي','ثم','بعد','قبل','عند','بين','حتى','كما','اذا','إذا','او','أو','هناك','هنا','لكن','فقط','جدا','جداً']);let pos=0,neg=0,mixed=0,neutral=0,questions=0;const words=new Map<string,number>();for(const item of audienceComments){const t=item.body.toLocaleLowerCase('ar');if(/[؟?]/.test(t))questions++;const hasPositive=positive.some(w=>t.includes(w));const hasNegative=negative.some(w=>t.includes(w));if(hasPositive&&hasNegative)mixed++;else if(hasPositive)pos++;else if(hasNegative)neg++;else neutral++;for(const token of t.match(/[\\p{L}]{3,}/gu)||[]){if(!stop.has(token))words.set(token,(words.get(token)||0)+1);}}return {positive:pos,negative:neg,mixed,neutral,questions,keywords:[...words.entries()].sort((a,b)=>b[1]-a[1]).slice(0,8)};},[audienceComments]);
 const quality=useMemo(()=>assessDraft(body),[body]);
 const filtered=posts.filter(p=>p.body.toLowerCase().includes(query.toLowerCase()));
 const duplicateDraftIds=useMemo(()=>{const counts=new Map<string,number>();const key=(d:Draft)=>[d.title,d.body].map(v=>v.normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim()).join('|');drafts.forEach(d=>counts.set(key(d),(counts.get(key(d))||0)+1));return new Set(drafts.filter(d=>(counts.get(key(d)) ?? 0)>1).map(d=>d.id));},[drafts]);
 const visibleDrafts=useMemo(()=>{const term=draftSearch.trim().toLocaleLowerCase();const list=drafts.filter(d=>(draftStatus==='all'||d.status===draftStatus)&&(!term||d.title.toLocaleLowerCase().includes(term)||d.body.toLocaleLowerCase().includes(term)));return list.sort((a,b)=>draftSort==='oldest'?a.updatedAt.localeCompare(b.updatedAt):draftSort==='scheduled'?(a.plannedFor||'9999').localeCompare(b.plannedFor||'9999'):b.updatedAt.localeCompare(a.updatedAt));},[drafts,draftSearch,draftStatus,draftSort]);
 async function importFile(file?:File){if(!file)return;if(file.size>MAX_IMPORT_BYTES){setMessage('حجم الملف يتجاوز الحد المسموح (10 ميغابايت).');return;}try{const raw=await readFile(file);let imported:Post[]=[];if(file.name.toLowerCase().endsWith('.json')){const parsed=JSON.parse(raw);const arr=Array.isArray(parsed)?parsed:(parsed.data||parsed.posts||parsed);if(!Array.isArray(arr))throw new Error('صيغة JSON غير مدعومة');imported=arr.map((p:any,i:number)=>({id:String(p.id||`json-${Date.now()}-${i}`),body:String(p.message||p.text||p.content||p.body||''),published_at:p.created_time||p.date||p.published_at,permalink:p.permalink_url||p.permalink,metrics:Object.fromEntries(Object.entries({likes:p.likes==null?undefined:Number(p.likes?.summary?.total_count??p.likes),comments:p.comments==null?undefined:Number(p.comments?.summary?.total_count??p.comments),shares:p.shares==null?undefined:Number(p.shares?.count??p.shares)}).filter((entry):entry is [string,number]=>typeof entry[1]==='number'&&Number.isFinite(entry[1])&&entry[1]>=0)),source:'manual_import'})).filter(p=>p.body);}else imported=parseCSV(raw);if(!imported.length)throw new Error('لم نعثر على منشورات. تأكد من وجود عمود للنص مثل message أو text أو content.');const known=new Set(posts.map(p=>p.permalink||`${p.published_at||''}|${p.body.trim()}`));const unique=imported.filter(p=>{const key=p.permalink||`${p.published_at||''}|${p.body.trim()}`;if(known.has(key))return false;known.add(key);return true;});setPosts(prev=>[...unique,...prev]);setMessage(unique.length?`تم استيراد ${unique.length} منشورًا جديدًا، وتجاوز ${imported.length-unique.length} مكررًا.`:'كل المنشورات في الملف موجودة مسبقًا.');setActive('تحليل المحتوى');}catch(e){setMessage(e instanceof Error?e.message:'تعذر قراءة الملف.');}}
 async function importAudienceFile(file?:File){if(!file)return;if(file.size>MAX_IMPORT_BYTES){setMessage('حجم الملف يتجاوز 10 ميغابايت.');return;}try{const raw=await readFile(file);let imported:AudienceComment[]=[];if(file.name.toLowerCase().endsWith('.json')){const parsed=JSON.parse(raw);const rows=Array.isArray(parsed)?parsed:(parsed.comments||parsed.data||[]);if(!Array.isArray(rows))throw new Error('صيغة JSON غير مدعومة.');imported=rows.map((row:any,index:number)=>({id:String(row.id||`comment-${Date.now()}-${index}`),body:String(row.comment||row.message||row.text||row.content||''),created_at:row.created_time||row.created_at||row.date})).filter(row=>row.body.trim());}else{imported=parseCSV(raw).map(row=>({id:row.id,body:row.body,created_at:row.published_at}));}if(!imported.length)throw new Error('لم نعثر على تعليقات. استخدم عمود comment أو text أو message.');const known=new Set(audienceComments.map(item=>item.body.trim().toLocaleLowerCase('ar')));const unique=imported.filter(item=>{const key=item.body.trim().toLocaleLowerCase('ar');if(known.has(key))return false;known.add(key);return true;});setAudienceComments(prev=>[...unique,...prev]);setMessage(`تم استيراد ${unique.length} تعليقًا جديدًا وتجاوز ${imported.length-unique.length} مكررًا. التحليل محلي على جهازك.`);}catch(error){setMessage(error instanceof Error?error.message:'تعذر قراءة ملف التعليقات.');}}
 async function saveDraft(){if(!body.trim()){setMessage('اكتب محتوى المسودة أولًا.');return;}const d:Draft={id:(user&&editingId&&!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(editingId))?crypto.randomUUID():(editingId||crypto.randomUUID()),title:title.trim()||'مسودة جديدة',body:body.trim(),status:'draft',updatedAt:new Date().toISOString()};setDrafts(prev=>editingId?prev.map(x=>x.id===editingId?d:x):[d,...prev]);if(user){const payload={id:d.id,user_id:user.id,title:d.title,body:d.body,status:d.status,planned_for:d.plannedFor??null,updated_at:d.updatedAt};const result=await supabase.from('content_drafts').upsert(payload,{onConflict:'id'});if(result.error)setMessage('حُفظت محليًا، لكن تعذرت المزامنة: '+result.error.message);else setMessage('حُفظت المسودة وتزامنت مع السحابة.');}else setMessage('حُفظت المسودة على هذا الجهاز. سجّل الدخول لمزامنتها سحابيًا.');setTitle('');setBody('');setEditingId(null);}
 async function sendGoogleLogin(){setAuthBusy(true);const {error}=await supabase.auth.signInWithOAuth({provider:'google',options:{redirectTo:getAuthRedirectUrl()}});setAuthBusy(false);if(error)setMessage('تعذر بدء تسجيل الدخول عبر Google: '+error.message);}
 async function sendMagicLink(){if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(authEmail)){setMessage('أدخل بريدًا إلكترونيًا صحيحًا.');return;}setAuthBusy(true);const {error}=await supabase.auth.signInWithOtp({email:authEmail,options:{emailRedirectTo:getAuthRedirectUrl()}});setAuthBusy(false);setMessage(error?'تعذر إرسال رابط الدخول: '+error.message:'أرسلنا رابط دخول إلى بريدك. افتحه على هذا الجهاز لإكمال تسجيل الدخول.');}
 async function logout(){await supabase.auth.signOut();setMessage('تم تسجيل الخروج.');}
 async function runAI(task:'improve'|'ideas'|'shorten'|'hooks'|'proofread'){
  if(!body.trim()){setMessage('اكتب نصًا أولًا ليعمل عليه المساعد.');return;}
  setAiBusy(true);
  try{setBody(runLocalTask(task,body));setMessage('تمت المعالجة محليًا على هذا الجهاز دون إرسال النص إلى خدمة خارجية. راجع النتيجة قبل استخدامها.');}
  catch{setMessage('تعذرت المعالجة المحلية؛ حاول مرة أخرى.');}
  finally{setAiBusy(false);}
 }
 async function checkAI(){setMessage('المساعد المحلي جاهز. لا يحتاج إلى مفتاح API أو رصيد، ولا يرسل نصوصك إلى مزوّد خارجي. قدراته تعتمد على قواعد وقوالب أساسية.');}
 async function scheduleDraft(id:string,value:string){const draft=drafts.find(item=>item.id===id);if(!draft)return;let plannedFor:string|null=null;if(value){const parsed=new Date(value);if(!Number.isFinite(parsed.getTime())){setMessage('صيغة الموعد غير صحيحة.');return;}if(parsed.getTime()<Date.now()){setMessage('اختر موعدًا مستقبليًا للخطة التحريرية.');return;}plannedFor=parsed.toISOString();}const updatedAt=new Date().toISOString();setDrafts(prev=>prev.map(item=>item.id===id?{...item,plannedFor,updatedAt}:item));if(user){const {error}=await supabase.from('content_drafts').upsert({id,user_id:user.id,title:draft.title,body:draft.body,status:draft.status,planned_for:plannedFor,updated_at:updatedAt},{onConflict:'id'});if(error){setMessage('حُفظ الموعد محليًا لكن تعذرت مزامنته: '+error.message);return;}}setMessage(plannedFor?'تم حفظ موعد الخطة التحريرية.':'تم إلغاء موعد الخطة التحريرية.');}
 async function deleteDraft(id:string){const isRemoteId=/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(id);if(user&&isRemoteId){const {error}=await supabase.from('content_drafts').delete().eq('id',id).eq('user_id',user.id);if(error){setMessage('تعذر حذف المسودة من السحابة: '+error.message);return;}}setDrafts(prev=>prev.filter(x=>x.id!==id));setMessage(user&&isRemoteId?'تم حذف المسودة من الجهاز والسحابة.':'تم حذف المسودة من هذا الجهاز.');}
 function downloadReport(){const data={schema:'nasser-social-ai-backup',version:3,owner:{type:activeWorkspaceOwner==='anonymous'?'anonymous':'user',id:activeWorkspaceOwner},generated_at:new Date().toISOString(),posts,drafts,audience_comments:audienceComments,summary:{posts_count:posts.length,drafts_count:drafts.length,audience_comments_count:audienceComments.length,engagement:totals}};const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='nasser-social-ai-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 function exportAudienceCSV(){const q=(v:unknown)=>{let value=String(v??'');if(/^[\s]*[=+\-@]/.test(value))value="'"+value;return `"${value.replace(/"/g,'""')}"`;};const lines=[['comment','created_at'].join(','),...audienceComments.map(item=>[item.body,item.created_at].map(q).join(','))];const blob=new Blob(['\uFEFF'+lines.join('\r\n')],{type:'text/csv;charset=utf-8'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='nasser-social-ai-comments.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 function exportPostsCSV(){const q=(v:unknown)=>{let value=String(v??'');if(/^[\s]*[=+\-@]/.test(value))value="'"+value;return `"${value.replace(/"/g,'""')}"`;};const lines=[['message','published_at','permalink','likes','comments','shares'].join(','),...posts.map(p=>[p.body,p.published_at,p.permalink,p.metrics?.likes??'',p.metrics?.comments??'',p.metrics?.shares??''].map(q).join(','))];const blob=new Blob(['\uFEFF'+lines.join('\r\n')],{type:'text/csv;charset=utf-8'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='nasser-social-ai-posts.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 async function restoreBackup(file?:File) {
  if (!file) return;
  if (file.size > MAX_IMPORT_BYTES) {
    setMessage('حجم النسخة الاحتياطية يتجاوز 10 ميغابايت.');
    return;
  }
  try {
    const data = JSON.parse(await readFile(file));
    if (!data || typeof data !== 'object' || data.schema !== 'nasser-social-ai-backup' ||
      ![1, 2, 3].includes(data.version) || !Array.isArray(data.posts) || !Array.isArray(data.drafts) ||
      (data.audience_comments !== undefined && !Array.isArray(data.audience_comments))) {
      throw new Error('ملف النسخة الاحتياطية غير صالح أو غير مدعوم.');
    }
    if (postsOwner !== activeWorkspaceOwner || commentsOwner !== activeWorkspaceOwner || draftsOwner !== activeDraftOwner) {
      throw new Error('انتظر اكتمال تحميل بيانات مساحة الحساب الحالية قبل استعادة النسخة.');
    }
    if (data.version === 3) {
      const ownerMatches = data.owner && data.owner.id === activeWorkspaceOwner &&
        data.owner.type === (activeWorkspaceOwner === 'anonymous' ? 'anonymous' : 'user');
      if (!ownerMatches) throw new Error('هذه النسخة الاحتياطية تخص مساحة حساب مختلفة؛ لم يتم تغيير أي بيانات.');
    } else if (activeWorkspaceOwner !== 'anonymous') {
      throw new Error('هذه نسخة قديمة لا تحتوي على هوية مالك موثوقة. سجّل الخروج لاستعادتها في مساحة الاستخدام المجهول، أو أنشئ نسخة جديدة من الحساب الأصلي.');
    }
    const comments = data.audience_comments ?? [];
    if (data.posts.length > 10000 || data.drafts.length > 5000 || comments.length > 20000) {
      throw new Error('تحتوي النسخة على عدد سجلات يتجاوز الحد الآمن.');
    }
    const validOptionalText = (value: unknown) => value === undefined || value === null || typeof value === 'string';
    const validPosts = data.posts.every((post: any) => {
      if (!post || typeof post.id !== 'string' || !post.id.trim() || typeof post.body !== 'string' ||
        !validOptionalText(post.published_at) || !validOptionalText(post.permalink) || !validOptionalText(post.source)) return false;
      if (post.metrics === undefined || post.metrics === null) return true;
      if (typeof post.metrics !== 'object' || Array.isArray(post.metrics)) return false;
      return Object.entries(post.metrics).every(([key, value]) =>
        typeof key === 'string' && key.length > 0 && typeof value === 'number' && Number.isFinite(value) && value >= 0
      );
    });
    const validDrafts = data.drafts.every((draft: any) => draft && typeof draft.id === 'string' && draft.id.trim() &&
      typeof draft.title === 'string' && typeof draft.body === 'string' &&
      (draft.status === 'draft' || draft.status === 'ready') &&
      typeof draft.updatedAt === 'string' && Number.isFinite(new Date(draft.updatedAt).getTime()) &&
      (draft.plannedFor === undefined || draft.plannedFor === null ||
        (typeof draft.plannedFor === 'string' && Number.isFinite(new Date(draft.plannedFor).getTime()))));
    const validComments = comments.every((item: any) => item && typeof item.id === 'string' && item.id.trim() &&
      typeof item.body === 'string' && validOptionalText(item.created_at));
    const hasUniqueIds = (items: any[]) => {
      const ids = items.map(item => item.id);
      return new Set(ids).size === ids.length;
    };
    if (!validPosts || !validDrafts || !validComments ||
      !hasUniqueIds(data.posts) || !hasUniqueIds(data.drafts) || !hasUniqueIds(comments)) {
      throw new Error('تحتوي النسخة على سجلات غير مكتملة أو مؤشرات غير رقمية أو معرّفات مكررة. لم يتم تغيير بياناتك.');
    }
    if (!confirm(`سيتم استبدال البيانات المحلية الحالية بـ ${data.posts.length} منشور و${data.drafts.length} مسودة و${comments.length} تعليق. لن تُرفع البيانات إلى السحابة تلقائيًا. هل تتابع؟`)) return;
    setPosts(data.posts);
    setDrafts(data.drafts);
    setAudienceComments(comments);
    setMessage('تمت استعادة المنشورات والمسودات وتعليقات الجمهور محليًا بنجاح.');
  } catch (error) {
    setMessage(error instanceof Error ? error.message : 'تعذرت استعادة الملف.');
  }
}
 const go=(s:string)=>{setActive(s);try{sessionStorage.setItem('nsa_active_page',s);}catch{}setMessage('');};
 return <div className="shell"><aside className="sidebar"><div className="brand"><div className="brand-mark">N</div><div><b>NASSER <span>SOCIAL AI</span></b><small>منصة إدارة المحتوى الذكية</small></div></div><div className="workspace"><span className="avatar">N</span><div><b>مساحة ناصر</b><small>مساحة العمل الشخصية</small></div><ChevronLeft size={16}/></div><div className="nav-label">القائمة الرئيسية</div><nav>{nav.map(([label,Icon])=><button key={label} className={active===label?'selected':''} onClick={()=>go(label)}><Icon size={18}/>{label}{label==='التكاملات'&&<i>1</i>}</button>)}</nav><div className="sidebar-bottom"><div className="secure"><ShieldCheck size={18}/><div><b>حسابك محمي</b><small>لا تحفظ كلمة مرور فيسبوك</small></div></div><small className="version">الإصدار · 0.6.0</small></div></aside>
 <main className="main"><header><div className="crumb">مساحة العمل <span>/</span> {active}</div><div className="header-actions"><span className="tag">{cloudState}</span>{user?<button className="outline" onClick={()=>void logout()}>تسجيل الخروج</button>:<button className="primary" onClick={()=>go('الإعدادات')}>تسجيل الدخول</button>}<button className="icon-btn" title="مساعدة"><CircleHelp size={18}/></button><button className="profile"><span className="avatar">N</span><span>مساحة ناصر</span></button></div></header>
 {message&&<div className="toast" role="status"><CheckCircle2 size={17}/>{message}<button onClick={()=>setMessage('')}>×</button></div>}
 {active==='نظرة عامة'&&<><section className="welcome"><div><div className="eyebrow"><Sparkles size={14}/> مركز القيادة الذكي</div><h1>مرحبًا بك في <em>NASSER SOCIAL AI</em></h1><p>حوّل بيانات المحتوى إلى قرارات أوضح وأفكار أقوى وخطة نشر منظمة.</p></div><button className="primary" onClick={()=>go('التكاملات')}><Plus size={17}/> ربط مصدر بيانات</button></section><div className="notice"><ShieldCheck size={19}/><div><b>الخصوصية أولًا</b><span>لا يتصل التطبيق بحسابك الشخصي تلقائيًا. استورد بياناتك بنفسك أو استخدم تكاملًا رسميًا مصرحًا به. لن نطلب كلمة مرورك أو رموز الدخول.</span></div></div><div className="section-title"><div><h2>ملخص الأداء</h2><p>المؤشرات محسوبة من الملفات المستوردة إلى هذا الجهاز.</p></div><button className="ghost" onClick={()=>go('التقارير')}>عرض التقارير <ChevronLeft size={16}/></button></div><div className="stats">{[['المنشورات المستوردة',String(posts.length),'من ملفاتك',FileText],['إجمالي التفاعل',String(engagement),'إعجابات وتعليقات ومشاركات',Activity],['المسودات المحفوظة',String(drafts.length),'محفوظة محليًا',Users],['متوسط التفاعل',posts.length?String(Math.round(engagement/posts.length)):'—','لكل منشور',Gauge]].map(([label,value,note,Icon]:any)=><article className="stat" key={label}><div className="stat-top"><span>{label}</span><Icon size={19}/></div><strong>{value}</strong><small>{note}</small></article>)}</div><div className="grid"><article className="panel chart-panel"><div className="panel-head"><div><h3>أحدث المنشورات</h3><p>آخر ما استوردته من بيانات</p></div><span className="tag">{posts.length} منشور</span></div>{posts.length?<div className="post-list">{posts.slice(0,4).map(p=><div className="post-row" key={p.id}><p>{p.body.slice(0,150)}{p.body.length>150?'…':''}</p><small>{p.published_at||'تاريخ غير متاح'} · تفاعل: {(p.metrics?.likes||0)+(p.metrics?.comments||0)+(p.metrics?.shares||0)}</small></div>)}</div>:<div className="empty-chart"><div className="chart-icon"><BarChart3 size={30}/></div><b>لوحة التحليل جاهزة لاستقبال بياناتك</b><span>استورد ملف CSV أو JSON لبدء التحليل.</span><button className="outline" onClick={()=>go('التكاملات')}>إعداد مصدر البيانات <ChevronLeft size={15}/></button></div>}</article><article className="panel assistant-panel"><div className="bot-icon"><Bot size={23}/></div><h3>مساعد المحتوى الذكي</h3><p>أنشئ مسودات وأفكارًا قابلة للتعديل والحفظ.</p>{starterIdeas.map((idea,i)=><button className="prompt prompt-button" key={idea} onClick={()=>{setTitle(`فكرة منشور ${i+1}`);setBody(idea);go('منشئ المنشورات');}}><Sparkles size={16}/><span>{idea}</span><ChevronLeft size={15}/></button>)}<button className="primary full" onClick={()=>go('منشئ المنشورات')}>فتح استوديو المحتوى</button></article></div></>}
 {active==='تحليل المحتوى'&&<><PageTitle title="تحليل المحتوى" desc="استعرض مؤشرات صفحات Facebook الرسمية والمنشورات المستوردة." action={<button className="primary" onClick={()=>fileRef.current?.click()}><Upload size={16}/> استيراد بيانات</button>}/><Suspense fallback={<div className="panel" role="status">جارٍ تحميل لوحة التحليلات...</div>}><InsightsPanel user={user}/></Suspense><div className="stats">{[['المنشورات',posts.length],['الإعجابات',totals.likes],['التعليقات',totals.comments],['المشاركات',totals.shares]].map(([l,v])=><article className="stat" key={String(l)}><div className="stat-top">{l}</div><strong>{v}</strong></article>)}</div><div className="panel"><div className="toolbar"><div className="searchbox"><Search size={16}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="ابحث داخل المنشورات..."/></div><span className="muted">{filtered.length} نتيجة</span></div>{filtered.length?<div className="table-wrap"><table><thead><tr><th>محتوى المنشور</th><th>التاريخ</th><th>الإعجابات</th><th>التعليقات</th><th>المشاركات</th></tr></thead><tbody>{filtered.map(p=><tr key={p.id}><td className="content-cell">{p.body}</td><td>{p.published_at||'—'}</td><td>{p.metrics?.likes||0}</td><td>{p.metrics?.comments||0}</td><td>{p.metrics?.shares||0}</td></tr>)}</tbody></table></div>:<Empty title="لا توجد منشورات مستوردة" text="استورد ملف CSV أو JSON يحتوي على منشوراتك لعرض التحليل."/>}</div></>}
 {active==='منشئ المنشورات'&&<><PageTitle title="منشئ المنشورات" desc="اكتب المحتوى واحفظه كمسودة. النشر إلى الملف الشخصي غير متاح تلقائيًا."/><div className="editor-layout"><section className="panel editor"><label>عنوان المسودة<input value={title} onChange={e=>setTitle(e.target.value)} placeholder="مثال: فكرة منشور الأسبوع"/></label><label>نص المنشور<textarea rows={9} value={body} onChange={e=>setBody(e.target.value)} placeholder="اكتب فكرتك هنا..."/></label><section className="panel" style={{margin:'12px 0'}}><div className="panel-head"><div><h3>فحص جودة المحتوى</h3><p>تقييم محلي سريع؛ لا يرسل نصك إلى أي خدمة.</p></div><strong>{body.trim()?quality.score+'%':'—'}</strong></div><div className="stats">{quality.checks.map(check=><article className="stat" key={check.label}><div className="stat-top"><span>{check.label}</span><span aria-label={check.ok?'مكتمل':'يحتاج مراجعة'}>{check.ok?'✓':'○'}</span></div><small>{check.ok?'مستوفى':check.tip}</small></article>)}</div><small className="muted">الوسوم: {quality.hashtags} · الروابط: {quality.links} · النتيجة إرشادية وليست معيارًا رسميًا للمنصات.</small></section><div className="editor-bottom"><span>{body.length} حرفًا</span><button className="outline" disabled={aiBusy} onClick={()=>void runAI('improve')}>{aiBusy?'جارٍ العمل...':'تحسين بالذكاء الاصطناعي'}</button><button className="outline" disabled={aiBusy} onClick={()=>void runAI('ideas')}>أفكار إضافية</button><button className="outline" disabled={aiBusy} onClick={()=>void runAI('hooks')}>عناوين جذابة</button><button className="outline" disabled={aiBusy} onClick={()=>void runAI('shorten')}>اختصار</button><button className="outline" disabled={aiBusy} onClick={()=>void runAI('proofread')}>تدقيق لغوي</button><button className="outline" disabled={aiBusy} onClick={()=>void checkAI()}>فحص المساعد</button><button className="primary" onClick={()=>void saveDraft()}><Save size={16}/> {editingId?'تحديث المسودة':'حفظ المسودة'}</button>{editingId&&<button className="outline" onClick={()=>{setEditingId(null);setTitle('');setBody('');}}>إلغاء التعديل</button>}</div></section><aside className="panel tips"><div className="bot-icon"><Bot size={22}/></div><h3>قواعد منشور فعّال</h3><ul><li>ابدأ بجملة تلفت الانتباه دون مبالغة.</li><li>قدّم فكرة واحدة واضحة وقيمة ملموسة.</li><li>اختم بسؤال مناسب يشجع الحوار.</li><li>راجع المعلومات قبل النشر.</li></ul><button className="outline" onClick={()=>setBody(b=>b+(b?'\n\n':'')+'ما رأيك؟ شاركنا وجهة نظرك في التعليقات.')}>إضافة سؤال ختامي</button></aside></div><div className="section-title subhead"><div><h2>مركز إدارة المسودات</h2><p>ابحث وصنّف ورتّب المسودات، مع تنبيه للمحتوى المتطابق دون حذفه تلقائيًا.</p></div><span className="tag">{drafts.length} مسودة</span></div><div className="panel draft-manager"><div className="draft-toolbar"><div className="searchbox"><Search size={16}/><input value={draftSearch} onChange={e=>setDraftSearch(e.target.value)} placeholder="ابحث في العنوان أو النص..."/></div><select aria-label="تصفية حسب الحالة" value={draftStatus} onChange={e=>setDraftStatus(e.target.value)}><option value="all">كل الحالات</option><option value="draft">مسودة</option><option value="ready">جاهزة</option></select><select aria-label="ترتيب المسودات" value={draftSort} onChange={e=>setDraftSort(e.target.value)}><option value="newest">الأحدث تعديلًا</option><option value="oldest">الأقدم تعديلًا</option><option value="scheduled">حسب الموعد</option></select></div><small className="muted">{visibleDrafts.length} نتيجة · المسودات المتشابهة تُعلّم للمراجعة ولا تُحذف تلقائيًا.</small></div><div className="draft-grid">{visibleDrafts.map(d=><article className="panel draft" key={d.id}><div className="draft-title-row"><b>{d.title}</b>{duplicateDraftIds.has(d.id)&&<span className="status duplicate-status">محتوى متطابق محتمل</span>}</div><p>{d.body}</p><small>{new Date(d.updatedAt).toLocaleString('ar')} · {d.status==='ready'?'جاهزة':'مسودة'}{d.plannedFor?' · موعد: '+new Date(d.plannedFor).toLocaleString('ar'):''}</small><div><button className="outline" onClick={()=>{setEditingId(d.id);setTitle(d.title);setBody(d.body);window.scrollTo({top:0,behavior:'smooth'});}}>تعديل</button><button className="icon-btn danger" title="حذف" onClick={()=>void deleteDraft(d.id)}><Trash2 size={15}/></button></div></article>)}</div>{drafts.length===0&&<Empty title="لا توجد مسودات بعد" text="أنشئ أول مسودة واحفظها للرجوع إليها لاحقًا."/>}{drafts.length>0&&visibleDrafts.length===0&&<Empty title="لا توجد نتائج مطابقة" text="غيّر كلمات البحث أو مرشح الحالة لعرض مسودات أخرى."/>}</>}
 {active==='التعليقات والجمهور'&&<>
<PageTitle title="التعليقات والجمهور" desc="استورد تعليقاتك وراقب الأسئلة والموضوعات المتكررة محليًا دون إرسال البيانات إلى خدمة خارجية." action={<><button className="outline" disabled={!audienceComments.length} onClick={exportAudienceCSV}><Download size={16}/> تصدير CSV</button><button className="primary" onClick={()=>audienceFileRef.current?.click()}><Upload size={16}/> استيراد التعليقات</button></>}/>
<input ref={audienceFileRef} type="file" accept=".csv,.json,text/csv,application/json" hidden onChange={event=>{void importAudienceFile(event.target.files?.[0]);event.currentTarget.value='';}}/>
<div className="notice"><ShieldCheck size={18}/><div><b>تحليل محلي يحترم الخصوصية</b><span>يحلّل التطبيق الملف الذي تختاره فقط، ولا يجمع التعليقات تلقائيًا.</span></div></div>
<div className="stats">
<article className="stat"><div className="stat-top">إجمالي التعليقات</div><strong>{audienceComments.length}</strong></article>
<article className="stat"><div className="stat-top">أسئلة الجمهور</div><strong>{audienceInsights.questions}</strong></article>
<article className="stat"><div className="stat-top">إشارات إيجابية</div><strong>{audienceInsights.positive}</strong></article>
<article className="stat"><div className="stat-top">إشارات سلبية</div><strong>{audienceInsights.negative}</strong></article>
</div>
<div className="grid">
<section className="panel"><h3>الموضوعات المتكررة</h3><p>الكلمات الأكثر تكرارًا في التعليقات المستوردة</p>
{audienceInsights.keywords.map(([word,count])=><div className="keyword-row" key={word}><b>{word}</b><small>{count}</small></div>)}
{audienceInsights.keywords.length===0&&<Empty title="لا توجد بيانات كافية" text="استورد ملف تعليقات CSV أو JSON لبدء التحليل."/>}
</section>
<section className="panel"><h3>مؤشرات النبرة</h3><p>تصنيف تقريبي يعتمد على كلمات مفتاحية، وليس فهمًا كاملًا للسياق.</p>
<div className="sentiment-list"><div><span>إيجابية</span><b>{audienceInsights.positive}</b></div><div><span>سلبية</span><b>{audienceInsights.negative}</b></div><div><span>مختلطة</span><b>{audienceInsights.mixed}</b></div><div><span>غير مصنفة</span><b>{audienceInsights.neutral}</b></div></div>
</section>
</div>
<section className="panel" style={{marginTop:16}}><h3>آخر التعليقات المستوردة</h3>
{audienceComments.slice(0,30).map(item=><div className="post-row" key={item.id}><p>{item.body}</p><small>{item.created_at||'تاريخ غير متاح'}</small></div>)}
{audienceComments.length===0&&<Empty title="لا توجد تعليقات بعد" text="اختر ملفًا لتظهر التعليقات هنا."/>}
{audienceComments.length>0&&<button className="outline danger" onClick={()=>{if(confirm('هل تريد حذف التعليقات المستوردة من هذا الجهاز؟'))setAudienceComments([]);}}>مسح البيانات المستوردة</button>}
</section>
</>}{active==='التقويم التحريري'&&<><PageTitle title="التقويم التحريري ومركز الجدولة" desc="خطط للمحتوى، وجدول المنشورات المعتمدة، وتابع حالة كل موعد من مكان واحد."/><Suspense fallback={<div className="panel" role="status">جارٍ تحميل مركز الجدولة...</div>}><ScheduledPostsPanel user={user}/></Suspense><div className="panel"><div className="calendar-head"><CalendarDays size={25}/><div><b>خطة محتوى مرنة</b><p>اختر مسودة من استوديو المحتوى وحدد موعد نشرها يدويًا في منصتك.</p></div></div>{drafts.length?[...drafts].sort((a,b)=>(a.plannedFor||'9999').localeCompare(b.plannedFor||'9999')).map(d=><div className="post-row" key={d.id}><b>{d.title}</b><p>{d.body.slice(0,130)}</p><small>{d.plannedFor?('موعد مخطط: '+new Date(d.plannedFor).toLocaleString('ar')):'غير مجدول'} · آخر تعديل: {new Date(d.updatedAt).toLocaleDateString('ar')}</small><label>موعد النشر المقترح<input type="datetime-local" value={d.plannedFor?new Date(new Date(d.plannedFor).getTime()-new Date(d.plannedFor).getTimezoneOffset()*60000).toISOString().slice(0,16):''} onChange={e=>void scheduleDraft(d.id,e.target.value)}/></label></div>):<Empty title="لا توجد عناصر في التقويم" text="أنشئ مسودات أولًا لتظهر هنا ضمن خطة المحتوى."/>}</div></>}
 {active==='التقارير'&&<><PageTitle title="التقارير" desc="تقارير موحدة تفصل بين البيانات المستوردة ومؤشرات المنصات الرسمية وسجل النشر."/><Suspense fallback={<div className="panel" role="status">جارٍ تحميل مركز التقارير...</div>}><ReportsPanel user={user} posts={posts} draftsCount={drafts.length}/></Suspense></>}
 {active==='التكاملات'&&<><PageTitle title="التكاملات ومصادر البيانات" desc="أضف بياناتك بأمان، أو جهّز التكامل الرسمي عندما تتوفر إعداداته."/><Suspense fallback={<div className="panel" role="status">جارٍ تحميل التكاملات...</div>}><XPanel user={user}/><MastodonPanel user={user}/><FacebookPanel user={user}/></Suspense><div className="panel import-panel"><div className="upload-icon"><Upload size={23}/></div><div><h3>استيراد ملف بيانات</h3><p>يدعم التطبيق ملفات CSV وJSON. تبقى البيانات في تخزين المتصفح في هذه النسخة.</p><button className="primary" onClick={()=>fileRef.current?.click()}><Upload size={16}/> اختيار ملف</button><button className="outline" onClick={()=>setMessage('CSV: أعمدة مقترحة message أو text وcreated_time وpermalink_url وlikes وcomments وshares. JSON: مصفوفة من الكائنات التي تحتوي على message أو text.')}>عرض الصيغ المدعومة</button></div></div><input ref={fileRef} type="file" accept=".csv,.json,text/csv,application/json" hidden onChange={e=>{void importFile(e.target.files?.[0]);e.currentTarget.value='';}}/><div className="notice"><ShieldCheck size={18}/><div><b>تنبيه أمني</b><span>لا ترفع ملفات تحتوي على كلمات مرور أو رموز جلسات أو بيانات خاصة لا تحتاجها للتحليل. لا تضع مفاتيح سرية في الواجهة الأمامية.</span></div></div></>}
 {active==='الإعدادات'&&<><PageTitle title="الإعدادات" desc="إعدادات النسخة المحلية وإدارة بيانات مساحة العمل."/><div className="panel settings-panel"><h3>تسجيل الدخول والمزامنة السحابية</h3><p>أدخل بريدك الإلكتروني لإرسال رابط دخول آمن. لا نطلب كلمة مرور فيسبوك.</p>{user?<p>تم تسجيل الدخول: {user.email||user.id}. حالة السحابة: {cloudState}</p>:<><div className="settings-actions"><button className="primary" disabled={authBusy} onClick={()=>void sendGoogleLogin()}>{authBusy?'جارٍ التحويل...':'المتابعة باستخدام Google'}</button><input type="email" value={authEmail} onChange={e=>setAuthEmail(e.target.value)} placeholder="البريد الإلكتروني"/><button className="outline" disabled={authBusy} onClick={()=>void sendMagicLink()}>{authBusy?'جارٍ الإرسال...':'إرسال رابط الدخول بالبريد'}</button></div><small className="muted">قد يتطلب تسجيل Google تفعيل مزوّد Google في إعدادات Supabase أولًا.</small></>}</div><div className="panel settings-panel"><h3>إدارة البيانات المحلية</h3><p>المسودات والمنشورات المستوردة محفوظة في تخزين المتصفح على هذا الجهاز فقط.</p><div className="settings-actions"><button className="outline" onClick={downloadReport}><Download size={15}/> تصدير نسخة احتياطية</button><button className="outline" onClick={()=>document.getElementById('restore-backup-input')?.click()}><Upload size={15}/> استعادة نسخة</button><button className="outline" onClick={exportPostsCSV}><Download size={15}/> تصدير المنشورات CSV</button><input id="restore-backup-input" type="file" accept="application/json,.json" hidden onChange={e=>{void restoreBackup(e.target.files?.[0]);e.currentTarget.value='';}}/><button className="outline danger" onClick={()=>{if(confirm('هل تريد حذف جميع المنشورات المستوردة؟'))setPosts([]);}}><Trash2 size={15}/> حذف المنشورات المستوردة</button><button className="outline danger" onClick={()=>{if(confirm('هل تريد حذف جميع المسودات؟'))setDrafts([]);}}><Trash2 size={15}/> حذف المسودات</button></div></div><div className="panel settings-panel"><h3>حالة الربط</h3><p>المساعد المحلي يعمل دون مفتاح API أو رصيد، وتبقى معالجة النصوص على جهازك. تكامل Meta ينتظر إعداد تطبيق OAuth وموافقات الصلاحيات.</p><span className="status">وضع محلي تجريبي</span></div></>}
 <footer>© 2026 NASSER SOCIAL AI <span>مصمم لإدارة المحتوى بمسؤولية وخصوصية</span></footer></main><AssistantDock user={user}/></div>
}

type AssistantMessage = { role: 'assistant' | 'user'; content: string; createdAt?: string };
const assistantSuggestions = ['اقترح لي أفكار منشورات لهذا الأسبوع','اكتب لي منشورًا احترافيًا عن الذكاء الاصطناعي','راجع هذا النص وحسّن افتتاحيته'];
function AssistantDock({user}:{user:User|null}) {
 const activeOwner=user?.id??'anonymous';
 const [open,setOpen]=useState(false);
 const [input,setInput]=useState('');
 const [busy,setBusy]=useState(false);
 const [notice,setNotice]=useState('');
 const [messages,setMessages]=useState<AssistantMessage[]>(()=>readStored<AssistantMessage[]>('nsa_assistant_messages',[{role:'assistant',content:'مرحبًا! أنا مساعد Nasser الذكي. أساعدك في صناعة المحتوى عبر المساعد السحابي عند تسجيل الدخول، مع بديل محلي عند تعذر الاتصال.'}]));
 const [messagesOwner,setMessagesOwner]=useState('anonymous');
 const endRef=useRef<HTMLDivElement|null>(null);
 useEffect(()=>{if(messagesOwner!==activeOwner)return;try{localStorage.setItem(workspaceStorageKey('nsa_assistant_messages',activeOwner),JSON.stringify(messages.slice(-81)));}catch{}},[messages,messagesOwner,activeOwner]);
 useEffect(()=>{if(messagesOwner===activeOwner)return;setMessages(readStored<AssistantMessage[]>(workspaceStorageKey('nsa_assistant_messages',activeOwner),[{role:'assistant',content:'مرحبًا! أنا مساعد Nasser الذكي. أساعدك في صناعة المحتوى عبر المساعد السحابي عند تسجيل الدخول، مع بديل محلي عند تعذر الاتصال.'}]));setMessagesOwner(activeOwner);setNotice('تم فتح سجل المساعد الخاص بمساحة العمل الحالية.');},[activeOwner,messagesOwner]);
 useEffect(()=>{if(open)endRef.current?.scrollIntoView({behavior:'smooth',block:'end'});},[messages,busy,open]);
 async function sendMessage(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  const prompt=input.trim();
  if(!prompt||busy)return;
  setBusy(true);
  setInput('');
  setNotice('');
  const createdAt=new Date().toISOString();
  let reply=localChatReply(prompt);
  try {
   if(user){
    const {data:sessionData,error:sessionError}=await supabase.auth.getSession();
    const session=sessionData.session;
    if(!sessionError&&session?.user.id===user.id){
     const {data,error}=await supabase.functions.invoke('content-assistant',{
      body:{
       task:'chat',
       content:prompt,
       history:messages.slice(-8).map(item=>({role:item.role,content:item.content})),
      },
     });
     if(!error&&typeof data?.result==='string'&&data.result.trim()){
      reply=data.result.trim();
     }else{
      setNotice('تعذر تشغيل المساعد السحابي حاليًا؛ استخدمت المساعد المحلي. تحقق من إعداد OPENAI_API_KEY وصلاحية الجلسة.');
     }
    }else{
     setNotice('جلسة الدخول غير متاحة أو انتهت؛ استخدمت المساعد المحلي. سجّل الدخول مجددًا لتفعيل المساعد السحابي.');
    }
   }else{
    setNotice('أنت في الوضع المحلي. سجّل الدخول لتفعيل المساعد السحابي.');
   }
  }catch{
   setNotice('تعذر الاتصال بالمساعد السحابي؛ استخدمت المساعد المحلي دون تعطيل المحادثة.');
  }finally{
   setMessages(prev=>[...prev,{role:'user',content:prompt,createdAt},{role:'assistant',content:reply,createdAt}]);
   setBusy(false);
  }
 }
 return <div className="assistant-dock">
  {open&&<section className="assistant-window" role="dialog" aria-label="مساعد Nasser Social AI">
   <div className="assistant-head">
    <div className="assistant-identity"><span className="assistant-avatar"><Bot size={21}/></span><div><b>مساعد Nasser الذكي</b><small>{user?'مسجّل الدخول':'وضع محلي — دون تسجيل دخول'}</small></div></div>
    <div className="assistant-head-actions"><button className="assistant-close" type="button" aria-label="مسح سجل المحادثة" title="مسح سجل المحادثة" onClick={()=>{if(window.confirm('هل تريد مسح سجل المساعد المحفوظ على هذا الجهاز؟')){setMessages([{role:'assistant',content:'بدأنا محادثة جديدة. كيف أساعدك في إعداد المحتوى؟'}]);setNotice('تم مسح سجل المحادثة من هذا الجهاز.');}}}><Trash2 size={16}/></button><button className="assistant-close" type="button" aria-label="إغلاق المساعد" onClick={()=>setOpen(false)}><X size={18}/></button></div>
   </div>
   <div className="assistant-intro"><Sparkles size={15}/> يستخدم جلسة Supabase للمساعد السحابي عند تسجيل الدخول، ويعود للوضع المحلي عند الحاجة. لا ينشر ولا يغيّر إعدادات حساباتك.</div>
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
   <div className="assistant-footnote">مساعد هجين: معالجة سحابية بجلسة المستخدم عند توفرها، وبديل محلي عند تعذرها. لا يرسل رموز الجلسة ضمن بيانات الطلب ولا ينشر المحتوى.</div>
  </section>}
  <button className={`assistant-launch ${open?'is-open':''}`} type="button" onClick={()=>setOpen(value=>!value)} aria-expanded={open} aria-label={open?'إغلاق المساعد الذكي':'فتح المساعد الذكي'}>
   {open?<X size={20}/>:<Bot size={21}/>}<span>{open?'إغلاق':'المساعد الذكي'}</span>
  </button>
 </div>;
}

function PageTitle({title,desc,action}:{title:string;desc:string;action?:ReactNode}){return <section className="page-title"><div><div className="eyebrow"><Sparkles size={14}/> NASSER SOCIAL AI</div><h1>{title}</h1><p>{desc}</p></div>{action}</section>}
function Empty({title,text}:{title:string;text:string}){return <div className="empty-state"><div className="chart-icon"><FileText size={25}/></div><b>{title}</b><span>{text}</span></div>}
