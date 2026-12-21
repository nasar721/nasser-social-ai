import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { supabase } from './supabase';

type MastodonFunctionError = { context?: { json?: () => Promise<any> } };

async function functionErrorCode(error: unknown, data: any): Promise<string> {
  if (typeof data?.error === 'string') return data.error;
  try {
    const context = (error as MastodonFunctionError | null)?.context;
    if (context && typeof context.json === 'function') {
      const detail = await context.json();
      if (typeof detail?.error === 'string') return detail.error;
    }
  } catch { /* The function gateway may return a non-JSON response. */ }
  return '';
}

type ActivityEvent = { id: string; kind: 'refresh' | 'notifications' | 'draft' | 'publish' | 'error' | 'connect' | 'disconnect'; label: string; at: string };

type Account = {
  id: string;
  display_name: string;
  external_account_id: string;
  connection_status: string;
  connected_at: string | null;
  acct?: string;
  avatar?: string | null;
  url?: string | null;
};

export default function MastodonPanel({ user }: { user: User | null }) {
  const [instance, setInstance] = useState('https://mastodon.social');
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('سجّل الدخول أولًا لعرض الحسابات المرتبطة.');
  const [posts, setPosts] = useState<Array<{id:string;content:string;created_at:string|null;url:string|null;replies_count:number;favourites_count:number;reblogs_count:number}>>([]);
  const [notifications, setNotifications] = useState<Array<{id:string;type:string;created_at:string|null;account:{acct:string;display_name:string};status:{content:string;url:string|null}|null}>>([]);
  const [draft, setDraft] = useState('');
  const [visibility, setVisibility] = useState<'unlisted' | 'private' | 'public' | 'direct'>('unlisted');
  const [lastPublished, setLastPublished] = useState<{ url: string | null; created_at: string | null } | null>(null);
  const publishGuard = useRef(false);
  const [activityStatus, setActivityStatus] = useState('');
  const [notificationsScopeMissing, setNotificationsScopeMissing] = useState(false);
  const [activityLog, setActivityLog] = useState<ActivityEvent[]>(() => {
    try {
      const stored = JSON.parse(localStorage.getItem('nasser-mastodon-activity-log') || '[]');
      return Array.isArray(stored) ? stored.filter((item: any) =>
        item && typeof item.id === 'string' && typeof item.label === 'string' &&
        typeof item.at === 'string' && ['refresh','notifications','draft','publish','error','connect','disconnect'].includes(item.kind)
      ).slice(0, 50) : [];
    } catch { return []; }
  });
  const activeAccount = accounts.find(a => a.connection_status === 'connected');
  const analytics = useMemo(() => {
    const totalReplies = posts.reduce((sum, post) => sum + Math.max(0, Number(post.replies_count) || 0), 0);
    const totalFavourites = posts.reduce((sum, post) => sum + Math.max(0, Number(post.favourites_count) || 0), 0);
    const totalReblogs = posts.reduce((sum, post) => sum + Math.max(0, Number(post.reblogs_count) || 0), 0);
    const topPost = [...posts].sort((a, b) =>
      (b.replies_count + b.favourites_count + b.reblogs_count) -
      (a.replies_count + a.favourites_count + a.reblogs_count)
    )[0];
    return { totalReplies, totalFavourites, totalReblogs, interactions: totalReplies + totalFavourites + totalReblogs, topPost };
  }, [posts]);

  useEffect(() => {
    try { localStorage.setItem('nasser-mastodon-activity-log', JSON.stringify(activityLog.slice(0, 50))); }
    catch { /* local activity history is optional */ }
  }, [activityLog]);

  function recordActivity(kind: ActivityEvent['kind'], label: string) {
    setActivityLog(current => [{
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      kind, label, at: new Date().toISOString(),
    }, ...current].slice(0, 50));
  }

  const refresh = useCallback(async () => {
    if (!user) {
      setAccounts([]);
      setStatus('سجّل الدخول أولًا لربط حساب Mastodon.');
      return;
    }
    setBusy(true);
    const { data, error } = await supabase.functions.invoke('mastodon-oauth', {
      body: { action: 'status' },
    });
    setBusy(false);
    if (error) {
      setStatus('تعذر جلب حالة الربط. تحقق من تسجيل الدخول ثم أعد المحاولة.');
      return;
    }
    const list = Array.isArray(data?.accounts) ? data.accounts as Account[] : [];
    const enriched = await Promise.all(list.map(async account => {
      const { data: profileData } = await supabase.functions.invoke('mastodon-oauth', {
        body: { action: 'profile', account_id: account.id },
      });
      const profile = profileData?.profile;
      return profile ? {
        ...account,
        display_name: profile.display_name || account.display_name,
        acct: profile.acct || profile.username || '',
        avatar: profile.avatar || profile.avatar_static || null,
        url: profile.url || null,
      } : account;
    }));
    setAccounts(enriched);
    setStatus(list.length ? 'تم العثور على حسابات مرتبطة.' : 'لا يوجد حساب Mastodon مرتبط حتى الآن.');
    recordActivity('refresh', 'تم تحديث حالة الاتصال وبيانات الحساب.');
  }, [user?.id]);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    try {
      setDraft(localStorage.getItem('nasser-mastodon-draft') || '');
      const savedVisibility = localStorage.getItem('nasser-mastodon-visibility');
      if (savedVisibility === 'unlisted' || savedVisibility === 'private' || savedVisibility === 'public' || savedVisibility === 'direct') setVisibility(savedVisibility);
    } catch { /* storage may be unavailable */ }
  }, []);

  async function loadActivity(kind: 'statuses' | 'notifications') {
    if (!activeAccount) return;
    setBusy(true);
    setActivityStatus('جارٍ تحميل البيانات...');
    const { data, error } = await supabase.functions.invoke('mastodon-oauth', {
      body: { action: kind, account_id: activeAccount.id },
    });
    setBusy(false);
    const errorCode = await functionErrorCode(error, data);
    if (error || errorCode) {
      if (kind === 'notifications' && errorCode === 'notification_scope_missing') {
        setNotificationsScopeMissing(true);
        setActivityStatus('تم اكتشاف أن إذن قراءة الإشعارات غير ممنوح. جدّد صلاحيات Mastodon لتفعيله.');
        return;
      }
      setActivityStatus('تعذر تحميل البيانات. تحقق من الاتصال ثم أعد المحاولة.');
      return;
    }
    if (kind === 'statuses') { setPosts(Array.isArray(data?.statuses) ? data.statuses : []); recordActivity('refresh', 'تم تحديث قائمة المنشورات.'); }
    else {
      recordActivity('notifications', 'تم تحديث الإشعارات.');
      setNotifications(Array.isArray(data?.notifications) ? data.notifications : []);
      setNotificationsScopeMissing(false);
    }
    setActivityStatus(kind === 'statuses' ? 'تم تحديث المنشورات.' : 'تم تحديث الإشعارات.');
  }

  async function loadDashboard() {
    if (!activeAccount) return;
    setBusy(true);
    setActivityStatus('جارٍ تحديث المنشورات والإشعارات...');
    const [statusesResult, notificationsResult] = await Promise.all([
      supabase.functions.invoke('mastodon-oauth', {
        body: { action: 'statuses', account_id: activeAccount.id },
      }),
      supabase.functions.invoke('mastodon-oauth', {
        body: { action: 'notifications', account_id: activeAccount.id },
      }),
    ]);
    setBusy(false);
    const notificationsErrorCode = await functionErrorCode(notificationsResult.error, notificationsResult.data);
    const statusesOk = !statusesResult.error && !statusesResult.data?.error;
    const notificationsOk = !notificationsResult.error && !notificationsErrorCode;
    if (statusesOk) setPosts(Array.isArray(statusesResult.data?.statuses) ? statusesResult.data.statuses : []);
    if (notificationsOk) {
      setNotifications(Array.isArray(notificationsResult.data?.notifications) ? notificationsResult.data.notifications : []);
      setNotificationsScopeMissing(false);
    } else if (notificationsErrorCode === 'notification_scope_missing') {
      setNotificationsScopeMissing(true);
    }
    if (!statusesOk && !notificationsOk) {
      recordActivity('error', 'تعذر تحديث المنشورات والإشعارات.');
      setActivityStatus('تعذر تحديث المنشورات والإشعارات. تحقق من الاتصال ثم أعد المحاولة.');
    } else if (notificationsResult.data?.error === 'notification_scope_missing') {
      setActivityStatus('تم تحديث المنشورات. لعرض الإشعارات، جدّد صلاحيات Mastodon ووافق على إذن قراءة الإشعارات.');
    } else if (!notificationsOk) {
      setActivityStatus('تم تحديث المنشورات، لكن تعذر تحميل الإشعارات حاليًا.');
    } else if (!statusesOk) {
      setActivityStatus('تم تحديث الإشعارات، لكن تعذر تحميل المنشورات حاليًا.');
    } else {
      recordActivity('refresh', 'تم تحديث المنشورات والإشعارات معًا.');
      setActivityStatus('تم تحديث المنشورات والإشعارات معًا.');
    }
  }

  useEffect(() => {
    if (activeAccount?.id) void loadDashboard();
  }, [activeAccount?.id]);

  function saveDraft() {
    try {
      localStorage.setItem('nasser-mastodon-draft', draft);
      localStorage.setItem('nasser-mastodon-visibility', visibility);
      recordActivity('draft', 'تم حفظ مسودة محليًا على هذا الجهاز.');
      setActivityStatus('تم حفظ المسودة ومستوى ظهورها على هذا الجهاز.');
    } catch {
      setActivityStatus('تعذر حفظ المسودة على هذا الجهاز.');
    }
  }

  async function publishDraft() {
    if (!activeAccount || !draft.trim() || busy || publishGuard.current) return;
    const text = draft.trim();
    const visibilityLabel = visibility === 'unlisted' ? 'غير مُدرج' : visibility === 'private' ? 'للمتابعين' : visibility === 'direct' ? 'مباشر للمذكورين' : 'عام';
    if (!window.confirm(`سيُنشر النص التالي على Mastodon بمستوى ظهور: ${visibilityLabel}.\n\n${text.slice(0, 500)}${text.length > 500 ? '…' : ''}\n\nهل تؤكد النشر؟`)) return;
    publishGuard.current = true;
    setBusy(true);
    setActivityStatus('جارٍ إرسال المنشور...');
    try {
      const { data, error } = await supabase.functions.invoke('mastodon-oauth', {
        body: { action: 'publish', account_id: activeAccount.id, status: text, visibility },
      });
      if (error || !data?.success) {
        setActivityStatus(error
          ? 'لم يصل تأكيد نهائي من الخادم. احتفظنا بالمسودة؛ افحص حسابك قبل إعادة المحاولة لتجنب تكرار المنشور.'
          : data?.error === 'invalid_status_text'
            ? 'النص فارغ أو يتجاوز الحد المسموح.'
            : 'لم يؤكد Mastodon نجاح النشر. احتفظنا بالمسودة؛ افحص حسابك قبل إعادة المحاولة.');
        return;
      }
      recordActivity('publish', 'أكد Mastodon نجاح نشر منشور.');
      setLastPublished({ url: typeof data.status?.url === 'string' ? data.status.url : null, created_at: data.status?.created_at ?? new Date().toISOString() });
      setDraft('');
      try { localStorage.removeItem('nasser-mastodon-draft'); } catch { /* ignore */ }
      setActivityStatus('أكد Mastodon نجاح النشر.');
      await loadActivity('statuses');
    } catch {
      setActivityStatus('انقطع الاتصال ولم تصل نتيجة مؤكدة. احتفظنا بالمسودة؛ افحص حسابك قبل إعادة المحاولة لتجنب التكرار.');
    } finally {
      setBusy(false);
      publishGuard.current = false;
    }
  }

  async function connect() {
    if (!user) {
      setStatus('سجّل الدخول إلى التطبيق أولًا.');
      return;
    }
    let normalized = instance.trim();
    if (!/^https:\/\//i.test(normalized)) normalized = 'https://' + normalized;
    try {
      const parsed = new URL(normalized);
      if (parsed.protocol !== 'https:' || parsed.pathname !== '/' || parsed.search || parsed.hash) {
        throw new Error('invalid');
      }
      normalized = parsed.origin;
    } catch {
      setStatus('أدخل عنوان خادم صحيحًا يبدأ بـ https://');
      return;
    }
    setBusy(true);
    const { data, error } = await supabase.functions.invoke('mastodon-oauth', {
      body: { action: 'start', instance_url: normalized },
    });
    setBusy(false);
    if (error || !data?.authorization_url) {
      setStatus('تعذر بدء التفويض. تحقق من إعدادات OAuth في الخادم.');
      return;
    }
    window.location.assign(data.authorization_url);
  }

  async function disconnect(accountId: string) {
    if (!window.confirm('هل تريد فصل حساب Mastodon هذا؟')) return;
    setBusy(true);
    const { error } = await supabase.functions.invoke('mastodon-oauth', {
      body: { action: 'disconnect', account_id: accountId },
    });
    setBusy(false);
    if (error) {
      setStatus('تعذر فصل الحساب. أعد المحاولة.');
      return;
    }
    recordActivity('disconnect', 'تم فصل حساب Mastodon.');
    setStatus('تم فصل الحساب.');
    await refresh();
  }

  return <section className="panel settings-panel" style={{ marginBottom: 18 }}>
    <h3>Mastodon</h3>
    <p>اربط حسابك بتفويض رسمي. لا تطلب هذه العملية كلمة مرور Mastodon داخل التطبيق.</p>
    <div className="settings-actions">
      <input type="url" value={instance} onChange={e => setInstance(e.target.value)} placeholder="https://mastodon.social" aria-label="عنوان خادم Mastodon" />
      <button className="primary" disabled={busy || !user} onClick={() => void connect()}>
        {busy ? 'جارٍ التنفيذ...' : activeAccount ? 'تجديد صلاحيات Mastodon' : 'ربط حساب Mastodon'}
      </button>
      <button className="outline" disabled={busy || !user} onClick={() => void refresh()}>تحديث الحالة</button>
    </div>
    <span className="status">{status}</span>
    {accounts.map(account => <div className="post-row" key={account.id}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        {account.avatar && <img src={account.avatar} alt="صورة حساب Mastodon" referrerPolicy="no-referrer" style={{ width: 48, height: 48, borderRadius: '50%', objectFit: 'cover' }} />}
        <div>
          <b>{account.display_name}</b>
          {account.acct && <p dir="ltr">@{account.acct}</p>}
          <p>{account.connection_status === 'connected' ? 'متصل' : 'غير متصل'}</p>
          {account.url && <a href={account.url} target="_blank" rel="noreferrer">عرض الملف الشخصي</a>}
        </div>
      </div>
      <button className="outline danger" disabled={busy} onClick={() => void disconnect(account.id)}>فصل الحساب</button>
    </div>)}
    {activeAccount && <div style={{ marginTop: 22, display: 'grid', gap: 14 }}>
      <h4>إدارة Mastodon</h4>
      <div className="settings-actions">
        <button className="primary" disabled={busy} onClick={() => void loadDashboard()}>تحديث الكل</button>
        <button className="outline" disabled={busy} onClick={() => void loadActivity('statuses')}>آخر المنشورات</button>
        <button className="outline" disabled={busy} onClick={() => void loadActivity('notifications')}>الإشعارات</button>
      </div>
      <p className="status" aria-live="polite">{activityStatus}</p>
      {notificationsScopeMissing && <div className="notice" role="status">
        <div><b>إذن الإشعارات غير متاح حاليًا</b><span>حسابك متصل، لكن إذن read:notifications غير موجود في التفويض الحالي. اضغط «تجديد صلاحيات Mastodon» وأكمل الموافقة في موقع Mastodon؛ لن يتم ذلك تلقائيًا.</span></div>
      </div>}
      <div>
        <h4>المنشورات الأخيرة</h4>
        {posts.length === 0 && <p className="muted">لا توجد منشورات لعرضها حاليًا، أو لم يتم تحميلها بعد.</p>}
        {posts.map(post => <article className="post-row" key={post.id} style={{ display:'block', marginBottom:8 }}>
          <p>{post.content || 'منشور بدون نص'}</p>
          <small>{post.created_at ? new Date(post.created_at).toLocaleString() : ''} · ردود {post.replies_count} · إعجابات {post.favourites_count} · إعادة نشر {post.reblogs_count}</small>
          {post.url && <p><a href={post.url} target="_blank" rel="noreferrer">فتح المنشور</a></p>}
        </article>)}
      </div>
      <div>
        <h4>الإشعارات الأخيرة</h4>
        {notifications.length === 0 && <p className="muted">لا توجد إشعارات لعرضها حاليًا، أو لم يتم تحميلها بعد.</p>}
        {notifications.map(note => <article className="post-row" key={note.id} style={{ display:'block', marginBottom:8 }}>
          <b>{note.account.display_name || note.account.acct}</b>
          <p>{note.type === 'follow' ? 'بدأ بمتابعتك' : note.type === 'favourite' ? 'أعجب بمنشورك' : note.type === 'reblog' ? 'أعاد نشر منشورك' : note.type === 'mention' ? 'أشار إليك' : note.type}</p>
          {note.status?.content && <p>{note.status.content}</p>}
          <small>{note.created_at ? new Date(note.created_at).toLocaleString() : ''}</small>
          {note.status?.url && <p><a href={note.status.url} target="_blank" rel="noreferrer">فتح المنشور</a></p>}
        </article>)}
      </div>
      <div>
        <h4>مسودة منشور</h4>
        <textarea value={draft} onChange={e => setDraft(e.target.value)} maxLength={5000} rows={4} placeholder="اكتب منشورك هنا... لن يُنشر تلقائيًا." style={{ width:'100%', boxSizing:'border-box' }} />
        <div className="settings-actions" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>مستوى الظهور
            <select value={visibility} onChange={e => setVisibility(e.target.value as typeof visibility)} disabled={busy} aria-label="مستوى ظهور منشور Mastodon">
              <option value="unlisted">غير مُدرج — لا يظهر في الاستكشاف العام</option>
              <option value="private">للمتابعين فقط</option>
              <option value="direct">مباشر للمذكورين</option>
              <option value="public">عام</option>
            </select>
          </label>
          <small>{draft.length}/5000 حرف</small>
        </div>
        <div className="settings-actions">
          <button className="outline" disabled={busy || !draft.trim()} onClick={saveDraft}>حفظ المسودة</button>
          <button className="primary" disabled={busy || !draft.trim()} onClick={() => void publishDraft()}>{busy ? 'جارٍ النشر...' : 'مراجعة ونشر بموافقتي'}</button>
        </div>
        {lastPublished && <div className="notice" role="status">
          <div><b>آخر عملية نشر مؤكدة</b><span>{lastPublished.created_at ? new Date(lastPublished.created_at).toLocaleString() : 'تم النشر'}</span>{lastPublished.url && <a href={lastPublished.url} target="_blank" rel="noreferrer">فتح المنشور في Mastodon</a>}</div>
        </div>}
      </div>
    </div>}
      <section className="panel" aria-label="تحليلات Mastodon" style={{ marginBottom: 14 }}>
        <div className="panel-head">
          <div><h4>تحليلات الحساب</h4><p>مؤشرات المنشورات العشرة الأخيرة التي جرى تحميلها فقط، وليست إحصاءات الحساب الكاملة.</p></div>
          <span className="tag">بيانات مباشرة</span>
        </div>
        <div className="stats" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(120px,1fr))', marginTop: 14, marginBottom: 10 }}>
          <div className="stat"><div className="stat-top">منشورات محمّلة</div><strong>{posts.length}</strong><small>ضمن آخر قائمة تم جلبها</small></div>
          <div className="stat"><div className="stat-top">الإعجابات</div><strong>{analytics.totalFavourites.toLocaleString('ar')}</strong><small>على المنشورات المحمّلة</small></div>
          <div className="stat"><div className="stat-top">إعادات النشر</div><strong>{analytics.totalReblogs.toLocaleString('ar')}</strong><small>على المنشورات المحمّلة</small></div>
          <div className="stat"><div className="stat-top">الردود</div><strong>{analytics.totalReplies.toLocaleString('ar')}</strong><small>على المنشورات المحمّلة</small></div>
          <div className="stat"><div className="stat-top">إجمالي التفاعلات</div><strong>{analytics.interactions.toLocaleString('ar')}</strong><small>مجموع المؤشرات الثلاثة</small></div>
        </div>
        {analytics.topPost && <div className="post-row">
          <b>الأعلى تفاعلًا ضمن القائمة</b>
          <p>{analytics.topPost.content || 'منشور بدون نص'}</p>
          <small>{(analytics.topPost.replies_count + analytics.topPost.favourites_count + analytics.topPost.reblogs_count).toLocaleString('ar')} تفاعل · لا يشمل بيانات خارج القائمة المحمّلة</small>
          {analytics.topPost.url && <p><a href={analytics.topPost.url} target="_blank" rel="noreferrer">فتح المنشور</a></p>}
        </div>}
      </section>
      <section className="panel" aria-label="سجل عمليات Mastodon" style={{ marginBottom: 14 }}>
        <div className="panel-head">
          <div><h4>سجل العمليات</h4><p>آخر 50 حدثًا على هذا الجهاز. لا يُحفظ نص المنشور أو رمز الدخول.</p></div>
          <button className="outline" disabled={!activityLog.length} onClick={() => {
            if (window.confirm('هل تريد مسح سجل العمليات المحلي؟')) setActivityLog([]);
          }}>مسح السجل</button>
        </div>
        {activityLog.length === 0
          ? <p className="muted" style={{ marginTop: 12 }}>لا توجد عمليات مسجلة بعد.</p>
          : activityLog.slice(0, 12).map(event => <div className="post-row" key={event.id}>
              <p>{event.label}</p>
              <small>{new Date(event.at).toLocaleString()}</small>
            </div>)}
      </section>
  </section>;
}
