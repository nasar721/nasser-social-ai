import { useCallback, useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { CheckCircle2, Facebook, RefreshCw, ShieldCheck, Link2, Send, Eye } from 'lucide-react';
import { supabase } from './supabase';
import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import { getAuthRedirectUrl } from './authRedirect';

const META_SCOPES = [
  'public_profile',
  'email',
  'pages_show_list',
  'pages_read_engagement',
  'pages_manage_posts',
  'read_insights',
].join(',');

type ConnectedTarget = { id: string; display_name: string; external_account_id: string };
type AdkarPreview = { preview_id: string; expires_at: string; content: string; category: string; targets: { id: string; name: string }[] };

type FacebookPage = {
  id: string;
  name: string;
  category?: string | null;
  tasks: string[];
  can_create_content: boolean;
};

export default function FacebookPanel({ user }: { user: User | null }) {
  const [busy, setBusy] = useState(false);
  const [linked, setLinked] = useState(false);
  const [pages, setPages] = useState<FacebookPage[]>([]);
  const [selectedPageId, setSelectedPageId] = useState<string | null>(null);
  const [status, setStatus] = useState('لم يتم ربط هوية Facebook بعد.');
  const [targets, setTargets] = useState<ConnectedTarget[]>([]);
  const [targetIds, setTargetIds] = useState<string[]>([]);
  const [adkarPreview, setAdkarPreview] = useState<AdkarPreview | null>(null);
  const [adkarBusy, setAdkarBusy] = useState(false);
  const [adkarStatus, setAdkarStatus] = useState('');

  const loadTargets = useCallback(async () => {
    if (!user) { setTargets([]); setTargetIds([]); return; }
    const { data, error } = await supabase.from('social_accounts')
      .select('id,display_name,external_account_id')
      .eq('provider', 'meta').eq('account_kind', 'page').eq('connection_status', 'connected');
    if (error || !data) return;
    const connected = data.filter((item): item is ConnectedTarget =>
      typeof item.id === 'string' && typeof item.display_name === 'string' && typeof item.external_account_id === 'string'
    );
    setTargets(connected);
    setTargetIds(current => current.length ? current.filter(id => connected.some(item => item.id === id)).slice(0, 2) : connected.filter(item => ['واحة العشاق', 'شباب مـخـــــلاف رازح'].includes(item.display_name)).map(item => item.id).slice(0, 2));
  }, [user?.id]);

  const refresh = useCallback(async () => {
    if (!user) {
      setLinked(false);
      setPages([]);
      setTargets([]);
      setTargetIds([]);
      setStatus('سجّل الدخول إلى NASSER SOCIAL AI أولًا.');
      return;
    }
    setBusy(true);
    const { data, error } = await supabase.auth.getUserIdentities();
    setBusy(false);
    if (error) {
      setStatus('تعذر التحقق من هوية Facebook المرتبطة.');
      return;
    }
    const facebookIdentity = data.identities?.some(identity => identity.provider === 'facebook') ?? false;
    setLinked(facebookIdentity);
    setStatus(facebookIdentity
      ? 'تم ربط هوية Facebook. اعرض الصفحات لإكمال الربط.'
      : 'هوية Facebook غير مرتبطة حتى الآن.');
    if (facebookIdentity) await loadTargets();
  }, [user?.id, loadTargets]);

  useEffect(() => { void refresh(); }, [refresh]);

  async function connect() {
    if (!user) {
      setStatus('سجّل الدخول إلى التطبيق أولًا.');
      return;
    }
    setBusy(true);
    setStatus('جارٍ تحويلك إلى Facebook لتجديد الموافقة على صلاحيات الصفحات...');
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'facebook',
      options: {
        scopes: META_SCOPES,
        redirectTo: getAuthRedirectUrl(),
        queryParams: { auth_type: 'rerequest' },
        skipBrowserRedirect: Capacitor.isNativePlatform(),
      },
    });
    if (!error && Capacitor.isNativePlatform() && data.url) {
      try {
        await Browser.open({ url: data.url });
      } catch {
        setBusy(false);
        setStatus('تعذر فتح نافذة Facebook الآمنة. أعد المحاولة.');
        return;
      }
    } else if (!error && !Capacitor.isNativePlatform() && data.url) {
      window.location.assign(data.url);
    }
    setBusy(false);
    if (error) {
      setStatus(error.message.toLowerCase().includes('manual')
        ? 'يتطلب هذا المسار تفعيل ربط الهويات يدويًا في إعدادات Auth داخل Supabase.'
        : 'تعذر بدء ربط Facebook. تحقق من تفعيل مزوّد Facebook وإعدادات التطبيق في Meta وSupabase.');
    }
  }

  async function listPages() {
    setBusy(true);
    setStatus('جارٍ جلب الصفحات المسموح للتطبيق بإدارتها...');
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    const providerToken = sessionData.session?.provider_token;
    if (sessionError || !providerToken) {
      setBusy(false);
      setStatus('لم نعثر على رمز Facebook في الجلسة الحالية. أعد ربط Facebook ووافق على صلاحيات الصفحات.');
      return;
    }
    const { data, error } = await supabase.functions.invoke('meta-pages', {
      body: { action: 'list_pages', user_access_token: providerToken },
    });
    setBusy(false);
    if (error || data?.error) {
      setStatus(data?.message || 'تعذر جلب الصفحات. تحقق من صلاحيات Meta ثم أعد المحاولة.');
      return;
    }
    setPages(Array.isArray(data?.pages) ? data.pages : []);
    setSelectedPageId(null);
    setStatus(data?.pages?.length
      ? `تم العثور على ${data.pages.length} صفحة. اختر الصفحة التي تريد ربطها.`
      : 'لم يعثر Facebook على صفحات متاحة لهذا الحساب.');
  }

  async function selectPage(page: FacebookPage) {
    if (!page.can_create_content) {
      setStatus('هذه الصفحة لا تمنح التطبيق مهمة إنشاء المحتوى. امنح صلاحية إدارة المحتوى للصفحة من إعدادات Meta ثم أعد جلب الصفحات.');
      return;
    }
    setBusy(true);
    setStatus('جارٍ تأكيد صلاحية الصفحة وحفظ الاتصال على الخادم...');
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    const providerToken = sessionData.session?.provider_token;
    if (sessionError || !providerToken) {
      setBusy(false);
      setStatus('انتهت صلاحية جلسة Facebook. أعد ربط الهوية ثم حاول مجددًا.');
      return;
    }
    const { data, error } = await supabase.functions.invoke('meta-pages', {
      body: { action: 'select_page', user_access_token: providerToken, page_id: page.id },
    });
    setBusy(false);
    if (error || data?.error) {
      setStatus(data?.message || 'تعذر إكمال ربط الصفحة. لم يتم تفعيل النشر.');
      return;
    }
    setSelectedPageId(page.id);
    await loadTargets();
    setStatus(`تم ربط صفحة «${page.name}» وحفظ بياناتها على الخادم. النشر يتطلب معاينة وموافقة منفصلة.`);
  }

  async function makeAdkarPreview() {
    if (!targetIds.length) { setAdkarStatus('اربط صفحة واحدة على الأقل وحددها أولًا.'); return; }
    setAdkarBusy(true); setAdkarStatus('جارٍ تجهيز معاينة من مستودع الأذكار...'); setAdkarPreview(null);
    const { data, error } = await supabase.functions.invoke('facebook-adkar', { body: { action: 'preview', page_ids: targetIds } });
    setAdkarBusy(false);
    if (error || data?.error) { setAdkarStatus(data?.error || 'تعذر تجهيز المعاينة.'); return; }
    setAdkarPreview(data as AdkarPreview);
    setAdkarStatus('هذه معاينة فقط؛ لم يُنشر أي شيء.');
  }

  async function publishAdkarPreview() {
    if (!adkarPreview) return;
    const names = adkarPreview.targets.map(target => target.name).join('، ');
    if (!window.confirm(`سيتم نشر هذا الذكر على: ${names}. هل توافق على النشر الآن؟`)) return;
    setAdkarBusy(true); setAdkarStatus('جارٍ إرسال المنشور إلى الصفحات المحددة...');
    const { data, error } = await supabase.functions.invoke('facebook-adkar', { body: { action: 'publish', preview_id: adkarPreview.preview_id } });
    setAdkarBusy(false);
    if (error || data?.error) { setAdkarStatus(data?.error || 'تعذر إكمال النشر.'); return; }
    const done = Array.isArray(data?.results) ? data.results.filter((item: { status: string }) => item.status === 'published').length : 0;
    setAdkarStatus(`اكتملت المحاولة: تم النشر بنجاح على ${done} من ${adkarPreview.targets.length} صفحة. راجع حالة كل صفحة أدناه.`);
    setAdkarPreview(null);
  }

  return <section className="panel settings-panel" style={{ marginBottom: 18 }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      <Facebook size={24} />
      <div>
        <h3 style={{ margin: 0 }}>Facebook Pages</h3>
        <p style={{ margin: '4px 0 0' }}>ربط رسمي بصفحات Facebook مع صلاحيات النشر وقراءة التحليلات.</p>
      </div>
    </div>
    <div className="settings-actions" style={{ marginTop: 14 }}>
      <button className="primary" disabled={busy || !user} onClick={() => void connect()}>
        {busy ? 'جارٍ التنفيذ...' : linked ? 'تجديد صلاحيات Facebook' : 'ربط Facebook'}
      </button>
      <button className="outline" disabled={busy || !user || !linked} onClick={() => void listPages()}>
        <RefreshCw size={15} /> عرض صفحاتي
      </button>
      <button className="outline" disabled={busy || !user} onClick={() => void refresh()}>
        تحديث الحالة
      </button>
    </div>
    <div className="notice" style={{ marginTop: 12 }}>
      {linked ? <CheckCircle2 size={18} /> : <ShieldCheck size={18} />}
      <div><b>{linked ? 'مصادقة الهوية مكتملة' : 'مصادقة آمنة'}</b><span>{status}</span></div>
    </div>
    {pages.length > 0 && <div style={{ marginTop: 14 }}>
      <h4 style={{ margin: '0 0 10px' }}>الصفحات المتاحة</h4>
      <div style={{ display: 'grid', gap: 9 }}>
        {pages.map(page => <div key={page.id} className="notice" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ minWidth: 0 }}>
            <b>{page.name}</b>
            <span>{page.category || 'صفحة Facebook'} · {page.can_create_content ? 'يمكن إنشاء المحتوى' : 'صلاحية إنشاء المحتوى غير متاحة'}</span>
          </div>
          <button className={selectedPageId === page.id ? 'outline' : 'primary'} disabled={busy || selectedPageId === page.id || !page.can_create_content} onClick={() => void selectPage(page)}>
            {selectedPageId === page.id ? <><CheckCircle2 size={15} /> مرتبطة</> : <><Link2 size={15} /> ربط الصفحة</>}
          </button>
        </div>)}
      </div>
    </div>}
    {targets.length > 0 && <div style={{ marginTop: 18, borderTop: '1px solid var(--border, #ddd)', paddingTop: 14 }}>
      <h4 style={{ margin: '0 0 8px' }}>وجهات نشر الأذكار</h4>
      <p className="muted">حدد الصفحات التي تريد أن تظهر في المعاينة. لن يبدأ النشر إلا بعد موافقتك الصريحة.</p>
      <div style={{ display: 'grid', gap: 8 }}>
        {targets.map(target => <label key={target.id} style={{ display: 'flex', gap: 9, alignItems: 'center' }}>
          <input type="checkbox" checked={targetIds.includes(target.id)} onChange={event => { if (event.target.checked && targetIds.length >= 2) { setAdkarStatus('يمكن تحديد صفحتين فقط للمعاينة الواحدة. ألغِ تحديد إحدى الصفحتين أولًا.'); return; } setTargetIds(current => event.target.checked ? [...current, target.id] : current.filter(id => id !== target.id)); setAdkarStatus(''); }} />
          <span>{target.display_name}</span>
        </label>)}
      </div>
      <button className="outline" style={{ marginTop: 12 }} disabled={adkarBusy || targetIds.length === 0} onClick={() => void makeAdkarPreview()}>
        <Eye size={15} /> {adkarBusy ? 'جارٍ التجهيز...' : 'معاينة ذكر من المستودع'}
      </button>
      {adkarStatus && <div className="notice" style={{ marginTop: 10 }}><ShieldCheck size={17}/><div><span>{adkarStatus}</span></div></div>}
      {adkarPreview && <div className="notice" style={{ marginTop: 10, display: 'block' }}>
        <b>الفئة: {adkarPreview.category}</b>
        <p style={{ whiteSpace: 'pre-wrap', lineHeight: 1.9 }}>{adkarPreview.content}</p>
        <small>سينشر على: {adkarPreview.targets.map(target => target.name).join('، ')}</small>
        <div style={{ marginTop: 10 }}>
          <button className="primary" disabled={adkarBusy} onClick={() => void publishAdkarPreview()}><Send size={15}/> موافقة ونشر الآن</button>
          <button className="outline" disabled={adkarBusy} onClick={() => { setAdkarPreview(null); setAdkarStatus('تم إلغاء المعاينة دون نشر.'); }}>إلغاء</button>
        </div>
      </div>}
    </div>}
    <p className="muted" style={{ marginTop: 10 }}>
      رمز الصفحة لا يُرسل إلى المتصفح؛ يعيد الخادم التحقق من الصفحة ويحفظ الرمز في جدول محمي لا تملك واجهة المستخدم صلاحية قراءته. لن يتم نشر أي محتوى تلقائيًا.
    </p>
  </section>;
}
