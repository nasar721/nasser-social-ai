import { useCallback, useEffect, useMemo, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "./supabase";

type SocialAccount = {
  id: string;
  provider: "x" | "mastodon" | "meta";
  display_name: string;
  account_kind: string;
  connection_status: string;
};
type SavedDraft = { id: string; title: string; body: string; updated_at: string };
type ScheduledPost = {
  id: string;
  social_account_id: string;
  provider: string;
  content: string;
  visibility: string;
  scheduled_at: string;
  status: string;
  permalink?: string | null;
  error_code?: string | null;
  published_at?: string | null;
};

function localInputValue(date: Date) {
  const adjusted = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return adjusted.toISOString().slice(0, 16);
}
function providerLabel(provider: string) {
  return provider === "meta" ? "Facebook Page" : provider === "mastodon" ? "Mastodon" : "X";
}
function statusLabel(status: string) {
  return ({
    queued: "بانتظار الموعد",
    processing: "جارٍ النشر",
    published: "نُشر بنجاح",
    failed: "فشل النشر",
    ambiguous: "نتيجة غير مؤكدة — يلزم التحقق",
    cancelled: "أُلغي",
  } as Record<string, string>)[status] ?? status;
}

export default function ScheduledPostsPanel({ user }: { user: User | null }) {
  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [posts, setPosts] = useState<ScheduledPost[]>([]);
  const [drafts, setDrafts] = useState<SavedDraft[]>([]);
  const [accountId, setAccountId] = useState("");
  const [content, setContent] = useState("");
  const [scheduledAt, setScheduledAt] = useState(() => localInputValue(new Date(Date.now() + 15 * 60000)));
  const [visibility, setVisibility] = useState<"unlisted" | "public">("unlisted");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("اختر حسابًا مرتبطًا، ثم راجع النص والموعد قبل الجدولة.");
  const activeAccount = accounts.find(account => account.id === accountId);
  const accountNames = useMemo(() => new Map(accounts.map(account => [account.id, account.display_name])), [accounts]);

  const refresh = useCallback(async () => {
    if (!user) {
      setAccounts([]);
      setPosts([]);
      setDrafts([]);
      return;
    }
    const [accountResult, queueResult, draftResult] = await Promise.all([
      supabase.from("social_accounts")
        .select("id,provider,display_name,account_kind,connection_status")
        .eq("user_id", user.id).eq("connection_status", "connected")
        .in("provider", ["x", "mastodon", "meta"]).order("created_at", { ascending: false }),
      supabase.functions.invoke("social-scheduler", { body: { action: "list" } }),
      supabase.from("content_drafts").select("id,title,body,updated_at").eq("user_id", user.id).order("updated_at", { ascending: false }).limit(100),
    ]);
    if (accountResult.error) setNotice("تعذر تحميل الحسابات المرتبطة. تحقق من تسجيل الدخول.");
    else {
      const list = (accountResult.data ?? []) as SocialAccount[];
      setAccounts(list);
      setAccountId(current => list.some(item => item.id === current) ? current : list[0]?.id ?? "");
    }
    if (!draftResult.error) setDrafts((draftResult.data ?? []) as SavedDraft[]);
    if (queueResult.error || queueResult.data?.error) {
      setPosts([]);
      setNotice("خدمة الجدولة لم تُنشر أو لم تُجهّز بعد. لن يتم إرسال أي منشور.");
    } else {
      setPosts(Array.isArray(queueResult.data?.posts) ? queueResult.data.posts : []);
    }
  }, [user?.id]);

  useEffect(() => { void refresh(); }, [refresh]);

  async function improveContent() {
    if (!user || !content.trim() || busy) return;
    setBusy(true); setNotice("جارٍ تحسين النص؛ لن يتم نشره بهذه الخطوة...");
    try {
      const { data, error } = await supabase.functions.invoke("content-assistant", { body: { task: "improve", content: content.trim(), audience: "الجمهور المستهدف للعلامة NASSER", tone: "احترافي وواضح" } });
      if (error || typeof data?.result !== "string" || !data.result.trim()) throw new Error("ai_unavailable");
      setContent(data.result.trim()); setNotice("تم تحسين النص فقط. راجعه ثم أكد الجدولة بشكل مستقل.");
    } catch { setNotice("تعذر تحسين النص سحابيًا؛ لم يتغير النص ولم يُنشر شيء."); }
    finally { setBusy(false); }
  }

  async function schedule() {
    if (!user || !activeAccount || !content.trim() || busy) return;
    const date = new Date(scheduledAt);
    if (!Number.isFinite(date.getTime()) || date.getTime() < Date.now() + 60000) {
      setNotice("اختر موعدًا بعد دقيقة على الأقل.");
      return;
    }
    const summary = `سيُجدول النص التالي على ${providerLabel(activeAccount.provider)} — ${activeAccount.display_name}\n\n${content.trim()}\n\nالموعد: ${date.toLocaleString("ar")}\nالرؤية: ${activeAccount.provider === "mastodon" ? (visibility === "public" ? "عام" : "غير مدرج") : "وفق إعدادات المنصة"}\n\nلن يُنشر الآن؛ سينتظر الموعد المحدد. هل تؤكد الجدولة؟`;
    if (!window.confirm(summary)) return;
    setBusy(true);
    setNotice("جارٍ حفظ الموعد...");
    const { data, error } = await supabase.functions.invoke("social-scheduler", {
      body: {
        action: "enqueue",
        account_id: activeAccount.id,
        content: content.trim(),
        scheduled_at: date.toISOString(),
        visibility,
        confirmed: true,
      },
    });
    setBusy(false);
    if (error || !data?.success) {
      const code = data?.error;
      setNotice(code === "schedule_queue_limit_reached"
        ? "وصلت إلى الحد الأقصى للمنشورات المجدولة. ألغِ موعدًا قديمًا أولًا."
        : code === "schedule_out_of_range"
          ? "الموعد يجب أن يكون خلال الثلاثين يومًا القادمة."
          : "تعذرت الجدولة. قد لا تكون خدمة الجدولة منشورة بعد، أو يحتاج الحساب إلى إعادة الربط.");
      return;
    }
    setContent("");
    setNotice("تم حفظ المنشور في قائمة الانتظار. لم يُنشر الآن.");
    await refresh();
  }

  async function cancel(id: string) {
    if (!window.confirm("هل تريد إلغاء هذا الموعد؟ لن يُلغى إذا بدأ عامل النشر معالجته بالفعل.")) return;
    setBusy(true);
    const { data, error } = await supabase.functions.invoke("social-scheduler", {
      body: { action: "cancel", id },
    });
    setBusy(false);
    if (error || !data?.success) setNotice("تعذر إلغاء الموعد؛ ربما بدأت معالجته بالفعل.");
    else {
      setNotice("تم إلغاء الموعد.");
      await refresh();
    }
  }

  return <section className="panel settings-panel" style={{ marginBottom: 18 }}>
    <div className="x-panel-heading">
      <div>
        <h3>جدولة النشر الآمن لجميع المنصات المرتبطة</h3>
        <p>اكتب النص بنفسك، وحدد الحساب والموعد، ثم أكد الجدولة. لا ينشئ النظام منشورات من تلقاء نفسه.</p>
      </div>
      <span className="status">{posts.filter(post => post.status === "queued").length} بانتظار النشر</span>
    </div>
    {!user ? <p className="status">سجّل الدخول أولًا لإدارة مواعيد النشر.</p> : <>
      <div style={{ display: "grid", gap: 12 }}>
        <label>الحساب المستهدف
          <select value={accountId} onChange={event => setAccountId(event.target.value)} disabled={busy || !accounts.length}>
            {accounts.length === 0 && <option value="">لا توجد حسابات مرتبطة</option>}
            {accounts.map(account => <option key={account.id} value={account.id}>{providerLabel(account.provider)} — {account.display_name}</option>)}
          </select>
        </label>
        <label>استخدم مسودة محفوظة
          <select defaultValue="" disabled={busy || !drafts.length} onChange={event => { const draft = drafts.find(item => item.id === event.target.value); if (draft) { setContent(draft.body); setNotice("تم تحميل المسودة للمراجعة فقط."); } event.currentTarget.value = ""; }}>
            <option value="">اختر مسودة من مكتبة المحتوى...</option>
            {drafts.map(draft => <option key={draft.id} value={draft.id}>{draft.title}</option>)}
          </select>
        </label>
        <label>نص المنشور
          <textarea value={content} onChange={event => setContent(event.target.value)} rows={5} maxLength={activeAccount?.provider === "x" ? 280 : activeAccount?.provider === "mastodon" ? 5000 : 60000} placeholder="اكتب المنشور أو حمّل مسودة محفوظة..." disabled={busy}/>
        </label>
        <div className="settings-actions"><small className="muted">{Array.from(content).length} / {activeAccount?.provider === "x" ? 280 : activeAccount?.provider === "mastodon" ? 5000 : 60000} حرفًا</small><button type="button" className="outline" disabled={busy || !user || !content.trim()} onClick={() => void improveContent()}>تحسين النص بالذكاء الاصطناعي</button></div>
        {activeAccount?.provider === "mastodon" && <label>مستوى الظهور
          <select value={visibility} onChange={event => setVisibility(event.target.value as "unlisted" | "public")} disabled={busy}>
            <option value="unlisted">غير مدرج — الخيار الأكثر تحفظًا</option>
            <option value="public">عام</option>
          </select>
        </label>}
        <label>موعد النشر
          <input type="datetime-local" value={scheduledAt} min={localInputValue(new Date(Date.now() + 60000))} onChange={event => setScheduledAt(event.target.value)} disabled={busy}/>
        </label>
        <div className="settings-actions">
          <button className="primary" disabled={busy || !user || !activeAccount || !content.trim() || !scheduledAt} onClick={() => void schedule()}>{busy ? "جارٍ التنفيذ..." : "مراجعة النص ثم جدولة النشر"}</button>
          <button className="outline" disabled={busy} onClick={() => void refresh()}>تحديث المواعيد</button>
        </div>
        <p className="status" aria-live="polite">{notice}</p>
      </div>
      <div style={{ marginTop: 20 }}>
        <h4>سجل المواعيد والمنشورات</h4>
        {posts.length === 0 ? <p className="muted">لا توجد منشورات مجدولة حتى الآن.</p> : posts.map(post => <article className="post-row" key={post.id} style={{ display: "grid", gap: 8 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
            <b>{providerLabel(post.provider)} — {accountNames.get(post.social_account_id) ?? "الحساب المرتبط"}</b>
            <span className="status">{statusLabel(post.status)}</span>
          </div>
          <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{post.content}</p>
          <small>{new Date(post.scheduled_at).toLocaleString("ar")}{post.published_at ? " · " + new Date(post.published_at).toLocaleString("ar") : ""}</small>
          {post.error_code && <small className="muted">رمز الحالة: {post.error_code}</small>}
          {post.permalink && <a href={post.permalink} target="_blank" rel="noreferrer">فتح المنشور</a>}
          {post.status === "queued" && <button className="outline danger" disabled={busy} onClick={() => void cancel(post.id)}>إلغاء الموعد</button>}
        </article>)}
      </div>
    </>}
    <p className="muted" style={{ marginTop: 14 }}>النشر على Facebook متاح للصفحات المصرح بها فقط. لا يدعم هذا الإصدار النشر بالصور أو الفيديو، ولا يعيد إرسال نتيجة غير مؤكدة تلقائيًا. يمكنك إلغاء الموعد ما دام لم تبدأ معالجته.</p>
  </section>;
}
