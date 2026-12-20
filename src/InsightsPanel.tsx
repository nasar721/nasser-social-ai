import { useCallback, useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { Activity, RefreshCw, TrendingUp, TrendingDown, Users } from "lucide-react";
import { supabase } from "./supabase";

type Metric = { total: number; values: { value: number; end_time: string }[] };
type Page = { id: string; name: string; status: string; metrics?: Record<string, Metric> };
type Result = { days: number; pages: Page[]; summary: { post_engagements: number; new_follows: number; unfollows: number } };

const statusText: Record<string, string> = {
  analyze_task_required: "تحتاج الصفحة إلى مهمة ANALYZE.",
  read_insights_permission_required: "أعد ربط Facebook وامنح إذن read_insights.",
  token_expired: "انتهت صلاحية اتصال الصفحة؛ أعد ربط Facebook.",
  credential_missing: "بيانات الاتصال غير مكتملة؛ أعد ربط الصفحة.",
  metric_unavailable: "بعض مؤشرات هذه الصفحة غير متاحة حاليًا.",
  meta_api_error: "رفضت Meta طلب التحليلات؛ تحقق من صلاحيات التطبيق.",
  network_error: "تعذر الاتصال بخدمة Meta؛ أعد المحاولة.",
};

export default function InsightsPanel({ user }: { user: User | null }) {
  const [days, setDays] = useState(28);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    if (!user) { setResult(null); setError("سجّل الدخول أولًا لعرض تحليلات صفحاتك."); return; }
    setBusy(true); setError("");
    const { data, error: invokeError } = await supabase.functions.invoke("meta-insights", { body: { days } });
    setBusy(false);
    if (invokeError) { setError("تعذر الاتصال بخدمة التحليلات. تأكد من نشر وظيفة meta-insights ثم أعد المحاولة."); return; }
    if (data?.error) { setError(data.error === "accounts_lookup_failed" ? "تعذر قراءة الصفحات المرتبطة." : "تعذر تحميل التحليلات."); return; }
    setResult(data as Result);
  }, [user?.id, days]);
  useEffect(() => { void refresh(); }, [refresh]);

  const number = (value: number) => new Intl.NumberFormat("ar").format(value || 0);
  const successful = result?.pages.filter(page => page.status === "ok") ?? [];
  const summary = result?.summary ?? { post_engagements: 0, new_follows: 0, unfollows: 0 };

  return <section className="panel" style={{ marginBottom: 18 }}>
    <div className="panel-head">
      <div><h3>تحليلات صفحات Facebook</h3><p>بيانات رسمية من Meta للصفحات المتصلة، وليست أرقامًا تقديرية.</p></div>
      <div className="settings-actions">
        <select value={days} onChange={event => setDays(Number(event.target.value))} aria-label="الفترة الزمنية">
          <option value={7}>آخر 7 أيام</option><option value={28}>آخر 28 يومًا</option><option value={90}>آخر 90 يومًا</option>
        </select>
        <button className="outline" disabled={busy || !user} onClick={() => void refresh()}><RefreshCw size={15}/>{busy ? "جارٍ التحديث..." : "تحديث"}</button>
      </div>
    </div>
    {error && <div className="notice"><Activity size={18}/><div><b>تعذر عرض التحليلات</b><span>{error}</span></div></div>}
    {result && <>
      <div className="stats">
        <article className="stat"><div className="stat-top">تفاعلات المنشورات <Activity size={17}/></div><strong>{number(summary.post_engagements)}</strong><small>خلال {number(result.days)} يومًا</small></article>
        <article className="stat"><div className="stat-top">متابعات جديدة <TrendingUp size={17}/></div><strong>{number(summary.new_follows)}</strong><small>إجمالي الصفحات المتاحة</small></article>
        <article className="stat"><div className="stat-top">إلغاء المتابعة <TrendingDown size={17}/></div><strong>{number(summary.unfollows)}</strong><small>إجمالي الصفحات المتاحة</small></article>
      </div>
      {result.pages.length === 0 && <p className="muted">لا توجد صفحات Facebook متصلة بهذا الحساب.</p>}
      <div className="post-list">
        {result.pages.map(page => <div className="post-row" key={page.id}>
          <b>{page.name}</b>
          {page.status === "ok" ? <small>تفاعلات: {number(page.metrics?.page_post_engagements?.total ?? 0)} · متابعات: {number(page.metrics?.page_daily_follows?.total ?? 0)} · إلغاء متابعة: {number(page.metrics?.page_daily_unfollows_unique?.total ?? 0)}</small>
            : <small>{statusText[page.status] ?? "تعذر جلب بيانات هذه الصفحة."}</small>}
        </div>)}
      </div>
      {successful.length === 0 && result.pages.length > 0 && <div className="notice"><Users size={17}/><div><span>لم تصل بيانات قابلة للعرض. قد تحتاج إلى إعادة ربط Facebook بإذن read_insights أو مراجعة صلاحيات الصفحة.</span></div></div>}
      <small className="muted">قد تتأخر تحديثات بعض مؤشرات Meta، كما قد لا تتوفر البيانات لبعض الصفحات أو الفترات.</small>
    </>}
  </section>;
}
