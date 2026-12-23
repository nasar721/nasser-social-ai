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
  const [accountId, setAccountId] = useState("");
  const [content, setContent] = useState("");
  const [scheduledAt, setScheduledAt] = useState(() => localInputValue(new Date(Date.now() + 15 * 60000)));
  const [visibility, setVisibility] = useState<"unlisted" | "public">("unlisted");
  const [busy, setBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiNotice, setAiNotice] = useState("");
  const [aiAvailability, setAiAvailability] = useState<"checking" | "ready" | "missing" | "unavailable">("checking");
  const [notice, setNotice] = useState("اختر حسابًا مرتبطًا، ثم راجع النص والموعد قبل الجدولة.");
  const activeAccount = accounts.find(account => account.id === accountId);
  const accountNames = useMemo(() => new Map(accounts.map(account => [account.id, account.display_name])), [accounts]);

  const refresh = useCallback(async () => {
    if (!user) {
      setAccounts([]);
      setPosts([]);
      return;
    }
    const [accountResult, queueResult, aiHealthResult] = await Promise.all([
      supabase.from("social_accounts")
        .select("id,provider,display_name,account_kind,connection_status")
        .eq("user_id", user.id).eq("connection_status", "connected")
        .in("provider", ["x", "mastodon", "meta"]).order("created_at", { ascending: false }),
      supabase.functions.invoke("social-scheduler", { body: { action: "list" } }),
      supabase.functions.invoke("content-assistant", { body: { task: "health" } }),
    ]);
    setAiAvailability(aiHealthResult.error || aiHealthResult.data?.ok !== true
      ? "unavailable"
      : aiHealthResult.data?.configured?.openai === true ? "ready" : "missing");
    if (accountResult.error) setNotice("تعذر تحميل الحسابات المرتبطة. تحقق من تسجيل الدخول.");
    else {
      const list = (accountResult.data ?? []) as SocialAccount[];
      setAccounts(list);
      setAccountId(current => list.some(item => item.id === current) ? current : list[0]?.id ?? "");
    }
    if (queueResult.error || queueResult.data?.error) {
      setPosts([]);
      setNotice("خدمة الجدولة لم تُنشر أو لم تُجهّز بعد. لن يتم إرسال أي منشور.");
    } else {
      setPosts(Array.isArray(queueResult.data?.posts) ? queueResult.data.posts : []);
    }
  }, [user?.id]);

  useEffect(() => { void refresh(); }, [refresh]);

  async function runAiTask(task: "improve" | "ideas" | "hooks" | "proofread" | "shorten", label: string) {
    if (!user || !content.trim() || busy || aiBusy) {
      if (!content.trim()) setAiNotice("اكتب فكرة أو مسودة أولًا.");
      return;
    }
    if (content.trim().length > 6000) {
      setAiNotice("اختصر النص إلى 6000 حرف أو أقل قبل إرساله إلى المساعد.");
      return;
    }
    if (aiAvailability === "missing") {
      setAiNotice("مفتاح مزود الذكاء الاصطناعي غير مضبوط على الخادم؛ لم يُرسل أي منشور.");
      return;
    }
    setAiBusy(true);
    setAiNotice(`جارٍ تنفيذ: ${label}... لن يتم نشر أي شيء تلقائيًا.`);
    try {
      const { data, error } = await supabase.functions.invoke("content-assistant", {
        body: { task, content: content.trim(), audience: "الجمهور العام", tone: "عربي واضح وجذاب ومحترم" },
      });
      if (error || typeof data?.result !== "string" || !data.result.trim()) {
        const messages: Record<string, string> = {
          openai_key_missing: "مساعد الذكاء الاصطناعي غير مكتمل الإعداد على الخادم.",
          openai_key_invalid: "مفتاح مزود الذكاء الاصطناعي غير صالح.",
          openai_rate_limited: "وصل المساعد إلى حد الطلبات مؤقتًا؛ حاول لاحقًا.",
        };
        setAiNotice(messages[data?.error] ?? "تعذر تنفيذ المهمة. تحقق من الاتصال ثم حاول مرة أخرى.");
        return;
      }
      setContent(data.result.trim());
      setAiNotice(`اكتمل ${label}. راجع الناتج وصحته قبل تأكيد الجدولة.`);
    } catch {
      setAiNotice("تعذر الاتصال بمساعد المحتوى. لم يُرسل أي منشور.");
    } finally {
      setAiBusy(false);
    }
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
        <label>فكرة المنشور أو نصه
          <textarea value={content} onChange={event => { setContent(event.target.value); setAiNotice(""); }} rows={5} maxLength={60000} placeholder="اكتب فكرة المنشور أو مسودته..." disabled={busy || aiBusy}/>
        </label>
        <div className="settings-actions">
          <button className="outline" disabled={busy || aiBusy || !user || !content.trim() || aiAvailability !== "ready"} onClick={() => void runAiTask("improve", "تحسين الصياغة")}>تحسين الصياغة</button>
          <button className="outline" disabled={busy || aiBusy || !user || !content.trim() || aiAvailability !== "ready"} onClick={() => void runAiTask("ideas", "اقتراح زوايا")}>اقتراح زوايا</button>
          <button className="outline" disabled={busy || aiBusy || !user || !content.trim() || aiAvailability !== "ready"} onClick={() => void runAiTask("hooks", "العناوين الافتتاحية")}>اقتراح عناوين</button>
          <button className="outline" disabled={busy || aiBusy || !user || !content.trim() || aiAvailability !== "ready"} onClick={() => void runAiTask("proofread", "التدقيق اللغوي")}>تدقيق لغوي</button>
          <button className="outline" disabled={busy || aiBusy || !user || !content.trim() || aiAvailability !== "ready"} onClick={() => void runAiTask("shorten", "الاختصار")}>اختصار</button>
          <span className="status" aria-live="polite">{aiBusy ? "المساعد يعمل..." : aiAvailability === "checking" ? "يفحص اتصال الذكاء الاصطناعي..." : aiAvailability === "ready" ? "مساعد الذكاء الاصطناعي جاهز" : aiAvailability === "missing" ? "مفتاح الذكاء الاصطناعي غير مضبوط" : "تعذر التحقق من خدمة الذكاء الاصطناعي"}</span>
        </div>
        {aiNotice && <p className="status" aria-live="polite">{aiNotice}</p>}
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
