import { useState, type FormEvent } from 'react';
import { GitBranch, GitCommit, GitPullRequest, ExternalLink, RefreshCw, ShieldCheck, Search, AlertCircle, ScanSearch, FileCode2 } from 'lucide-react';

type RepoInfo = { full_name: string; html_url: string; description: string | null; default_branch: string; visibility?: string; private: boolean; stargazers_count: number; forks_count: number; open_issues_count: number; updated_at: string };
type BranchInfo = { name: string; protected: boolean };
type PullInfo = { number: number; title: string; html_url: string; draft: boolean; state: string };
type CommitInfo = { sha: string; html_url: string; commit: { message: string; author?: { date?: string } } };
type Finding = { path: string; line: number; rule: string; severity: 'مراجعة' | 'معلومة'; snippet: string; explanation: string };
type TreeEntry = { path: string; type: string; size?: number };
type Architecture = { totalFiles: number; folders: string[]; extensions: { name: string; count: number }[]; keyFiles: string[]; truncated: boolean };
const API = 'https://api.github.com';
const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { headers });
  if (!response.ok) {
    if (response.status === 404) throw new Error('المستودع أو الملف غير موجود أو غير عام.');
    if (response.status === 403 || response.status === 429) throw new Error('بلغت واجهة GitHub حد الطلبات المسموح مؤقتًا. حاول لاحقًا.');
    throw new Error('تعذر جلب بيانات GitHub (' + response.status + ').');
  }
  return response.json() as Promise<T>;
}
const rules = [
  { rule: 'dynamic-code', pattern: /\beval\s*\(/, severity: 'مراجعة' as const, explanation: 'استخدام eval قد ينفذ نصًا كشيفرة؛ تحقق من مصدر المدخلات وضرورة الاستخدام.' },
  { rule: 'html-injection', pattern: /dangerouslySetInnerHTML|\.innerHTML\s*=/, severity: 'مراجعة' as const, explanation: 'تعامل مباشر مع HTML قد يسبب XSS إذا لم يكن المحتوى موثوقًا أو معقمًا.' },
  { rule: 'debug-log', pattern: /\bconsole\.(?:log|debug)\s*\(/, severity: 'معلومة' as const, explanation: 'راجع سجل التصحيح قبل الإصدار، وتأكد من عدم طباعة بيانات خاصة.' },
  { rule: 'todo-marker', pattern: /\bTODO\b|\bFIXME\b/, severity: 'معلومة' as const, explanation: 'يوجد عنصر عمل مؤجل يحتاج إلى مراجعة بشرية.' }
];
type Recommendation = { id: string; priority: 'عالية' | 'متوسطة' | 'منخفضة'; title: string; reason: string; action: string; count: number };
function buildRecommendations(findings: Finding[]): Recommendation[] {
  const definitions: Omit<Recommendation, 'count'>[] = [
    { id: 'dynamic-code', priority: 'عالية', title: 'مراجعة تنفيذ النصوص الديناميكية', reason: 'رُصد استخدام eval؛ قد يؤدي إلى تنفيذ نص غير موثوق إذا وصل إليه مدخل خارجي.', action: 'تتبّع مصدر النص، وأزل eval إن لم تكن هناك ضرورة موثقة، واستخدم تحليلًا أو تحويلًا آمنًا للبيانات.' },
    { id: 'html-injection', priority: 'عالية', title: 'مراجعة نقاط إدخال HTML', reason: 'رُصد تعامل مباشر مع HTML؛ مستوى الخطر يعتمد على مصدر المحتوى وآلية تنقيته.', action: 'فضّل عرض النص كنص عادي، أو استخدم مكتبة تنقية موثوقة مع سياسة سماح محددة واختبارات.' },
    { id: 'debug-log', priority: 'متوسطة', title: 'مراجعة سجلات التصحيح', reason: 'رُصدت استدعاءات console.log أو console.debug.', action: 'تأكد من عدم طباعة رموز أو بيانات مستخدمين، واستخدم نظام logging مضبوطًا لبيئة الإنتاج.' },
    { id: 'todo-marker', priority: 'منخفضة', title: 'فرز عناصر العمل المؤجلة', reason: 'رُصدت علامات TODO أو FIXME في الشيفرة.', action: 'حوّل العناصر المهمة إلى مهام واضحة بمالك وأولوية ومعيار إغلاق.' }
  ];
  return definitions.map(item => ({ ...item, count: findings.filter(finding => finding.rule === item.id).length })).filter(item => item.count > 0).sort((a,b) => ({'عالية':0,'متوسطة':1,'منخفضة':2}[a.priority] - {'عالية':0,'متوسطة':1,'منخفضة':2}[b.priority]));
}
function redactSnippet(line: string): string {
  return line
    .replace(/((?:api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|password|authorization)\\s*[:=]\\s*)(['"])[^'"]{4,}\\2/gi, '$1$2[مخفي]$2')
    .replace(/\\b(?:sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]{12,})\\b/g, '[محتوى حساس مخفي]')
    .slice(0, 180);
}
function analyzeSource(path: string, source: string): Finding[] {
  const findings: Finding[] = [];
  source.split(/\r?\n/).forEach((line, index) => {
    for (const rule of rules) {
      if (rule.pattern.test(line)) findings.push({ path, line: index + 1, rule: rule.rule, severity: rule.severity, snippet: redactSnippet(line.trim()), explanation: rule.explanation });
    }
  });
  return findings;
}
export default function AIEngineerPanel() {
  const [repository, setRepository] = useState('nasar721/nasser-social-ai');
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState('');
  const [scanNote, setScanNote] = useState('');
  const [repo, setRepo] = useState<RepoInfo | null>(null);
  const [branches, setBranches] = useState<BranchInfo[]>([]);
  const [pulls, setPulls] = useState<PullInfo[]>([]);
  const [latest, setLatest] = useState<CommitInfo | null>(null);
  const [checkedAt, setCheckedAt] = useState('');
  const [findings, setFindings] = useState<Finding[]>([]);
  const [architecture, setArchitecture] = useState<Architecture | null>(null);
  const [architectureBusy, setArchitectureBusy] = useState(false);
  async function inspect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = repository.trim().replace(/^https?:\/\/(www\.)?github\.com\//i, '').replace(/\.git$/i, '').replace(/\/$/, '');
    const parts = value.split('/');
    if (parts.length !== 2 || !parts.every(part => /^[A-Za-z0-9_.-]{1,100}$/.test(part))) { setError('أدخل اسم المستودع بصيغة owner/repository أو رابط GitHub عام.'); return; }
    const path = parts.map(encodeURIComponent).join('/');
    setBusy(true); setError(''); setScanNote(''); setFindings([]);
    try {
      const [repoData, branchData, pullData, commitData] = await Promise.all([
        getJson<RepoInfo>(`${API}/repos/${path}`),
        getJson<BranchInfo[]>(`${API}/repos/${path}/branches?per_page=100`),
        getJson<PullInfo[]>(`${API}/repos/${path}/pulls?state=open&per_page=100`),
        getJson<CommitInfo[]>(`${API}/repos/${path}/commits?per_page=1`)
      ]);
      setRepo(repoData); setBranches(branchData); setPulls(pullData); setLatest(commitData[0] ?? null); setCheckedAt(new Date().toLocaleString('ar'));
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'حدث خطأ غير متوقع أثناء الفحص.'); }
    finally { setBusy(false); }
  }
  async function scanSource() {
    if (!repo) return;
    setScanning(true); setError(''); setFindings([]); setScanNote('');
    try {
      const branch = encodeURIComponent(repo.default_branch);
      const tree = await getJson<{ tree: TreeEntry[]; truncated?: boolean }>(`${API}/repos/${repo.full_name}/git/trees/${branch}?recursive=1`);
      const candidates = tree.tree.filter(item => item.type === 'blob' && item.path.startsWith('src/') && /\.(?:ts|tsx|js|jsx)$/.test(item.path) && !/\.(?:test|spec)\./.test(item.path) && (item.size ?? 0) <= 120000).slice(0, 25);
      const scanned: Finding[] = [];
      let completed = 0;
      for (let offset = 0; offset < candidates.length; offset += 5) {
        const batch = candidates.slice(offset, offset + 5);
        const results = await Promise.all(batch.map(async file => {
          const url = `https://raw.githubusercontent.com/${repo.full_name}/${branch}/${file.path.split('/').map(encodeURIComponent).join('/')}`;
          const response = await fetch(url);
          if (!response.ok) return [];
          const source = await response.text();
          if (source.length > 120000) return [];
          completed += 1;
          return analyzeSource(file.path, source);
        }));
        scanned.push(...results.flat());
      }
      setFindings(scanned);
      const omitted = Math.max(0, tree.tree.filter(item => item.type === 'blob' && item.path.startsWith('src/') && /\.(?:ts|tsx|js|jsx)$/.test(item.path)).length - candidates.length);
      setScanNote(`فُحص ${completed} ملفًا من مجلد src/؛ ${scanned.length} مؤشرًا للمراجعة.${omitted ? ` لم يُفحص ${omitted} ملفًا بسبب حدود الحجم أو العدد.` : ''}${tree.truncated ? ' أعادت GitHub شجرة ملفات مقتطعة؛ النتائج جزئية.' : ''}`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'تعذر إكمال التحليل الساكن.'); }
    finally { setScanning(false); }
  }
  async function mapArchitecture() {
    if (!repo) return;
    setArchitectureBusy(true); setError(''); setArchitecture(null);
    try {
      const branch = encodeURIComponent(repo.default_branch);
      const tree = await getJson<{ tree: TreeEntry[]; truncated?: boolean }>(`${API}/repos/${repo.full_name}/git/trees/${branch}?recursive=1`);
      const files = tree.tree.filter(item => item.type === 'blob');
      const extCounts = new Map<string, number>();
      const folderCounts = new Map<string, number>();
      for (const file of files) {
        const name = file.path.split('/').pop() || file.path;
        const ext = name.includes('.') ? name.slice(name.lastIndexOf('.')).toLowerCase() : '(بدون امتداد)';
        extCounts.set(ext, (extCounts.get(ext) || 0) + 1);
        const folder = file.path.includes('/') ? file.path.split('/')[0] : '(الجذر)';
        folderCounts.set(folder, (folderCounts.get(folder) || 0) + 1);
      }
      const expected = ['README.md','package.json','package-lock.json','pnpm-lock.yaml','yarn.lock','tsconfig.json','vite.config.ts','next.config.js','next.config.ts','Dockerfile','.github/workflows','supabase/config.toml'];
      const paths = new Set(files.map(file => file.path));
      const keyFiles = expected.filter(path => paths.has(path) || (path.endsWith('/') && files.some(file => file.path.startsWith(path))));
      setArchitecture({
        totalFiles: files.length,
        folders: [...folderCounts.entries()].sort((a,b)=>b[1]-a[1]).slice(0,12).map(([name,count])=>`${name} · ${count}`),
        extensions: [...extCounts.entries()].sort((a,b)=>b[1]-a[1]).slice(0,10).map(([name,count])=>({name,count})),
        keyFiles,
        truncated: Boolean(tree.truncated)
      });
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'تعذر إنشاء خريطة بنية المستودع.'); }
    finally { setArchitectureBusy(false); }
  }
  return <section className="ai-engineer-panel">
    <div className="panel ai-engineer-hero">
      <div className="ai-engineer-heading"><span className="ai-engineer-icon"><GitBranch size={24}/></span><div><h2>مهندس NASSER AI للبرمجيات</h2><p>فحص المستودعات العامة وتحليل ساكن محدود لملفات المصدر.</p></div></div>
      <div className="ai-engineer-safety"><ShieldCheck size={17}/><span>قراءة فقط: لا يعدّل الملفات أو ينشئ فروعًا أو يدمج أو ينشر أو يشغّل الشيفرة. لا يقرأ الأسرار أو ملفات الإعداد خارج src/.</span></div>
      <form className="ai-engineer-form" onSubmit={inspect}>
        <label htmlFor="ai-engineer-repository">مستودع GitHub</label>
        <div><input id="ai-engineer-repository" value={repository} onChange={event => setRepository(event.target.value)} placeholder="owner/repository" autoComplete="off" spellCheck={false}/><button className="primary" type="submit" disabled={busy}>{busy ? <RefreshCw size={16} className="spin"/> : <Search size={16}/>} {busy ? 'جارٍ الفحص...' : 'افحص المستودع'}</button></div>
      </form>
      <small className="muted">يدعم المستودعات العامة فقط عبر واجهة GitHub العامة، دون رمز وصول. المستودعات الخاصة تحتاج تكامل خادم آمنًا وصلاحية منفصلة.</small>
      {error && <div className="notice ai-engineer-error" role="alert"><AlertCircle size={18}/><span>{error}</span></div>}
    </div>
    {repo && <div className="ai-engineer-results">
      <div className="panel">
        <div className="panel-head"><div><h3>{repo.full_name}</h3><p>{repo.description || 'لا يوجد وصف للمستودع.'}</p></div><a className="outline ai-engineer-link" href={repo.html_url} target="_blank" rel="noreferrer">فتح GitHub <ExternalLink size={14}/></a></div>
        <div className="stats">
          <article className="stat"><div className="stat-top">الفرع الافتراضي</div><strong className="ai-engineer-value">{repo.default_branch}</strong></article>
          <article className="stat"><div className="stat-top">الفروع المقروءة</div><strong>{branches.length}</strong></article>
          <article className="stat"><div className="stat-top">طلبات السحب المفتوحة</div><strong>{pulls.length}</strong></article>
          <article className="stat"><div className="stat-top">النجوم</div><strong>{repo.stargazers_count}</strong></article>
        </div>
        <small className="muted">آخر تحديث للمستودع: {new Date(repo.updated_at).toLocaleString('ar')} · وقت الفحص: {checkedAt}</small>
      </div>
      <div className="ai-engineer-columns">
        <div className="panel"><div className="panel-head"><h3><GitBranch size={17}/> الفروع</h3></div>{branches.length ? <ul className="ai-engineer-list">{branches.map(branch => <li key={branch.name}><code>{branch.name}</code>{branch.protected && <span className="status">محمي</span>}</li>)}</ul> : <p className="muted">لم تُرجع GitHub فروعًا.</p>}</div>
        <div className="panel"><div className="panel-head"><h3><GitPullRequest size={17}/> طلبات السحب المفتوحة</h3></div>{pulls.length ? <ul className="ai-engineer-list">{pulls.map(pull => <li key={pull.number}><a href={pull.html_url} target="_blank" rel="noreferrer">#{pull.number} · {pull.title}</a>{pull.draft && <span className="status">مسودة</span>}</li>)}</ul> : <p className="muted">لا توجد طلبات سحب مفتوحة.</p>}</div>
      </div>
      <div className="panel"><div className="panel-head"><h3><GitCommit size={17}/> آخر commit</h3></div>{latest ? <><a href={latest.html_url} target="_blank" rel="noreferrer"><code>{latest.sha.slice(0, 7)}</code></a><p>{latest.commit.message.split('\n')[0]}</p></> : <p className="muted">لا توجد commits متاحة.</p>}</div>
      <div className="panel ai-engineer-architecture">
        <div className="panel-head"><div><h3><GitBranch size={18}/> خريطة بنية المستودع</h3><p>ملخص شجرة الملفات والامتدادات ومؤشرات ملفات الإعداد المعروفة.</p></div><button className="primary" type="button" onClick={mapArchitecture} disabled={architectureBusy}>{architectureBusy ? <RefreshCw size={16} className="spin"/> : <ScanSearch size={16}/>} {architectureBusy ? 'جارٍ تحليل البنية...' : 'حلّل بنية المستودع'}</button></div>
        {architecture && <>
          <div className="stats"><article className="stat"><div className="stat-top">إجمالي الملفات</div><strong>{architecture.totalFiles}</strong></article><article className="stat"><div className="stat-top">المجلدات العليا</div><strong>{architecture.folders.length}</strong></article><article className="stat"><div className="stat-top">أنواع الملفات</div><strong>{architecture.extensions.length}</strong></article></div>
          <div className="ai-engineer-columns"><div><strong>أكثر المجلدات احتواءً على الملفات</strong><ul className="ai-engineer-list">{architecture.folders.map(item=><li key={item}><code>{item}</code></li>)}</ul></div><div><strong>امتدادات الملفات الأكثر شيوعًا</strong><ul className="ai-engineer-list">{architecture.extensions.map(item=><li key={item.name}><code>{item.name}</code><span>{item.count}</span></li>)}</ul></div></div>
          <div><strong>ملفات وبنى معروفة تم العثور عليها</strong><p className="ai-engineer-scan-note">{architecture.keyFiles.length ? architecture.keyFiles.join(' · ') : 'لم تُعثر على العناصر المعروفة ضمن القائمة المحدودة.'}</p></div>
          {architecture.truncated && <p className="ai-engineer-scan-note">شجرة GitHub مقتطعة؛ هذا الملخص جزئي.</p>}
        </>}
      </div>
      {findings.length > 0 && <div className="panel ai-engineer-recommendations">
        <div className="panel-head"><div><h3><ShieldCheck size={18}/> خطة المراجعة المقترحة</h3><p>توصيات مرتبة حسب الأولوية بناءً على المؤشرات التي رصدها الفحص الحالي.</p></div><span className="status">{buildRecommendations(findings).length} فئات</span></div>
        <div className="ai-engineer-recommendation-summary"><strong>{findings.filter(item=>item.severity==='مراجعة').length} مؤشرًا يحتاج مراجعة</strong><span> · </span><span>{findings.filter(item=>item.severity==='معلومة').length} مؤشرًا معلوماتيًا</span></div>
        <ol className="ai-engineer-recommendation-list">{buildRecommendations(findings).map((item,index)=><li key={item.id}>
          <div className="ai-engineer-recommendation-title"><span className="ai-engineer-step">{index+1}</span><strong>{item.title}</strong><span className={item.priority==='عالية'?'status ai-engineer-priority-high':item.priority==='متوسطة'?'status ai-engineer-priority-medium':'status'}>{item.priority} · {item.count}</span></div>
          <p>{item.reason}</p><div><strong>الخطوة المقترحة:</strong> {item.action}</div>
        </li>)}</ol>
        <small className="muted">هذه خطة فرز ومراجعة وليست إصلاحًا تلقائيًا. لا تُغيّر التوصيات أي ملف ولا تنشئ طلب سحب أو تنفّذ أوامر.</small>
      </div>}
      <div className="panel ai-engineer-source-review">
        <div className="panel-head"><div><h3><ScanSearch size={18}/> التحليل الساكن لملفات المصدر</h3><p>مؤشرات أولية فقط وليست تدقيقًا أمنيًا أو حكمًا بوجود ثغرة.</p></div><button className="primary" type="button" onClick={scanSource} disabled={scanning}>{scanning ? <RefreshCw size={16} className="spin"/> : <FileCode2 size={16}/>} {scanning ? 'جارٍ تحليل الملفات...' : 'حلّل ملفات src/'}</button></div>
        <small className="muted">حدود الفحص: أول 25 ملفًا من TypeScript/JavaScript داخل src/، بحد أقصى 120 كيلوبايت للملف. القواعد تبحث عن eval وحقن HTML وسجلات التصحيح وعلامات TODO/FIXME. قد تظهر نتائج إيجابية كاذبة.</small>
        {scanNote && <p className="ai-engineer-scan-note">{scanNote}</p>}
        {findings.length > 0 ? <ul className="ai-engineer-findings">{findings.map((item, index) => <li key={item.path + item.line + item.rule + index}><div><a href={`https://github.com/${repo.full_name}/blob/${encodeURIComponent(repo.default_branch)}/${item.path}#L${item.line}`} target="_blank" rel="noreferrer"><code>{item.path}:{item.line}</code></a><span className={item.severity === 'مراجعة' ? 'status ai-engineer-review' : 'status'}>{item.severity}</span></div><strong>{item.rule}</strong><p>{item.explanation}</p><code className="ai-engineer-snippet">{item.snippet}</code></li>)}</ul> : scanNote ? <p className="muted">لم تُكتشف مؤشرات ضمن القواعد المحدودة. هذا لا يثبت خلو المشروع من المشكلات.</p> : null}
      </div>
    </div>}
    <style>{`
      .ai-engineer-panel{display:grid;gap:16px}.ai-engineer-hero{display:grid;gap:15px}
      .ai-engineer-heading{display:flex;align-items:center;gap:13px}.ai-engineer-heading h2{margin:0 0 5px;font-size:21px}.ai-engineer-heading p{margin:0;color:var(--muted,#777)}
      .ai-engineer-icon{width:48px;height:48px;display:grid;place-items:center;border-radius:14px;background:rgba(190,35,48,.12);color:var(--accent,#c42b3b)}
      .ai-engineer-safety{display:flex;align-items:flex-start;gap:9px;padding:12px;border-radius:10px;background:rgba(35,145,95,.08);color:var(--text,#333);font-size:13px}
      .ai-engineer-form label{display:block;margin-bottom:7px;font-weight:650}.ai-engineer-form>div{display:flex;gap:9px}.ai-engineer-form input{flex:1;min-width:0}
      .ai-engineer-form button,.ai-engineer-link{display:inline-flex;align-items:center;justify-content:center;gap:7px}
      .ai-engineer-error{margin:0;color:#a52a2a}.ai-engineer-results{display:grid;gap:14px}
      .ai-engineer-columns{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
      .ai-engineer-list{list-style:none;padding:0;margin:0;display:grid;gap:10px}.ai-engineer-list li{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--border,#ddd);overflow-wrap:anywhere}
      .ai-engineer-list a{color:inherit;text-decoration:none}.ai-engineer-list a:hover{text-decoration:underline}.ai-engineer-value{font-size:18px!important}
      .ai-engineer-panel .panel-head h3{display:flex;align-items:center;gap:7px}
      .ai-engineer-panel .spin{animation:ai-engineer-spin 1s linear infinite}@keyframes ai-engineer-spin{to{transform:rotate(360deg)}}
      .ai-engineer-architecture{display:grid;gap:12px}.ai-engineer-architecture .panel-head{align-items:flex-start;gap:12px}.ai-engineer-architecture .panel-head p{margin:5px 0 0;color:var(--muted,#777);font-size:13px}.ai-engineer-source-review{display:grid;gap:12px}.ai-engineer-source-review .panel-head{align-items:flex-start;gap:12px}.ai-engineer-source-review .panel-head p{margin:5px 0 0;color:var(--muted,#777);font-size:13px}
      .ai-engineer-scan-note{margin:0;font-size:13px;color:var(--muted,#777)}.ai-engineer-findings{list-style:none;padding:0;margin:0;display:grid;gap:12px}
      .ai-engineer-findings li{padding:12px;border:1px solid var(--border,#ddd);border-radius:10px;display:grid;gap:7px;min-width:0}
      .ai-engineer-findings li>div{display:flex;justify-content:space-between;align-items:center;gap:8px}.ai-engineer-findings p{margin:0;font-size:13px;color:var(--muted,#777)}
      .ai-engineer-snippet{white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px;color:var(--text,#333)}.ai-engineer-review{background:rgba(190,35,48,.12);color:#a52a2a}
      @media(max-width:700px){.ai-engineer-columns{grid-template-columns:1fr}.ai-engineer-form>div{flex-direction:column}.ai-engineer-form button{width:100%}.ai-engineer-source-review .panel-head,.ai-engineer-architecture .panel-head{flex-direction:column}.ai-engineer-source-review .panel-head button,.ai-engineer-architecture .panel-head button{width:100%}}
    `}</style>
  </section>;
}
