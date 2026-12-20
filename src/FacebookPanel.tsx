import { useCallback, useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { CheckCircle2, Facebook, RefreshCw, ShieldCheck } from 'lucide-react';
import { supabase } from './supabase';

const META_SCOPES = [
  'public_profile',
  'email',
  'pages_show_list',
  'pages_read_engagement',
  'pages_manage_posts',
].join(',');

export default function FacebookPanel({ user }: { user: User | null }) {
  const [busy, setBusy] = useState(false);
  const [linked, setLinked] = useState(false);
  const [status, setStatus] = useState('لم يتم ربط هوية Facebook بعد.');

  const refresh = useCallback(async () => {
    if (!user) {
      setLinked(false);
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
      ? 'تم ربط هوية Facebook. لم يتم ربط صفحة أو تفعيل النشر بعد.'
      : 'هوية Facebook غير مرتبطة حتى الآن.');
  }, [user?.id]);

  useEffect(() => { void refresh(); }, [refresh]);

  async function connect() {
    if (!user) {
      setStatus('سجّل الدخول إلى التطبيق أولًا.');
      return;
    }
    setBusy(true);
    setStatus('جارٍ تحويلك إلى Facebook للموافقة على الصلاحيات المطلوبة...');
    const { error } = await supabase.auth.linkIdentity({
      provider: 'facebook',
      options: {
        scopes: META_SCOPES,
        redirectTo: 'https://nasser-social-ai.vercel.app',
      },
    });
    setBusy(false);
    if (error) {
      setStatus(error.message.toLowerCase().includes('manual')
        ? 'يتطلب هذا المسار تفعيل ربط الهويات يدويًا في إعدادات Auth داخل Supabase.'
        : 'تعذر بدء ربط Facebook. تحقق من تفعيل مزوّد Facebook وإعدادات التطبيق في Meta وSupabase.');
    }
  }

  return <section className="panel settings-panel" style={{ marginBottom: 18 }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      <Facebook size={24} />
      <div>
        <h3 style={{ margin: 0 }}>Facebook Pages</h3>
        <p style={{ margin: '4px 0 0' }}>ربط رسمي بهوية Facebook تمهيدًا لاختيار الصفحة والتحقق من صلاحياتها.</p>
      </div>
    </div>
    <div className="settings-actions" style={{ marginTop: 14 }}>
      <button className="primary" disabled={busy || !user || linked} onClick={() => void connect()}>
        {busy ? 'جارٍ التحقق...' : linked ? 'هوية Facebook مرتبطة' : 'ربط Facebook'}
      </button>
      <button className="outline" disabled={busy || !user} onClick={() => void refresh()}>
        <RefreshCw size={15} /> تحديث الحالة
      </button>
    </div>
    <div className="notice" style={{ marginTop: 12 }}>
      {linked ? <CheckCircle2 size={18} /> : <ShieldCheck size={18} />}
      <div><b>{linked ? 'مصادقة الهوية مكتملة' : 'مصادقة آمنة'}</b><span>{status}</span></div>
    </div>
    <p className="muted" style={{ marginTop: 10 }}>
      ملاحظة: ربط الهوية لا يعني أن الصفحة أصبحت متصلة. الخطوة التالية هي استلام قائمة الصفحات بأمان، والتحقق من صلاحية CREATE_CONTENT، ثم حفظ رمز الصفحة في الخادم. لن يتم نشر أي محتوى تلقائيًا في هذه المرحلة.
    </p>
  </section>;
}
