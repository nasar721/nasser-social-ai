import { useCallback, useEffect, useMemo, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { Activity, CalendarDays, Download, RefreshCw, ShieldCheck, TrendingUp, Users } from "lucide-react";
import { supabase } from "./supabase";

type ImportedPost = { id: string; body: string; published_at?: string; permalink?: string; metrics?: Record<string, number>; source?: string };
type Metric = { total: number; values?: { value: number; end_time: string }[] };
type MetaPage = { id: string; name: string; status: string; metrics?: Record<string, Metric> };
type MetaResult = { days: number; pages: MetaPage[]; summary: { post_engagements: number; new_follows: number; unfollows: number } };
type QueuePost = { id: string; provider: string; content: string; scheduled_at: string; published_at?: string | null; status: string; permalink?: string | null; error_code?: string | null };
type AdkarRow = { status: string; created_at?: string; scheduled_at?: string; published_at?: string | null; http_status?: number | null; error_code?: string | null; provider_post_id?: string | null; permalink?: string | null };
type AdkarReport = {
  meta: AdkarRow[];
  facebook: AdkarRow[];
  x: { settings: { enabled: boolean; schedule_time: string; timezone: string; paused_reason?: string | null } | null; recent: AdkarRow[] };
  mastodon: { config: { enabled: boolean; timezone: string; interval_minutes: number } | null; counts: Record<string, number>; recent: AdkarRow[] } | null;
  errors?: { meta?: boolean; facebook?: boolean; x?: boolean; mastodon?: boolean };
};
type Props = { user: User | null; posts: ImportedPost[]; draftsCount: number };

const fmt = (n: number) => new Intl.NumberFormat("ar").format(Number.isFinite(n) ? n : 0);
const when = (v?: string | null) => v && !Number.isNaN(new Date(v).getTime()) ? new Date(v).toLocaleString("ar") : "غير محدد";
const provider = (v: string) => v === "meta" ? "Facebook" : v === "mastodon" ? "Mastodon" : v === "x" ? "X" : v;
const labels: Record<string, string> = { published: "نُشر بنجاح", queued: "بانتظار الموعد", processing: "جارٍ النشر", failed: "فشل", ambiguous: "نتيجة غير مؤكدة — تحقق يدويًا", cancelled: "أُلغي" };
const csvCell = (v: unknown) => {
  let s = String(v ?? "");
  if (/^[\s]*[=+@]/.test(s) || /^[\s]*-[0-9]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
};

export default function ReportsPanel({ user, posts, draftsCount }: Props) {
  const [days, setDays] = useState(28);
  const [meta, setMeta] = useState<MetaResult | null>(null);
  const [queue, setQueue] = useState<QueuePost[]>([]);
  const [adkar, setAdkar] = useState<AdkarReport | null>(null);
  const [adkarError, setAdkarError] = useState("");
  const [metaError, setMetaError] = useState("");
  const [queueError, setQueueError] = useState("");
  const [busy, setBusy] = useState(false);
  const [updatedAt, setUpdatedAt] = useState("");

  const refresh = useCallback(async () => {
    if (!user) {
      setMeta(null); setQueue([]); setAdkar(null);
      setMetaError("سجّل الدخول لعرض تحليلات الصفحات وسجل الجدولة.");
      setAdkarError("سجّل الدخول لعرض سجل الأذكار التلقائي.");
      setQueueError("");
      return;
    }
    setBusy(true); setMetaError(""); setQueueError("");
    try {
      const [m, q, a] = await Promise.all([
        supabase.functions.invoke("meta-insights", { body: { days: days || 90 } }),
        supabase.functions.invoke("social-scheduler", { body: { action: "list" } }),
        supabase.functions.invoke("social-reports", { body: {} }),
      ]);
      if (m.error || m.data?.error || !Array.isArray(m.data?.pages) || !m.data?.summary) {
        setMeta(null); setMetaError("تعذر تحميل مؤشرات Meta الرسمية. تحقق من ربط الصفحة وإذن read_insights.");
      } else setMeta(m.data as MetaResult);
      if (q.error || q.data?.error || !Array.isArray(q.data?.posts)) {
        setQueue([]); setQueueError("تعذر تحميل سجل النشر المجدول.");
      } else setQueue(q.data.posts as QueuePost[]);
      if (a.error || a.data?.error) { setAdkar(null); setAdkarError("خدمة تقارير الأذكار غير منشورة أو تعذر تحميلها."); }
      else { setAdkar(a.data as AdkarReport); setAdkarError(""); }
      setUpdatedAt(new Date().toISOString());
    } catch {
      setMetaError("حدث خطأ أثناء تحديث التقرير.");
      setQueueError("تعذر الاتصال بخدمة سجل الجدولة.");
    } finally { setBusy(false); }
  }, [user?.id, days]);

  useEffect(() => { void refresh(); }, [refresh]);

  const periodPosts = useMemo(() => {
    if (!days) return posts;
    const since = Date.now() - days * 86400000;
    return posts.filter(p => {
      const time = p.published_at ? new Date(p.published_at).getTime() : NaN;
      return Number.isFinite(time) && time >= since;
    });
  }, [posts, days]);
  const previousPeriodPosts = useMemo(() => {
    if (!days) return [];
    const now = Date.now();
    const end = now - days * 86400000;
    const start = end - days * 86400000;
    return posts.filter(p => {
      const time = p.published_at ? new Date(p.published_at).getTime() : NaN;
      return Number.isFinite(time) && time >= start && time < end;
    });
  }, [posts, days]);
  const interactionTotal = (items: ImportedPost[]) => items.reduce((sum, post) =>
    sum + (Number(post.metrics?.likes) || 0) + (Number(post.metrics?.comments) || 0) + (Number(post.metrics?.shares) || 0), 0);
  const previousEngagement = interactionTotal(previousPeriodPosts);
  const comparisonLabel = (current: number, previous: number) => {
    if (previous === 0) return current > 0 ? "نشاط جديد مقارنة بالفترة السابقة" : "لا توجد بيانات مقارنة";
    const change = Math.round(((current - previous) / previous) * 100);
    return `${change > 0 ? "+" : ""}${fmt(change)}% مقارنة بالفترة السابقة`;
  };
  const sourceBreakdown = useMemo(() => {
    const grouped = new Map<string, { posts: number; engagement: number }>();
    for (const post of periodPosts) {
      const key = post.source || "غير محدد";
      const item = grouped.get(key) || { posts: 0, engagement: 0 };
      item.posts += 1;
      item.engagement += (Number(post.metrics?.likes) || 0) + (Number(post.metrics?.comments) || 0) + (Number(post.metrics?.shares) || 0);
      grouped.set(key, item);
    }
    return [...grouped.entries()].map(([source, values]) => ({ source, ...values })).sort((a, b) => b.posts - a.posts);
  }, [periodPosts]);
  const totals = useMemo(() => periodPosts.reduce((a, p) => ({
    likes: a.likes + (Number(p.metrics?.likes) || 0),
    comments: a.comments + (Number(p.metrics?.comments) || 0),
    shares: a.shares + (Number(p.metrics?.shares) || 0),
  }), { likes: 0, comments: 0, shares: 0 }), [periodPosts]);
  const engagement = totals.likes + totals.comments + totals.shares;
  const topPosts = useMemo(() => [...periodPosts].sort((a, b) =>
    ((Number(b.metrics?.likes) || 0) + (Number(b.metrics?.comments) || 0) + (Number(b.metrics?.shares) || 0)) -
    ((Number(a.metrics?.likes) || 0) + (Number(a.metrics?.comments) || 0) + (Number(a.metrics?.shares) || 0))
  ).slice(0, 5), [periodPosts]);
  const adkarRecent = useMemo(() => {
    const items: { platform: string; row: AdkarRow }[] = [];
    for (const row of adkar?.meta || []) items.push({ platform: "Meta Pages", row });
    for (const row of adkar?.facebook || []) items.push({ platform: "Facebook", row });
    for (const row of adkar?.x.recent || []) items.push({ platform: "X", row });
    for (const row of adkar?.mastodon?.recent || []) items.push({ platform: "Mastodon", row });
    return items.sort((a, b) => new Date(b.row.created_at || b.row.published_at || b.row.scheduled_at || 0).getTime() -
      new Date(a.row.created_at || a.row.published_at || a.row.scheduled_at || 0).getTime()).slice(0, 10);
  }, [adkar]);
  const pageCount = meta?.pages.filter(p => p.status === "ok").length ?? 0;
  const queueCounts = useMemo(() => queue.reduce((a, p) => {
    a[p.status] = (a[p.status] || 0) + 1; return a;
  }, {} as Record<string, number>), [queue]);
  const completedQueue = (queueCounts.published || 0) + (queueCounts.failed || 0) + (queueCounts.ambiguous || 0);
  const confirmedRate = completedQueue ? Math.round(((queueCounts.published || 0) / completedQueue) * 100) : 0;

  function exportCsv() {
    const rows: unknown[][] = [["نوع البيانات", "المنصة أو الصفحة", "التاريخ", "المؤشر أو الحالة", "القيمة", "الرابط"]];
    for (const p of periodPosts) rows.push(["منشور مستورد", p.source || "استيراد يدوي", p.published_at || "", "التفاعل", (Number(p.metrics?.likes) || 0) + (Number(p.metrics?.comments) || 0) + (Number(p.metrics?.shares) || 0), p.permalink || ""]);
    for (const page of meta?.pages ?? []) {
      if (page.status !== "ok") rows.push(["حالة صفحة", page.name, "", page.status, "", ""]);
      else for (const [key, value] of Object.entries(page.metrics || {})) rows.push(["Meta رسمي", page.name, "", key, value.total, ""]);
    }
    for (const p of queue) rows.push(["سجل جدولة", provider(p.provider), p.published_at || p.scheduled_at, labels[p.status] || p.status, "", p.permalink || ""]);
    for (const [platform, items] of [["X أذكار", adkar?.x.recent || []], ["Facebook أذكار", adkar?.facebook || []], ["Meta أذكار", adkar?.meta || []], ["Mastodon أذكار", adkar?.mastodon?.recent || []]] as [string, AdkarRow[]][]) for (const item of items) rows.push(["سجل أذكار", platform, item.published_at || item.scheduled_at || item.created_at || "", labels[item.status] || item.status, item.http_status || "", item.permalink || ""]);
    const blob = new Blob(["\uFEFF" + rows.map(row => row.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob); const a = document.createElement("a");
    a.href = url; a.download = "nasser-social-ai-report.csv"; a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <section className="reports-workspace">
    <div className="panel">
      <div className="panel-head"><div><h3>مركز التقارير والأداء</h3><p>بيانات الاستيراد المحلي، ومؤشرات Meta الرسمية، وسجل النشر المجدول — كل مصدر معروض بشكل مستقل.</p></div>
        <div className="settings-actions">
          <select value={days} onChange={e => setDays(Number(e.target.value))} aria-label="فترة التقرير">
            <option value={7}>آخر 7 أيام</option><option value={28}>آخر 28 يومًا</option><option value={90}>آخر 90 يومًا</option><option value={0}>كل الفترات</option>
          </select>
          <button className="outline" onClick={exportCsv}><Download size={15}/> تصدير CSV</button>
          <button className="primary" disabled={busy || !user} onClick={() => void refresh()}><RefreshCw size={15}/>{busy ? "جارٍ التحديث..." : "تحديث"}</button>
        </div>
      </div>
      <small className="muted">آخر تحديث: {updatedAt ? when(updatedAt) : "لم يُحدّث بعد"}</small>
    </div>

    <div className="section-title subhead"><div><h2>أداء المحتوى المستورد</h2><p>من الملفات التي استوردتها إلى هذا الجهاز فقط.</p></div></div>
    <div className="stats">
      <article className="stat"><div className="stat-top">المنشورات <CalendarDays size={17}/></div><strong>{fmt(periodPosts.length)}</strong><small>ضمن الفترة المحددة</small></article>
      <article className="stat"><div className="stat-top">إجمالي التفاعل <Activity size={17}/></div><strong>{fmt(engagement)}</strong><small>إعجابات وتعليقات ومشاركات</small></article>
      <article className="stat"><div className="stat-top">متوسط التفاعل <TrendingUp size={17}/></div><strong>{fmt(periodPosts.length ? Math.round(engagement / periodPosts.length) : 0)}</strong><small>لكل منشور</small></article>
      <article className="stat"><div className="stat-top">المسودات <Users size={17}/></div><strong>{fmt(draftsCount)}</strong><small>في مساحة العمل</small></article>
    </div>
    <div className="panel"><h3>تفصيل التفاعل المستورد</h3><div className="stats">
      {[["الإعجابات", totals.likes], ["التعليقات", totals.comments], ["المشاركات", totals.shares]].map(([name, value]) => <article className="stat" key={String(name)}><div className="stat-top">{name}</div><strong>{fmt(Number(value))}</strong></article>)}
    </div>{periodPosts.length === 0 && <p className="muted">لا توجد منشورات مؤرخة في الفترة المحددة؛ جرّب فترة أوسع أو استورد ملفًا.</p>}</div>
    {days > 0 && <div className="panel">
      <h3>مقارنة الفترة السابقة</h3>
      <p className="muted">مقارنة آخر {fmt(days)} يومًا بالفترة السابقة المماثلة، اعتمادًا على المنشورات المستوردة المؤرخة فقط.</p>
      <div className="stats">
        <article className="stat"><div className="stat-top">المنشورات</div><strong>{fmt(periodPosts.length)}</strong><small>{comparisonLabel(periodPosts.length, previousPeriodPosts.length)}</small></article>
        <article className="stat"><div className="stat-top">التفاعل</div><strong>{fmt(engagement)}</strong><small>{comparisonLabel(engagement, previousEngagement)}</small></article>
      </div>
    </div>}
    <div className="panel">
      <h3>توزيع المنشورات حسب المصدر</h3>
      {sourceBreakdown.length ? <div className="post-list">{sourceBreakdown.map(item => <article className="post-row" key={item.source}>
        <b>{item.source}</b><small>{fmt(item.posts)} منشور · {fmt(item.engagement)} تفاعل · متوسط {fmt(item.posts ? Math.round(item.engagement / item.posts) : 0)} لكل منشور</small>
      </article>)}</div> : <p className="muted">لا توجد بيانات مصدر ضمن الفترة المحددة.</p>}
    </div>

    <div className="panel">
      <h3>أفضل المنشورات حسب التفاعل</h3>
      {topPosts.length ? <div className="post-list">{topPosts.map(post => {
        const total = (Number(post.metrics?.likes) || 0) + (Number(post.metrics?.comments) || 0) + (Number(post.metrics?.shares) || 0);
        return <article className="post-row" key={post.id}>
          <b>{post.body.slice(0, 140)}{post.body.length > 140 ? "…" : ""}</b>
          <small>{when(post.published_at)} · {fmt(total)} تفاعل · إعجابات {fmt(Number(post.metrics?.likes) || 0)} · تعليقات {fmt(Number(post.metrics?.comments) || 0)} · مشاركات {fmt(Number(post.metrics?.shares) || 0)}</small>
          {post.permalink && <a href={post.permalink} target="_blank" rel="noreferrer">فتح المنشور</a>}
        </article>;
      })}</div> : <p className="muted">لا توجد منشورات كافية لترتيبها في هذه الفترة.</p>}
    </div>

    <div className="section-title subhead"><div><h2>تحليلات Meta الرسمية</h2><p>إحصاءات الصفحات المتصلة من واجهة Meta، منفصلة عن الملفات المستوردة.</p></div><span className="tag">مصدر رسمي</span></div>
    {metaError ? <div className="notice"><ShieldCheck size={18}/><div><b>البيانات الرسمية غير متاحة</b><span>{metaError}</span></div></div> : meta ? <>
      <div className="stats">
        <article className="stat"><div className="stat-top">تفاعلات المنشورات</div><strong>{fmt(meta.summary.post_engagements)}</strong><small>آخر {fmt(meta.days)} يومًا</small></article>
        <article className="stat"><div className="stat-top">متابعات جديدة</div><strong>{fmt(meta.summary.new_follows)}</strong></article>
        <article className="stat"><div className="stat-top">إلغاء المتابعة</div><strong>{fmt(meta.summary.unfollows)}</strong></article>
        <article className="stat"><div className="stat-top">الصفحات الناجحة</div><strong>{fmt(pageCount)} / {fmt(meta.pages.length)}</strong></article>
      </div>
      <div className="post-list">{meta.pages.map(page => <article className="post-row" key={page.id}><b>{page.name}</b><small>{page.status === "ok" ? "تم تحميل المؤشرات" : "تعذر التحميل: " + page.status}</small></article>)}</div>
    </> : <p className="muted">جارٍ تحميل مؤشرات Meta...</p>}

    <div className="section-title subhead"><div><h2>سجل النشر والجدولة</h2><p>حالات منشورات الجدولة، ولا تعني جدولة المهمة وحدها أن النشر تم.</p></div><span className="tag">{fmt(queue.length)} سجل</span></div>
    {queueError && <div className="notice"><Activity size={18}/><div><span>{queueError}</span></div></div>}
    <div className="stats">
      <article className="stat"><div className="stat-top">نسبة النشر المؤكد</div><strong>{fmt(confirmedRate)}%</strong><small>من العمليات المنتهية فقط؛ النتائج غير المؤكدة مستثناة من النجاح.</small></article>
      <article className="stat"><div className="stat-top">تحتاج تحققًا يدويًا</div><strong>{fmt(queueCounts.ambiguous || 0)}</strong><small>لا يعاد إرسالها تلقائيًا منعًا للتكرار.</small></article>
      <article className="stat"><div className="stat-top">بانتظار الموعد</div><strong>{fmt(queueCounts.queued || 0)}</strong><small>منشورات محفوظة في قائمة الانتظار.</small></article>
      <article className="stat"><div className="stat-top">فشل مؤكد</div><strong>{fmt(queueCounts.failed || 0)}</strong><small>راجع سبب الفشل قبل إعادة الجدولة.</small></article>
    </div>
    <div className="stats">{["published", "queued", "processing", "failed", "ambiguous", "cancelled"].map(s => <article className="stat" key={s}><div className="stat-top">{labels[s]}</div><strong>{fmt(queueCounts[s] || 0)}</strong></article>)}</div>
    {queue.length > 0 ? <div className="panel"><h3>أحدث السجلات</h3><div className="post-list">{queue.slice(0, 8).map(p => <article className="post-row" key={p.id}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}><b>{provider(p.provider)}</b><span className="status">{labels[p.status] || p.status}</span></div>
      <p>{p.content.slice(0, 160)}{p.content.length > 160 ? "…" : ""}</p><small>{when(p.published_at || p.scheduled_at)}{p.error_code ? " · " + p.error_code : ""}</small>
      {p.permalink && <a href={p.permalink} target="_blank" rel="noreferrer">فتح المنشور المؤكد</a>}
    </article>)}</div></div> : <div className="panel"><p className="muted">لا توجد سجلات جدولة ظاهرة.</p></div>}

    <div className="section-title subhead"><div><h2>تقارير الأذكار التلقائية</h2><p>حالة المهام وسجلات الاستجابة لكل منصة، دون إعادة إرسال أي منشور.</p></div><span className="tag">مراقبة فقط</span></div>
    {adkarError ? <div className="notice"><ShieldCheck size={18}/><div><b>تعذر تحميل سجل الأذكار</b><span>{adkarError}</span></div></div> : adkar ? <div className="stats">
      <article className="stat"><div className="stat-top">X</div><strong>{adkar.x.settings?.enabled ? "مفعّل" : "غير مفعّل"}</strong><small>{adkar.x.settings ? adkar.x.settings.schedule_time + " · " + adkar.x.settings.timezone : "لا توجد إعدادات"}</small><small>منشور: {fmt(adkar.x.recent.filter(x => x.status === "published").length)} · غير مؤكد: {fmt(adkar.x.recent.filter(x => x.status === "ambiguous").length)}</small></article>
      <article className="stat"><div className="stat-top">Mastodon</div><strong>{adkar.mastodon?.config?.enabled ? "مفعّل" : "غير مفعّل"}</strong><small>{adkar.mastodon?.config ? "كل " + fmt(adkar.mastodon.config.interval_minutes) + " دقيقة" : "لا توجد إعدادات"}</small><small>منشور: {fmt(adkar.mastodon?.counts?.published || 0)} · معلّق: {fmt(adkar.mastodon?.counts?.queued || 0)}</small></article>
      <article className="stat"><div className="stat-top">Facebook</div><strong>{fmt(adkar.facebook.filter(x => x.status === "published").length)} منشور</strong><small>فشل: {fmt(adkar.facebook.filter(x => x.status === "failed").length)} · غير مؤكد: {fmt(adkar.facebook.filter(x => x.status === "ambiguous").length)}</small></article>
      <article className="stat"><div className="stat-top">Meta Pages</div><strong>{fmt(adkar.meta.filter(x => x.status === "published").length)} منشور</strong><small>جارٍ: {fmt(adkar.meta.filter(x => x.status === "publishing").length)} · غير مؤكد: {fmt(adkar.meta.filter(x => x.status === "ambiguous").length)}</small></article>
    </div> : <p className="muted">جارٍ تحميل تقارير الأذكار...</p>}
    {adkarRecent.length > 0 && <div className="panel">
      <h3>آخر عمليات الأذكار</h3>
      <div className="post-list">{adkarRecent.map((item, index) => <article className="post-row" key={item.platform + "-" + index}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
          <b>{item.platform}</b><span className="status">{labels[item.row.status] || item.row.status}</span>
        </div>
        <small>{when(item.row.published_at || item.row.created_at || item.row.scheduled_at)}{item.row.http_status ? " · HTTP " + item.row.http_status : ""}{item.row.error_code ? " · " + item.row.error_code : ""}</small>
        {item.row.permalink && <a href={item.row.permalink} target="_blank" rel="noreferrer">فتح المنشور المؤكد</a>}
      </article>)}</div>
    </div>}
    <div className="notice"><ShieldCheck size={18}/><div><b>مصادر البيانات وحدود الدقة</b><span>بيانات الاستيراد محلية وقد تكون ناقصة. تحليلات Meta رسمية للصفحات المتصلة فقط. حالة النشر لا تُعد مؤكدة إلا عند وجود سجل استجابة ناجح ومعرّف منشور؛ النتائج غير المؤكدة تحتاج مراجعة ولا يعاد إرسالها تلقائيًا.</span></div></div>
  </section>;
}
