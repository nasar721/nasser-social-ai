import { useCallback, useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { CheckCircle2, RefreshCw, ShieldCheck } from 'lucide-react';
import { supabase } from './supabase';

const X_SCOPES = [
  'tweet.read',
  'tweet.write',
  'users.read',
  'offline.access',
].join(' ');

export default function XPanel({ user }: { user: User | null }) {
  const [busy, setBusy] = useState(false);
  const [linked, setLinked] = useState(false);
  const [status, setStatus] = useState('لم يتم ربط حساب X بعد.');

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
      setStatus('تعذر التحقق من هوية X المرتبطة.');
      return;
    }
    const xIdentity = data.identities?.some(identity => identity.provider === 'x') ?? false;
    setLinked(xIdentity);
    setStatus(xIdentity
      ? 'تم ربط هوية X. لم يتم اختبار صلاحية النشر أو تفعيل الجدولة بعد.'
      : 'حساب X غير مرتبط حتى الآن.');
  }, [user?.id]);

  useEffect(() => { void refresh(); }, [refresh]);

  async function connect() {
    if (!user) {
      setStatus('سجّل الدخول إلى التطبيق أولًا.');
      return;
    }
    setBusy(true);
    setStatus('جارٍ تحويلك إلى X للموافقة على الصلاحيات المطلوبة...');
    const { error } = await supabase.auth.linkIdentity({
      provider: 'x',
      options: {
        scopes: X_SCOPES,
        redirectTo: 'https://nasser-social-ai.vercel.app',
      },
    });
    setBusy(false);
    if (error) {
      setStatus(error.message.toLowerCase().includes('manual')
        ? 'يتطلب ربط الحساب تفعيل ربط الهويات يدويًا في إعدادات Auth داخل Supabase.'
        : 'تعذر بدء ربط X. تحقق من تفعيل مزوّد X OAuth 2.0 وإعدادات التطبيق في Meta/Supabase.');
    }
  }

  return <section className="panel settings-panel" style={{ marginBottom: 18 }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      <div aria-hidden="true" style={{ fontSize: 24, fontWeight: 800, lineHeight: 1 }}>𝕏</div>
      <div>
        <h3 style={{ margin: 0 }}>X (Twitter)</h3>
        <p style={{ margin: '4px 0 0' }}>ربط حساب X عبر OAuth 2.0 مع PKCE والصلاحيات المحددة.</p>
      </div>
    </div>
    <div className="settings-actions" style={{ marginTop: 14 }}>
      <button className="primary" disabled={busy || !user || linked} onClick={() => void connect()}>
        {busy ? 'جارٍ التحقق...' : linked ? 'حساب X مرتبط' : 'ربط حساب X'}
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
      ربط الهوية لا يعني أن النشر أصبح جاهزًا. يلزم التحقق من مستوى وصول X API، وتأمين رمز التفويض في الخادم، واختبار صلاحية الكتابة قبل إتاحة النشر. لا يتم حفظ رموز X في تخزين المتصفح أو نشر أي محتوى تلقائيًا هنا.
    </p>
  </section>;
}
