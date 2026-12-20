import { useCallback, useEffect, useRef, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { Activity, RefreshCw, TrendingUp, TrendingDown, Users, Download } from "lucide-react";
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
  accounts_lookup_failed: "تعذر قراءة الصفحات المرتبطة. تحقق من اتصال Facebook.",
  authentication_required: "انتهت جلسة الدخول؛ سجّل الدخول مجددًا.",
  invalid_session: "جلسة الدخول غير صالحة؛ سجّل الدخول مجددًا.",
  read_insights_required: "أعد ربط Facebook وامنح إذن read_insights.",
  permission_denied: "لا تسمح صلاحيات الحساب بقراءة هذه البيانات.",
};

function isResult(value: unknown): value is Result {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<Result>;
  return Number.isFinite(item.days) && Array.isArray(item.pages) &&
    !!item.summary && Number.isFinite(item.summary.post_engagements) &&
    Number.isFinite(item.summary.new_follows) && Number.isFinite(item.summary.unfollows);
}

type TrendPoint = { date: string; value: number };

function TrendChart({ title, points }: { title: string; points: TrendPoint[] }) {
  const valid = points.filter(point => Number.isFinite(point.value)).sort((a, b) => a.date.localeCompare(b.date));
  if (valid.length < 2) return <article className="stat"><b>{title}</b><small>لا تتوفر نقاط زمنية كافية لهذا المؤشر.</small></article>;
  const width = 560, height = 132, pad = 12;
  const max = Math.max(1, ...valid.map(point => point.value));
  const coords = valid.map((point, index) => ({
    x: pad + index * (width - pad * 2) / (valid.length - 1),
    y: height - pad - (point.value / max) * (height - pad * 2),
    ...point,
  }));
  const polyline = coords.map(point => `${point.x},${point.y}`).join(" ");
  const first = coords[0], last = coords[coords.length - 1];
  const dateLabel = (date: string) => {
    const parsed = new Date(date);
    return Number.isNaN(parsed.getTime()) ? date : new Intl.DateTimeFormat("ar", { month: "short", day: "numeric" }).format(parsed);
  };
  return <article className="stat" style={{ minWidth: 0 }}>
    <div className="stat-top"><b>{title}</b><small>{numberText(valid.reduce((sum, point) => sum + point.value, 0))}</small></div>
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`مخطط ${title}`} style={{ display: "block", width: "100%", height: 132, overflow: "visible" }}>
      {[0, 0.5, 1].map(level => <line key={level} x1={pad} x2={width-pad} y1={pad + level*(height-pad*2)} y2={pad + level*(height-pad*2)} stroke="currentColor" opacity=".12" strokeDasharray="4 5" />)}
      <polyline points={polyline} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      {coords.map((point, index) => <circle key={point.date} cx={point.x} cy={point.y} r={valid.length > 20 && index % 2 ? 0 : 3.5} fill="currentColor"><title>{dateLabel(point.date)}: {numberText(point.value)}</title></circle>)}
    </svg>
    <div style={{ display: "flex", justifyContent: "space-between" }}><small>{dateLabel(first.date)}</small><small>{dateLabel(last.date)}</small></div>
  </article>;
}

const numberText = (value: number) => new Intl.NumberFormat("ar").format(Number.isFinite(value) ? value : 0);

