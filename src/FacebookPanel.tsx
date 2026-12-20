import { useCallback, useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { CheckCircle2, Facebook, RefreshCw, ShieldCheck, Link2 } from 'lucide-react';
import { supabase } from './supabase';

const META_SCOPES = [
  'public_profile',
  'email',
  'pages_show_list',
  'pages_read_engagement',
  'pages_manage_posts',
].join(',');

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

  const refresh = useCallback(async () => {
    if (!user) {
      setLinked(false);
      setPages([]);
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
  }, [user?.id]);

  useEffect(() => { void refresh(); }, [refresh]);

  async function connect() {
    if (!user) {
      setStatus('سجّل الدخول إلى التطبيق أولًا.');
      return;
    }
    setBusy(true);
    setStatus('جارٍ تحويلك إلى Facebook لتجديد الموافقة على صلاحيات الصفحات...');
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'facebook',
      options: {
        scopes: META_SCOPES,
        redirectTo: `${window.location.origin}/`,
        queryParams: { auth_type: 'rerequest' },
      },
    });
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
    const { data, error } = await supabase.functions.invoke('hyper-function', {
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
    const { data, error } = await supabase.functions.invoke('hyper-function', {
      body: { action: 'select_page', user_access_token: providerToken, page_id: page.id },
    });
    setBusy(false);
    if (error || data?.error) {
      setStatus(data?.message || 'تعذر إكمال ربط الصفحة. لم يتم تفعيل النشر.');
      return;
    }
    setSelectedPageId(page.id);
    setStatus(`تم ربط صفحة «${page.name}» وحفظ بياناتها على الخادم. النشر ما زال غير مفعّل.`);
  }

  return <section className="panel settings-panel" style={{ marginBottom: 18 }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      <Facebook size={24} />
      <div>
        <h3 style={{ margin: 0 }}>Facebook Pages</h3>
        <p style={{ margin: '4px 0 0' }}>ربط رسمي بهوية Facebook واختيار الصفحة المصرح بإدارتها.</p>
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
    <p className="muted" style={{ marginTop: 10 }}>
      رمز الصفحة لا يُرسل إلى المتصفح؛ يعيد الخادم التحقق من الصفحة ويحفظ الرمز في جدول محمي لا تملك واجهة المستخدم صلاحية قراءته. لن يتم نشر أي محتوى تلقائيًا.
    </p>
  </section>;
}
