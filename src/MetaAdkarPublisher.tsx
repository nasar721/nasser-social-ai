import { useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { CheckCircle2, Send, ShieldCheck, ExternalLink } from 'lucide-react';
import { supabase } from './supabase';

type Result = { page_name: string; status: 'published' | 'already_published' | 'failed'; permalink?: string | null; error?: string };
const APPROVED_PREVIEW = `🌿 دعاء قرآني يملأ القلب رجاءً
﴿رَبَّنَا آمَنَّا فَاغْفِرْ لَنَا وَارْحَمْنَا وَأَنتَ خَيْرُ الرَّاحِمِينَ﴾
📖 سورة المؤمنون – الآية 109.
اللهم اغفر لنا وارحمنا، واجعلنا من عبادك الصالحين.
🤍 لا تنسَ أن تذكر الله، وشارك الدعاء مع من تحب.
#أذكار #أدعية_قرآنية #ذكر_الله`;

export default function MetaAdkarPublisher({ user }: { user: User | null }) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('المنشور المعتمد جاهز للإرسال إلى صفحتي Facebook المرتبطتين.');
  const [results, setResults] = useState<Result[]>([]);
  async function publish() {
    if (!user || busy) return;
    setBusy(true);
    setStatus('جارٍ التحقق من صلاحيات الصفحتين وإرسال المنشور...');
    setResults([]);
    const { data, error } = await supabase.functions.invoke('meta-publish', {
      body: { action: 'publish_approved_adkar' },
    });
    setBusy(false);
    if (error || data?.error) {
      setStatus(data?.message || 'تعذر إكمال النشر. لم نعتبر أي صفحة منشورة دون تأكيد من Meta.');
      return;
    }
    const rows = Array.isArray(data?.results) ? data.results as Result[] : [];
    setResults(rows);
    const count = rows.filter(r => r.status === 'published' || r.status === 'already_published').length;
    setStatus(`اكتملت المحاولة: ${count} من ${rows.length} صفحة لديها منشور مؤكد أو منشور سابق.`);
  }
  return <section className="panel settings-panel" style={{ marginBottom: 18 }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      <Send size={22} />
      <div>
        <h3 style={{ margin: 0 }}>نشر الأذكار على Facebook</h3>
        <p style={{ margin: '4px 0 0' }}>إرسال يدوي للمنشور المعتمد إلى الصفحتين المرتبطتين فقط، دون جدولة تلقائية.</p>
      </div>
    </div>
    <div className="notice" style={{ marginTop: 12 }}>
      <ShieldCheck size={18} />
      <div><b>معاينة المنشور</b><span style={{ whiteSpace: 'pre-line' }}>{APPROVED_PREVIEW}</span></div>
    </div>
    <div className="settings-actions" style={{ marginTop: 12 }}>
      <button className="primary" disabled={!user || busy} onClick={() => void publish()}>
        {busy ? 'جارٍ النشر والتحقق...' : 'نشر المنشور المعتمد على الصفحتين'}
      </button>
    </div>
    <div className="notice" style={{ marginTop: 12 }}>
      <CheckCircle2 size={18} />
      <div><b>حالة العملية</b><span>{status}</span></div>
    </div>
    {results.map((item, index) => <div className="post-row" key={item.page_name + index}>
      <b>{item.page_name}</b>
      <small>{item.status === 'published' ? 'تم النشر وتأكيده من Meta' : item.status === 'already_published' ? 'سبق نشر هذا المحتوى؛ تم منع التكرار' : `تعذر النشر: ${item.error || 'خطأ غير محدد'}`}</small>
      {item.permalink && <a href={item.permalink} target="_blank" rel="noreferrer">فتح المنشور <ExternalLink size={13}/></a>}
    </div>)}
  </section>;
}
