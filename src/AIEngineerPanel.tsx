import { useState, type FormEvent } from 'react';
import { GitBranch, GitCommit, GitPullRequest, ExternalLink, RefreshCw, ShieldCheck, Search, AlertCircle, ScanSearch, FileCode2, Download } from 'lucide-react';

type RepoInfo = { full_name: string; html_url: string; description: string | null; default_branch: string; visibility?: string; private: boolean; stargazers_count: number; forks_count: number; open_issues_count: number; updated_at: string };
type BranchInfo = { name: string; protected: boolean };
type PullInfo = { number: number; title: string; html_url: string; draft: boolean; state: string };
type CommitInfo = { sha: string; html_url: string; commit: { message: string; author?: { date?: string } } };
import { analyzeSource, buildRecommendations, summarizeScan, buildScanRecord, compareScanRecords, buildEvidenceReport, buildFixPlans, buildFixReviewId, buildFixReviewSummary, buildSafeDiffProposal, validateSafeDiffProposal, validateSafeDiffSourceSnapshot, buildSafeDiffProvenanceManifest, validateSafeDiffProvenanceManifest, type Finding, type ScanRecord } from './lib/ai-engineer-analysis.js';
type TreeEntry = { path: string; type: string; size?: number };
type Architecture = { totalFiles: number; folders: string[]; extensions: { name: string; count: number }[]; keyFiles: string[]; truncated: boolean };
const API = 'https://api.github.com';
const SCAN_HISTORY_KEY = 'nasser-ai-engineer-scan-history:v1';
const FIX_REVIEW_KEY = 'nasser-ai-engineer-fix-review:v1';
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
export default function AIEngineerPanel() {
  const [repository, setRepository] = useState('nasar721/nasser-social-ai');
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [diffDownloadBusy, setDiffDownloadBusy] = useState(false);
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
  const [scanHistory, setScanHistory] = useState<ScanRecord[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(SCAN_HISTORY_KEY) || '[]');
      return Array.isArray(saved) ? saved.filter((item): item is ScanRecord =>
        item && typeof item.repository === 'string' && typeof item.branch === 'string' &&
        typeof item.scannedAt === 'string' && Array.isArray(item.findingKeys) &&
        typeof item.complete === 'boolean'
      ).slice(0, 10) : [];
    } catch { return []; }
  });
  const [scanComparison, setScanComparison] = useState<ReturnType<typeof compareScanRecords> | null>(null);
  const [historyNotice, setHistoryNotice] = useState('');
  const [reviewedFixPlanIds, setReviewedFixPlanIds] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(FIX_REVIEW_KEY) || '[]');
      return Array.isArray(saved) ? saved.filter((item): item is string => typeof item === 'string').slice(0, 500) : [];
    } catch { return []; }
  });
  function setFixPlanReviewed(id: string, reviewed: boolean) {
    setReviewedFixPlanIds(current => {
      const next = reviewed ? [...new Set([...current, id])].slice(-500) : current.filter(item => item !== id);
      try { localStorage.setItem(FIX_REVIEW_KEY, JSON.stringify(next)); }
      catch { setHistoryNotice('تعذر حفظ علامات المراجعة على هذا الجهاز.'); }
      return next;
    });
  }
  function clearFixPlanReviews() {
    setReviewedFixPlanIds([]);
    try { localStorage.removeItem(FIX_REVIEW_KEY); setHistoryNotice('مُسحت علامات المراجعة المحلية.'); }
    catch { setHistoryNotice('تعذر مسح علامات المراجعة المحلية.'); }
  }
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
    setScanning(true); setError(''); setFindings([]); setScanNote(''); setScanComparison(null); setHistoryNotice('');
    try {
      const scanRef = latest?.sha || repo.default_branch;
      const branch = encodeURIComponent(scanRef);
      const tree = await getJson<{ tree: TreeEntry[]; truncated?: boolean }>(`${API}/repos/${repo.full_name}/git/trees/${branch}?recursive=1`);
      const candidates = tree.tree.filter(item => item.type === 'blob' && item.path.startsWith('src/') && /\.(?:ts|tsx|js|jsx)$/.test(item.path) && !/\.(?:test|spec)\./.test(item.path) && (item.size ?? 0) <= 120000).slice(0, 25);
      const scanned: Finding[] = [];
      let completed = 0;
      let failed = 0;
      for (let offset = 0; offset < candidates.length; offset += 5) {
        const batch = candidates.slice(offset, offset + 5);
        const results = await Promise.all(batch.map(async file => {
          try {
            const url = `https://raw.githubusercontent.com/${repo.full_name}/${branch}/${file.path.split('/').map(encodeURIComponent).join('/')}`;
            const response = await fetch(url);
            if (!response.ok) return { findings: [] as Finding[], failed: true };
            const source = await response.text();
            if (source.length > 120000) return { findings: [] as Finding[], failed: true };
            completed += 1;
            return { findings: analyzeSource(file.path, source, scanRef), failed: false };
          } catch {
            return { findings: [] as Finding[], failed: true };
          }
        }));
        scanned.push(...results.flatMap(result => result.findings));
        failed += results.filter(result => result.failed).length;
      }
      setFindings(scanned);
      const omitted = Math.max(0, tree.tree.filter(item => item.type === 'blob' && item.path.startsWith('src/') && /\.(?:ts|tsx|js|jsx)$/.test(item.path)).length - candidates.length);
      setScanNote(summarizeScan({ completed, failed, omitted, truncated: Boolean(tree.truncated), findings: scanned.length }));
      const record = buildScanRecord({
        repository: repo.full_name,
        branch: repo.default_branch,
        scannedAt: new Date().toISOString(),
        completed, failed, omitted, truncated: Boolean(tree.truncated),
        findings: scanned.map(item => ({ path: item.path, rule: item.rule }))
      });
      const previous = scanHistory.find(item => item.repository === record.repository && item.branch === record.branch);
      setScanComparison(previous ? compareScanRecords(record, previous) : null);
      const nextHistory = [record, ...scanHistory].slice(0, 10);
      setScanHistory(nextHistory);
      try { localStorage.setItem(SCAN_HISTORY_KEY, JSON.stringify(nextHistory)); }
      catch { setHistoryNotice('تعذر حفظ السجل على هذا الجهاز؛ سيبقى ظاهرًا حتى إغلاق الجلسة.'); }
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'تعذر إكمال التحليل الساكن.'); }
    finally { setScanning(false); }
  }
  function clearScanHistory() {
    setScanHistory([]);
    setScanComparison(null);
    try { localStorage.removeItem(SCAN_HISTORY_KEY); setHistoryNotice('مُسح سجل الفحوصات المحفوظ على هذا الجهاز.'); }
    catch { setHistoryNotice('تعذر مسح السجل من مساحة التخزين المحلية.'); }
  }
  function exportEvidenceReport(format: 'json' | 'markdown') {
    const record = scanHistory.find(item => item.repository === repo?.full_name && item.branch === repo?.default_branch);
    if (!record || !repo) return;
    const report = buildEvidenceReport({
      record, findings, recommendations: buildRecommendations(findings),
      comparison: scanComparison, summary: scanNote
    });
    const content = format === 'json' ? report.json : report.markdown;
    const mime = format === 'json' ? 'application/json;charset=utf-8' : 'text/markdown;charset=utf-8';
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'nasser-ai-evidence-' + new Date(record.scannedAt).toISOString().slice(0,10) + '.' + (format === 'json' ? 'json' : 'md');
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function downloadSafeDiff(finding: Finding) {
    if (!repo || diffDownloadBusy) return;
    const proposal = buildSafeDiffProposal(finding);
    if (!proposal) return;
    const structural = validateSafeDiffProposal(finding, proposal);
    if (!structural.valid) { setHistoryNotice('تعذر تنزيل المقترح: ' + structural.reason); return; }
    setDiffDownloadBusy(true);
    setHistoryNotice('');
    try {
      const rawPath = proposal.path.split('/').map(encodeURIComponent).join('/');
      const sourceUrl = 'https://raw.githubusercontent.com/' + repo.full_name + '/' +
        encodeURIComponent(proposal.sourceSha) + '/' + rawPath;
      const response = await fetch(sourceUrl);
      if (!response.ok) throw new Error('تعذر استرجاع نسخة المصدر المحددة من GitHub (' + response.status + ').');
      const sourceText = await response.text();
      const snapshot = validateSafeDiffSourceSnapshot(finding, proposal, sourceText);
      if (!snapshot.valid) { setHistoryNotice('تعذر تنزيل المقترح: ' + snapshot.reason); return; }
      const manifest = buildSafeDiffProvenanceManifest({
        repository: repo.full_name, finding, proposal, generatedAt: new Date().toISOString()
      });
      const manifestValidation = validateSafeDiffProvenanceManifest(finding, proposal, manifest, repo.full_name);
      if (!manifest || !manifestValidation.valid) {
        setHistoryNotice('تعذر إنشاء حزمة الإثبات: ' + manifestValidation.reason);
        return;
      }
      const downloads = [
        { content: proposal.diff, type: 'text/x-diff;charset=utf-8', name: 'nasser-safe-review-' + proposal.path.split('/').pop() + '-' + proposal.line + '.diff' },
        { content: JSON.stringify(manifest, null, 2), type: 'application/json;charset=utf-8', name: 'nasser-safe-review-' + proposal.path.split('/').pop() + '-' + proposal.line + '.provenance.json' }
      ];
      for (const item of downloads) {
        const blob = new Blob([item.content], { type: item.type });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = item.name;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      setHistoryNotice('تم التحقق من نسخة المصدر وإعداد Diff وملف بيانات الإثبات المنفصل.');
    } catch (cause) {
      setHistoryNotice(cause instanceof Error ? cause.message : 'تعذر التحقق من نسخة المصدر قبل التنزيل.');
    } finally {
      setDiffDownloadBusy(false);
    }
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
  const fixPlans = buildFixPlans(findings);
  const fixPlanIds = fixPlans.map(plan => buildFixReviewId({ repository: repo?.full_name || '', branch: repo?.default_branch || '', commitSha: latest?.sha || '', plan }));
  const fixReviewSummary = buildFixReviewSummary(fixPlanIds, reviewedFixPlanIds);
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
        {scanNote && <div className="ai-engineer-report-export"><p className="ai-engineer-scan-note">{scanNote}</p><div><button type="button" className="outline" onClick={() => exportEvidenceReport('markdown')} disabled={!scanHistory.some(item => item.repository === repo.full_name && item.branch === repo.default_branch)}><Download size={15}/> تقرير Markdown</button><button type="button" className="outline" onClick={() => exportEvidenceReport('json')} disabled={!scanHistory.some(item => item.repository === repo.full_name && item.branch === repo.default_branch)}><Download size={15}/> تقرير JSON</button></div></div>}
        {findings.length > 0 ? <ul className="ai-engineer-findings">{findings.map((item, index) => <li key={item.path + item.line + item.rule + index}><div><a href={`https://github.com/${repo.full_name}/blob/${encodeURIComponent(repo.default_branch)}/${item.path}#L${item.line}`} target="_blank" rel="noreferrer"><code>{item.path}:{item.line}</code></a><span className={item.severity === 'مراجعة' ? 'status ai-engineer-review' : 'status'}>{item.severity}</span></div><strong>{item.rule}</strong><p>{item.explanation}</p><code className="ai-engineer-snippet">{item.snippet}</code></li>)}</ul> : scanNote ? <p className="muted">لم تُكتشف مؤشرات ضمن القواعد المحدودة. هذا لا يثبت خلو المشروع من المشكلات.</p> : null}
        {findings.length > 0 && <div className="ai-engineer-fix-plans">
          <div className="panel-head"><div><h4>مقترحات الإصلاح ومعاينة قبل/بعد</h4><p>خطط إرشادية مرتبطة بكل مؤشر؛ ليست تعديلات جاهزة للتطبيق.</p><p>مراجعة محلية: {fixReviewSummary.reviewed} من {fixReviewSummary.total} · متبقي {fixReviewSummary.pending}</p></div><button type="button" className="outline ai-engineer-clear-history" onClick={clearFixPlanReviews} disabled={reviewedFixPlanIds.length === 0}>مسح علامات المراجعة</button></div>
          {fixPlans.map((plan, planIndex) => { const reviewId = fixPlanIds[planIndex]; const reviewed = reviewedFixPlanIds.includes(reviewId); const diffProposal = buildSafeDiffProposal(findings[planIndex]); const diffValidation = validateSafeDiffProposal(findings[planIndex], diffProposal); return <article className="ai-engineer-fix-plan" key={plan.id}>
            <div className="ai-engineer-fix-plan-head"><strong>{plan.title}</strong><a href={`https://github.com/${repo.full_name}/blob/${encodeURIComponent(repo.default_branch)}/${plan.path}#L${plan.line}`} target="_blank" rel="noreferrer"><code>{plan.path}:{plan.line}</code></a></div>
            <p>{plan.rationale}</p>
            <div className="ai-engineer-before-after">
              <div><span>قبل — النمط المرصود</span><code>{plan.before}</code></div>
              <div><span>بعد — الاتجاه المقترح</span><code>{plan.after}</code></div>
            </div>
            <ol>{plan.steps.map((step,index)=><li key={index}>{step}</li>)}</ol>
            {diffProposal && diffValidation.valid && <div className="ai-engineer-diff-preview">
              <div className="ai-engineer-diff-head"><strong>Diff مقترح — حذف سطر سجل تصحيح مستقل</strong><button type="button" className="outline" onClick={() => downloadSafeDiff(findings[planIndex])} disabled={diffDownloadBusy}><Download size={14}/> {diffDownloadBusy ? 'جارٍ التحقق…' : 'تحقق ثم تنزيل Diff'}</button></div>
              <pre>{diffProposal.diff}</pre>
              <small className="muted">تُعاد قراءة الملف من commit المحدد والتحقق من تطابق السطر قبل كل تنزيل. لا يُحفظ نص المصدر ولا يُطبّق المقترح تلقائيًا.</small>
            </div>}
            {diffProposal && !diffValidation.valid && <small className="muted" role="status">تعذر إتاحة التنزيل: {diffValidation.reason}</small>}
            <label className="ai-engineer-review-mark"><input type="checkbox" checked={reviewed} onChange={event => setFixPlanReviewed(reviewId, event.target.checked)}/> راجعت هذا المقترح في سياق الملف</label>
            <small className="muted">علامة مراجعة محلية فقط؛ لا تعني الموافقة على التغيير أو تطبيقه أو تأكيد الإصلاح.</small>
          </article>; })}
        </div>}
        <div className="ai-engineer-history">
          <div className="panel-head"><div><h4>سجل الفحوصات والمقارنة</h4><p>آخر 10 فحوصات محفوظة على هذا الجهاز، دون مقتطفات شيفرة أو رموز وصول.</p></div><button type="button" className="outline ai-engineer-clear-history" onClick={clearScanHistory} disabled={scanHistory.length === 0}>مسح السجل</button></div>
          {scanComparison && <div className="ai-engineer-history-comparison">
            {scanComparison.comparable ? <>
              <strong>مقارنة الفحص الحالي بالسابق</strong>
              <div className="stats">
                <article className="stat"><div className="stat-top">مؤشرات جديدة</div><strong>{scanComparison.added}</strong></article>
                <article className="stat"><div className="stat-top">مستمرة</div><strong>{scanComparison.persistent}</strong></article>
                <article className="stat"><div className="stat-top">لم تعد مرصودة</div><strong>{scanComparison.removed}</strong></article>
              </div>
              <small className="muted">«لم تعد مرصودة» لا تعني إصلاحًا مؤكدًا؛ يلزم التحقق من التغيير ومراجعته.</small>
            </> : <p className="ai-engineer-scan-note">{scanComparison.reason}</p>}
          </div>}
          {historyNotice && <p className="ai-engineer-scan-note" role="status">{historyNotice}</p>}
          {scanHistory.filter(item => item.repository === repo.full_name && item.branch === repo.default_branch).length > 0
            ? <ul className="ai-engineer-history-list">{scanHistory.filter(item => item.repository === repo.full_name && item.branch === repo.default_branch).map((item,index)=><li key={item.scannedAt + index}>
              <div><strong>{new Date(item.scannedAt).toLocaleString('ar')}</strong><span className={item.complete ? 'status' : 'status ai-engineer-review'}>{item.complete ? 'مكتمل' : 'جزئي'}</span></div>
              <small>{item.completed} ملف مقروء · {item.findings} مؤشر · {item.failed} فشل · {item.omitted} متروك</small>
            </li>)}</ul>
            : <p className="muted">لا يوجد سجل لهذا المستودع والفرع بعد. شغّل التحليل لإضافة أول نتيجة.</p>}
        </div>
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
      .ai-engineer-scan-note{margin:0;font-size:13px;color:var(--muted,#777)}.ai-engineer-report-export{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}.ai-engineer-report-export>div{display:flex;gap:8px;flex-wrap:wrap}.ai-engineer-report-export button{display:inline-flex;align-items:center;gap:6px}.ai-engineer-findings{list-style:none;padding:0;margin:0;display:grid;gap:12px}\n      .ai-engineer-history{display:grid;gap:10px;padding-top:12px;border-top:1px solid var(--border,#ddd)}.ai-engineer-history .panel-head{align-items:center}.ai-engineer-history .panel-head h4{margin:0}.ai-engineer-history .panel-head p{margin:4px 0 0;color:var(--muted,#777);font-size:12px}.ai-engineer-history-list{list-style:none;padding:0;margin:0;display:grid;gap:8px}.ai-engineer-history-list li{display:grid;gap:4px;padding:9px 0;border-bottom:1px solid var(--border,#ddd)}.ai-engineer-history-list li>div{display:flex;justify-content:space-between;align-items:center;gap:8px}.ai-engineer-history-list small{color:var(--muted,#777)}.ai-engineer-history-comparison{display:grid;gap:8px;padding:10px;border-radius:9px;background:rgba(80,110,160,.07)}.ai-engineer-history-comparison .stats{grid-template-columns:repeat(3,minmax(0,1fr))}.ai-engineer-clear-history{white-space:nowrap}
      .ai-engineer-diff-preview{display:grid;gap:8px;padding:10px;border:1px dashed var(--border,#aaa);border-radius:8px;min-width:0}.ai-engineer-diff-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}.ai-engineer-diff-preview pre{margin:0;padding:10px;border-radius:6px;background:var(--surface-secondary,rgba(120,120,120,.08));font-size:11px;white-space:pre-wrap;overflow-wrap:anywhere;direction:ltr;text-align:left;max-width:100%;overflow:auto}.ai-engineer-review-mark{display:flex;align-items:center;gap:8px;font-size:13px;font-weight:600}.ai-engineer-review-mark input{width:17px;height:17px;accent-color:var(--primary,#555)}.ai-engineer-fix-plans{display:grid;gap:12px;padding-top:12px;border-top:1px solid var(--border,#ddd)}.ai-engineer-fix-plans .panel-head{align-items:flex-start}.ai-engineer-fix-plans .panel-head h4{margin:0}.ai-engineer-fix-plans .panel-head p{margin:4px 0 0;color:var(--muted,#777);font-size:12px}.ai-engineer-fix-plan{display:grid;gap:9px;padding:12px;border:1px solid var(--border,#ddd);border-radius:10px;min-width:0}.ai-engineer-fix-plan-head{display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap}.ai-engineer-fix-plan>p{margin:0;color:var(--muted,#777);font-size:13px}.ai-engineer-before-after{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.ai-engineer-before-after>div{display:grid;gap:6px;padding:9px;border-radius:8px;background:var(--surface-secondary,rgba(120,120,120,.08));min-width:0}.ai-engineer-before-after span{font-size:11px;color:var(--muted,#777);font-weight:650}.ai-engineer-before-after code{white-space:normal;overflow-wrap:anywhere;font-size:12px}.ai-engineer-fix-plan ol{margin:0;padding-inline-start:20px;display:grid;gap:5px;font-size:13px}@media(max-width:600px){.ai-engineer-before-after{grid-template-columns:1fr}}.ai-engineer-findings li{padding:12px;border:1px solid var(--border,#ddd);border-radius:10px;display:grid;gap:7px;min-width:0}
      .ai-engineer-findings li>div{display:flex;justify-content:space-between;align-items:center;gap:8px}.ai-engineer-findings p{margin:0;font-size:13px;color:var(--muted,#777)}
      .ai-engineer-snippet{white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px;color:var(--text,#333)}.ai-engineer-review{background:rgba(190,35,48,.12);color:#a52a2a}
      @media(max-width:700px){.ai-engineer-columns{grid-template-columns:1fr}.ai-engineer-form>div{flex-direction:column}.ai-engineer-form button{width:100%}.ai-engineer-source-review .panel-head,.ai-engineer-architecture .panel-head{flex-direction:column}.ai-engineer-source-review .panel-head button,.ai-engineer-architecture .panel-head button{width:100%}.ai-engineer-history .panel-head{flex-direction:row}.ai-engineer-history-comparison .stats{grid-template-columns:1fr}}
    `}</style>
  </section>;
}