export default function InsightsPanel({ user }: { user: User | null }) {
  const [days, setDays] = useState(28);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const requestId = useRef(0);

  const refresh = useCallback(async () => {
    const currentRequest = ++requestId.current;
    if (!user) {
      setResult(null);
      setError("سجّل الدخول أولًا لعرض تحليلات صفحاتك.");
      setBusy(false);
      return;
    }

    setBusy(true);
    setError("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("meta-insights", { body: { days } });
      if (currentRequest !== requestId.current) return;

      if (invokeError) {
        let code = typeof data?.error === "string" ? data.error : "";
        try {
          if (invokeError.context && typeof invokeError.context.json === "function") {
            const detail = await invokeError.context.json();
            if (typeof detail?.error === "string") code = detail.error;
          }
        } catch { /* The function may return a non-JSON gateway response. */ }
        setError(statusText[code] ?? "تعذر الاتصال بخدمة التحليلات. تحقق من اتصالك ثم أعد المحاولة.");
        return;
      }

      if (data?.error) {
        setError(statusText[data.error] ?? "تعذر تحميل التحليلات. تحقق من صلاحيات Facebook ثم أعد المحاولة.");
        return;
      }
      if (!isResult(data)) {
        setError("وصل رد غير مكتمل من خدمة التحليلات. أعد المحاولة بعد قليل.");
        return;
      }
      setResult(data);
    } catch {
      if (currentRequest === requestId.current) {
        setError("حدث خطأ غير متوقع أثناء تحميل التحليلات. تحقق من الاتصال ثم أعد المحاولة.");
      }
    } finally {
      if (currentRequest === requestId.current) setBusy(false);
    }
  }, [user?.id, days]);

  useEffect(() => {
    void refresh();
    return () => { requestId.current += 1; };
  }, [refresh]);

  const number = (value: number) => new Intl.NumberFormat("ar").format(Number.isFinite(value) ? value : 0);
  const exportCsv = () => {
    if (!result) return;
    const rows: string[][] = [["record_type", "page_name", "page_id", "metric", "date", "value", "total", "status"]];
    for (const page of result.pages) {
      if (page.status !== "ok") {
        rows.push(["page_status", page.name || "Facebook Page", page.id, "", "", "", "", page.status]);
        continue;
      }
      for (const key of ["page_post_engagements", "page_daily_follows", "page_daily_unfollows_unique"]) {
        const metric = page.metrics?.[key];
        if (!metric) continue;
        rows.push(["metric_total", page.name || "Facebook Page", page.id, key, "", "", String(metric.total), page.status]);
        for (const point of metric.values ?? []) {
          rows.push(["daily_metric", page.name || "Facebook Page", page.id, key, point.end_time, String(point.value), "", page.status]);
        }
      }
    }
    const quote = (value: string) => {
      let safe = String(value ?? "");
      if (/^[\\s]*[=+@]/.test(safe) || /^[\\s]*-[0-9]/.test(safe)) safe = "'" + safe;
      return '"' + safe.replace(/"/g, '""') + '"';
    };
    const csv = "\\uFEFF" + rows.map(row => row.map(quote).join(",")).join("\\r\\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `facebook-insights-${result.days}-days.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const successful = result?.pages.filter(page => page.status === "ok") ?? [];
  const summary = result?.summary ?? { post_engagements: 0, new_follows: 0, unfollows: 0 };
  const dailySeries = (key: string): TrendPoint[] => {
    const totals = new Map<string, number>();
    for (const page of successful) {
      for (const point of page.metrics?.[key]?.values ?? []) {
        if (!point.end_time || !Number.isFinite(Number(point.value))) continue;
        const day = point.end_time.slice(0, 10);
        totals.set(day, (totals.get(day) ?? 0) + Number(point.value));
      }
    }
    return [...totals.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, value]) => ({ date, value }));
  };

  return <section className="panel" style={{ marginBottom: 18 }}>
    <div className="panel-head">
      <div><h3>تحليلات صفحات Facebook</h3><p>بيانات رسمية من Meta للصفحات المتصلة، وليست أرقامًا تقديرية.</p></div>
      <div className="settings-actions">
        <select value={days} onChange={event => setDays(Number(event.target.value))} aria-label="الفترة الزمنية">
          <option value={7}>آخر 7 أيام</option><option value={28}>آخر 28 يومًا</option><option value={90}>آخر 90 يومًا</option>
        </select>
        <button className="outline" disabled={!result || busy} onClick={exportCsv}><Download size={15}/>تصدير CSV</button>
        <button className="outline" disabled={busy || !user} onClick={() => void refresh()}><RefreshCw size={15}/>{busy ? "جارٍ التحديث..." : "تحديث"}</button>
      </div>
    </div>
    {busy && !result && <p className="muted" role="status">جارٍ تحميل بيانات الصفحات...</p>}
    {error && <div className="notice" role="alert"><Activity size={18}/><div><b>تعذر عرض التحليلات</b><span>{error}</span><button className="outline" disabled={busy || !user} onClick={() => void refresh()}>إعادة المحاولة</button></div></div>}
    {result && <>
      <div className="stats">
        <article className="stat"><div className="stat-top">تفاعلات المنشورات <Activity size={17}/></div><strong>{number(summary.post_engagements)}</strong><small>خلال {number(result.days)} يومًا</small></article>
        <article className="stat"><div className="stat-top">متابعات جديدة <TrendingUp size={17}/></div><strong>{number(summary.new_follows)}</strong><small>إجمالي الصفحات المتاحة</small></article>
        <article className="stat"><div className="stat-top">إلغاء المتابعة <TrendingDown size={17}/></div><strong>{number(summary.unfollows)}</strong><small>إجمالي الصفحات المتاحة</small></article>
      </div>
      {result.pages.length === 0 && <p className="muted">لا توجد صفحات Facebook متصلة بهذا الحساب.</p>}
      <div className="stats" style={{ marginTop: 14 }}>
        <TrendChart title="اتجاه التفاعلات اليومي" points={dailySeries("page_post_engagements")} />
        <TrendChart title="اتجاه المتابعات اليومية" points={dailySeries("page_daily_follows")} />
        <TrendChart title="اتجاه إلغاء المتابعة" points={dailySeries("page_daily_unfollows_unique")} />
      </div>
      <div className="post-list">
        {result.pages.map((page, index) => <div className="post-row" key={page.id || index}>
          <b>{page.name || "صفحة Facebook"}</b>
          {page.status === "ok" ? <small>تفاعلات: {number(page.metrics?.page_post_engagements?.total ?? 0)} · متابعات: {number(page.metrics?.page_daily_follows?.total ?? 0)} · إلغاء متابعة: {number(page.metrics?.page_daily_unfollows_unique?.total ?? 0)}</small>
            : <small>{statusText[page.status] ?? "تعذر جلب بيانات هذه الصفحة."}</small>}
        </div>)}
      </div>
      {successful.length === 0 && result.pages.length > 0 && <div className="notice"><Users size={17}/><div><span>لم تصل بيانات قابلة للعرض. قد تحتاج إلى إعادة ربط Facebook بإذن read_insights أو مراجعة صلاحيات الصفحة.</span></div></div>}
      <small className="muted">قد تتأخر تحديثات بعض مؤشرات Meta، كما قد لا تتوفر البيانات لبعض الصفحات أو الفترات.</small>
    </>}
  </section>;
}
