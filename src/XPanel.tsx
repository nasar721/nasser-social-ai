import { useEffect, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';

type XAccount = {
  id: string;
  display_name: string;
  external_account_id: string;
  profile_image_url: string | null;
  connection_status: string;
  connected_at: string | null;
};

const DRAFT_KEY = 'nasser-x-draft';

export default function XPanel({ user }: { user: User | null }) {
  const [accounts, setAccounts] = useState<XAccount[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('سجّل الدخول إلى مساحة العمل لبدء ربط X.');
  const [lastPostUrl, setLastPostUrl] = useState('');
  const [autoSettings, setAutoSettings] = useState<any>(null);
  const [autoTime, setAutoTime] = useState('20:00');
  const [autoBusy, setAutoBusy] = useState(false);
  const publishGuard = useRef(false);
  const active = accounts.find(account => account.connection_status === 'connected');

  async function loadAutomation(accountId: string) {
    const { data, error } = await supabase.functions.invoke('x-oauth', {
      body: { action: 'automation_status', account_id: accountId },
    });
    if (error || data?.error) {
      setAutoSettings(null);
      return;
    }
    const settings = data?.automation ?? { enabled: false, schedule_time: '20:00:00', timezone: 'Asia/Aden' };
    setAutoSettings({ ...settings, latest: data?.latest ?? null });
    setAutoTime(String(settings.schedule_time ?? '20:00').slice(0, 5));
  }

  async function refresh() {
    if (!user) {
      setAccounts([]);
      setStatus('سجّل الدخول أولًا لربط حساب X.');
      return;
    }
    setBusy(true);
    const { data, error } = await supabase.functions.invoke('x-oauth', { body: { action: 'status' } });
    setBusy(false);
    if (error || data?.error) {
      setStatus('تعذر قراءة حالة X. تحقق من الجلسة وإعدادات الخدمة ثم أعد المحاولة.');
      return;
    }
    const list = Array.isArray(data?.accounts) ? data.accounts as XAccount[] : [];
    setAccounts(list);
    const connected = list.find(item => item.connection_status === 'connected');
    if (connected) await loadAutomation(connected.id);
    else setAutoSettings(null);
    setStatus(list.some(item => item.connection_status === 'connected')
      ? 'تم العثور على حساب X مرتبط.'
      : 'لا يوجد حساب X مرتبط حتى الآن.');
  }

  useEffect(() => {
    try { setDraft(localStorage.getItem(DRAFT_KEY) || ''); } catch { /* storage may be unavailable */ }
  }, []);
  useEffect(() => { void refresh(); }, [user?.id]);

  async function connect() {
    if (!user) return;
    setBusy(true);
    setStatus('جارٍ تجهيز تفويض X الآمن...');
    const { data, error } = await supabase.functions.invoke('x-oauth', { body: { action: 'start' } });
    setBusy(false);
    if (error || !data?.authorization_url) {
      const code = data?.error;
      const missing = Array.isArray(data?.missing) ? data.missing.join('، ') : '';
      setStatus(code === 'x_oauth_not_configured'
        ? `إعداد X غير مكتمل في Supabase: ${missing || 'تحقق من X_CLIENT_ID وX_CLIENT_SECRET'}.`
        : code === 'server_not_configured'
          ? 'إعداد خادم Supabase غير مكتمل. يلزم فحص إعداد الخدمة.'
          : 'تعذر بدء التفويض. أعد المحاولة بعد تحديث الصفحة، وإذا تكرر الخطأ أرسل نص رسالة الخطأ الظاهر دون أي مفاتيح.');
      return;
    }
    if (Capacitor.isNativePlatform()) {
      try {
        await Browser.open({ url: data.authorization_url });
      } catch {
        setStatus('تعذر فتح نافذة تفويض X الآمنة. أعد المحاولة.');
      }
    } else {
      window.location.assign(data.authorization_url);
    }
  }

  function saveDraft() {
    try {
      localStorage.setItem(DRAFT_KEY, draft);
      setStatus('حُفظت مسودة X على هذا الجهاز فقط.');
    } catch {
      setStatus('تعذر حفظ المسودة في تخزين المتصفح.');
    }
  }

  async function publish() {
    if (!active || !draft.trim() || busy || publishGuard.current) return;
    publishGuard.current = true;
    const text = draft.trim();
    const containsUrl = /https?:\/\//i.test(text);
    const confirmed = window.confirm(
      `سيُنشر هذا النص علنًا على X باسم الحساب المرتبط. قد تُحتسب تكلفة API على الطلب، وقد تكون أعلى إذا احتوى المنشور على رابط.${containsUrl ? '\n\nلاحظ: يحتوي النص على رابط.' : ''}\n\nهل تؤكد النشر الآن؟`
    );
    if (!confirmed) { publishGuard.current = false; return; }
    setBusy(true);
    setStatus('جارٍ إرسال المنشور إلى X...');
    let data: any;
    let error: any;
    try {
      ({ data, error } = await supabase.functions.invoke('x-oauth', {
        body: { action: 'publish', account_id: active.id, text },
      }));
    } catch {
      setBusy(false);
      publishGuard.current = false;
      setStatus('انقطع الاتصال قبل وصول نتيجة النشر. تحقّق من حسابك ومنشوراتك على X قبل إعادة المحاولة لتجنب التكرار.');
      return;
    }
    setBusy(false);
    publishGuard.current = false;
    if (error || !data?.success) {
      setStatus(data?.error === 'token_expired'
        ? 'انتهت صلاحية التفويض. أعد ربط الحساب قبل المحاولة مجددًا.'
        : 'لم يصل تأكيد نهائي من X. تحقّق من حسابك ومنشوراتك أولًا قبل إعادة المحاولة لتجنب تكرار المنشور.');
      return;
    }
    setLastPostUrl(typeof data.url === 'string' ? data.url : '');
    setDraft('');
    try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
    setStatus('أفادت X بنجاح إنشاء المنشور.');
  }


  async function enableAutomation() {
    if (!active || autoBusy) return;
    const accepted = window.confirm(
      `أوافق على تفعيل النشر التلقائي على حساب X المرتبط (${active.display_name}) فقط: منشور أذكار واحد يوميًا، بصياغة مختصرة مناسبة لـ X مع الحفاظ على نص الذكر كما هو، عند الساعة ${autoTime} بتوقيت عدن. سيتوقف تلقائيًا عند وجود خطأ أو نتيجة نشر غير مؤكدة. لا يشمل ذلك Facebook أو Mastodon أو الردود أو الإعجابات أو المتابعات.\n\nهل توافق صراحةً على هذا النشر التلقائي؟`
    );
    if (!accepted) return;
    setAutoBusy(true);
    const { data, error } = await supabase.functions.invoke('x-oauth', {
      body: { action: 'automation_enable', account_id: active.id, schedule_time: autoTime },
    });
    setAutoBusy(false);
    if (error || !data?.success) {
      setStatus(data?.error === 'required_scopes_missing'
        ? 'صلاحيات X المطلوبة غير مكتملة. أعد ربط الحساب بالصلاحيات الرسمية.'
        : 'تعذر تفعيل النشر التلقائي. لم يتم تشغيله.');
      return;
    }
    await loadAutomation(active.id);
    setStatus('تم تسجيل موافقتك وتفعيل إعداد النشر اليومي الآمن على X.');
  }

  async function pauseAutomation() {
    if (!active || autoBusy) return;
    setAutoBusy(true);
    const { data, error } = await supabase.functions.invoke('x-oauth', {
      body: { action: 'automation_pause', account_id: active.id },
    });
    setAutoBusy(false);
    if (error || !data?.success) {
      setStatus('تعذر إيقاف النشر التلقائي. أعد المحاولة.');
      return;
    }
    await loadAutomation(active.id);
    setStatus('تم إيقاف النشر التلقائي على X.');
  }

  async function disconnect(accountId: string) {
    if (!window.confirm('سيُحذف اتصال X المحفوظ من التطبيق. هل تريد المتابعة؟')) return;
    setBusy(true);
    const { data, error } = await supabase.functions.invoke('x-oauth', {
      body: { action: 'disconnect', account_id: accountId },
    });
    setBusy(false);
    if (error || !data?.success) {
      setStatus('تعذر فصل حساب X. أعد المحاولة.');
      return;
    }
    setStatus('تم حذف بيانات الاتصال من التطبيق. قد تحتاج إلى إلغاء التفويض من إعدادات X أيضًا.');
    await refresh();
  }

  return <section className="panel settings-panel x-panel" style={{ marginBottom: 18 }}>
    <div className="x-panel-heading">
      <div><h3>X · تويتر سابقًا</h3><p>ربط رسمي عبر OAuth 2.0 + PKCE. لا نطلب كلمة مرور X أو رموز الدخول داخل الواجهة.</p></div>
      <span className="status">{active ? 'متصل' : 'غير مرتبط'}</span>
    </div>
    <div className="settings-actions">
      <button className="primary" disabled={busy || !user} onClick={() => void connect()}>{busy ? 'جارٍ التنفيذ...' : active ? 'إعادة ربط الحساب' : 'ربط حساب X'}</button>
      <button className="outline" disabled={busy || !user} onClick={() => void refresh()}>تحديث الحالة</button>
    </div>
    <p className="status x-status" aria-live="polite">{status}</p>
    {accounts.map(account => <div className="post-row x-account" key={account.id}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
        {account.profile_image_url
          ? <img src={account.profile_image_url} alt="صورة حساب X" referrerPolicy="no-referrer" loading="lazy" onError={event => { event.currentTarget.style.display = "none"; }} style={{ width: 52, height: 52, borderRadius: "50%", objectFit: "cover", border: "2px solid var(--border, #ddd)", flexShrink: 0 }} />
          : <span aria-label="لا توجد صورة" style={{ width: 52, height: 52, borderRadius: "50%", display: "grid", placeItems: "center", background: "var(--surface, #eee)", fontWeight: 700, flexShrink: 0 }}>X</span>}
        <div><b>{account.display_name}</b><small dir="ltr">ID: {account.external_account_id}</small><small>{account.connection_status === 'connected' ? 'متصل' : 'غير متصل'}</small></div>
      </div>
      <button className="outline danger" disabled={busy} onClick={() => void disconnect(account.id)}>فصل الحساب</button>
    </div>)}
    {active && <div className="x-composer">
      <h4>منشور جديد على X</h4>
      <textarea value={draft} onChange={event => setDraft(event.target.value)} rows={5} maxLength={1000} placeholder="اكتب نص المنشور هنا..." />
      <div className="x-compose-footer"><small>{Array.from(draft).length} حرفًا · الحد الإرشادي الشائع 280 حرفًا، وقد يختلف احتساب الروابط والرموز.</small><div className="settings-actions"><button className="outline" disabled={busy || !draft.trim()} onClick={saveDraft}>حفظ كمسودة</button><button className="primary" disabled={busy || !draft.trim()} onClick={() => void publish()}>مراجعة ثم نشر</button></div></div>
      {lastPostUrl && <p><a href={lastPostUrl} target="_blank" rel="noreferrer">فتح المنشور المنشور على X</a></p>}
    </div>}
    {active && <div className="panel x-auto-panel" style={{ marginTop: 18, padding: 16, border: '1px solid var(--border, #ddd)', borderRadius: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div><h4 style={{ margin: 0 }}>النشر التلقائي الآمن للأذكار</h4><small>حساب X هذا فقط · منشور واحد يوميًا · توقيت عدن</small></div>
        <span className="status">{autoSettings?.enabled ? 'مفعّل' : 'متوقف'}</span>
      </div>
      <p style={{ margin: '10px 0' }}>يحافظ النظام على نص الذكر الأصلي، ويضيف عنوانًا قصيرًا فقط. لا ينشر ردودًا أو إعجابات أو متابعات، ولا يعيد المحاولة تلقائيًا إذا كانت نتيجة النشر غير مؤكدة.</p>
      <div className="settings-actions" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>موعد النشر اليومي
          <input type="time" value={autoTime} onChange={event => setAutoTime(event.target.value)} disabled={autoSettings?.enabled || autoBusy} />
        </label>
        {autoSettings?.enabled
          ? <button className="outline danger" disabled={autoBusy} onClick={() => void pauseAutomation()}>{autoBusy ? 'جارٍ التنفيذ...' : 'إيقاف النشر التلقائي فورًا'}</button>
          : <button className="primary" disabled={autoBusy || !active} onClick={() => void enableAutomation()}>{autoBusy ? 'جارٍ التفعيل...' : 'أوافق على تفعيل النشر اليومي'}</button>}
      </div>
      {autoSettings?.paused_reason && <small className="status">سبب الإيقاف السابق: {autoSettings.paused_reason}</small>}
      {autoSettings?.latest && <small style={{ display: 'block', marginTop: 8 }}>آخر حالة: {autoSettings.latest.status === 'published' ? 'نُشر بنجاح' : autoSettings.latest.status === 'ambiguous' ? 'نتيجة غير مؤكدة — لن يُعاد الإرسال تلقائيًا' : autoSettings.latest.status === 'failed' ? 'تعثر النشر' : autoSettings.latest.status}</small>}
      <small style={{ display: 'block', marginTop: 8 }}>بموافقتك الصريحة، تسمح للنظام بالنشر آليًا مرة واحدة يوميًا على هذا الحساب. يمكنك إيقافه من هنا في أي وقت. قد تفرض X رسوم API بحسب خطة التطبيق.</small>
    </div>}
    <div className="x-safety-note"><b>النشر الآمن</b><span>النشر اليدوي يبقى متاحًا. لا تُنفّذ قراءات أو تحليلات مدفوعة تلقائيًا. لا يتغير إعداد Facebook أو Mastodon عند تفعيل هذا الخيار.</span></div>
  </section>;
}
