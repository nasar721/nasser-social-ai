import { useState, type FormEvent } from 'react';
import { GitBranch, GitCommit, GitPullRequest, ExternalLink, RefreshCw, ShieldCheck, Search, AlertCircle } from 'lucide-react';

type RepoInfo = {
  full_name: string;
  html_url: string;
  description: string | null;
  default_branch: string;
  visibility?: string;
  private: boolean;
  stargazers_count: number;
  forks_count: number;
  open_issues_count: number;
  updated_at: string;
};
type BranchInfo = { name: string; protected: boolean };
type PullInfo = { number: number; title: string; html_url: string; draft: boolean; state: string };
type CommitInfo = { sha: string; html_url: string; commit: { message: string; author?: { date?: string } } };

const API = 'https://api.github.com';
const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { headers });
  if (!response.ok) {
    if (response.status === 404) throw new Error('المستودع غير موجود أو غير عام.');
    if (response.status === 403 || response.status === 429) throw new Error('بلغت واجهة GitHub حد الطلبات المسموح مؤقتًا. حاول لاحقًا.');
    throw new Error('تعذر جلب بيانات GitHub (' + response.status + ').');
  }
  return response.json() as Promise<T>;
}

export default function AIEngineerPanel() {
  const [repository, setRepository] = useState('nasar721/nasser-social-ai');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [repo, setRepo] = useState<RepoInfo | null>(null);
  const [branches, setBranches] = useState<BranchInfo[]>([]);
  const [pulls, setPulls] = useState<PullInfo[]>([]);
  const [latest, setLatest] = useState<CommitInfo | null>(null);
  const [checkedAt, setCheckedAt] = useState('');

  async function inspect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = repository.trim().replace(/^https?:\/\/(www\.)?github\.com\//i, '').replace(/\.git$/i, '').replace(/\/$/, '');
    const parts = value.split('/');
    if (parts.length !== 2 || !parts.every(part => /^[A-Za-z0-9_.-]{1,100}$/.test(part))) {
      setError('أدخل اسم المستودع بصيغة owner/repository أو رابط GitHub عام.');
      return;
    }
    const path = parts.map(encodeURIComponent).join('/');
    setBusy(true);
    setError('');
    try {
      const [repoData, branchData, pullData, commitData] = await Promise.all([
        getJson<RepoInfo>(`${API}/repos/${path}`),
        getJson<BranchInfo[]>(`${API}/repos/${path}/branches?per_page=100`),
        getJson<PullInfo[]>(`${API}/repos/${path}/pulls?state=open&per_page=100`),
        getJson<CommitInfo[]>(`${API}/repos/${path}/commits?per_page=1`)
      ]);
      setRepo(repoData);
      setBranches(branchData);
      setPulls(pullData);
      setLatest(commitData[0] ?? null);
      setCheckedAt(new Date().toLocaleString('ar'));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'حدث خطأ غير متوقع أثناء الفحص.');
    } finally {
      setBusy(false);
    }
  }

  return <section className="ai-engineer-panel">
    <div className="panel ai-engineer-hero">
      <div className="ai-engineer-heading"><span className="ai-engineer-icon"><GitBranch size={24}/></span><div><h2>مهندس NASSER AI للبرمجيات</h2><p>فحص أولي للمستودعات العامة وقراءة حالتها من GitHub دون إجراء أي تعديل.</p></div></div>
      <div className="ai-engineer-safety"><ShieldCheck size={17}/><span>وضع قراءة فقط: لا يكتب إلى GitHub، ولا ينشئ فروعًا أو طلبات دمج، ولا يشغّل كودًا.</span></div>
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
      @media(max-width:700px){.ai-engineer-columns{grid-template-columns:1fr}.ai-engineer-form>div{flex-direction:column}.ai-engineer-form button{width:100%}}
    `}</style>
  </section>;
}
