import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, RefreshCw, Rss, ShieldCheck } from 'lucide-react';
import type { User } from '@supabase/supabase-js';
import { supabase } from './supabase';

type BloggerPost = {
  id: string;
  title: string;
  publishedAt: string;
  link: string;
  summary: string;
  imageUrl?: string;
};

type BloggerResult = {
  connected: boolean;
  mode: 'read_only';
  writeOperationsEnabled: false;
  feedTitle?: string;
  fetchedAt?: string;
  count?: number;
  posts?: BloggerPost[];
  error?: string;
};

export default function BloggerPanel({ user }: { user: User | null }) {
  const [result, setResult] = useState<BloggerResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [importedIds, setImportedIds] = useState<string[]>([]);

  const isTrustedImage = (value?: string) => {
    if (!value) return false;
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && (url.hostname === 'blogger.googleusercontent.com' || url.hostname.endsWith('.bp.blogspot.com'));
    } catch {
      return false;
    }
  };

  const importToLibrary = useCallback(async (post: BloggerPost) => {
    if (!user) {
      setMessage('سجّل الدخول أولًا لاستيراد المقال إلى مكتبة المسودات.');
      return;
    }
    if (!/^https:\/\/(www\.)?nasar721\.blogspot\.com\//i.test(post.link)) {
      setMessage('رابط المقال لا يطابق نطاق مدونتك؛ أُلغي الاستيراد للحماية.');
      return;
    }
    setSavingId(post.id);
    setMessage('');
    const sourceMarker = `رابط المصدر: ${post.link}`;
    try {
      const { data: existing, error: lookupError } = await supabase
        .from('content_drafts')
        .select('id,body')
        .eq('user_id', user.id);
      if (lookupError) throw lookupError;
      if ((existing ?? []).some((draft: { body: string }) => draft.body?.includes(sourceMarker))) {
        setImportedIds(ids => ids.includes(post.id) ? ids : [...ids, post.id]);
        setMessage('هذا المقال موجود مسبقًا في مكتبة المسودات؛ لم نضف نسخة مكررة.');
        return;
      }
      const body = [post.summary?.trim(), sourceMarker].filter(Boolean).join('\n\n');
      const { error: insertError } = await supabase.from('content_drafts').insert({
        user_id: user.id,
        title: post.title.trim() || 'مقال مستورد من Blogger',
        body,
        status: 'draft',
      });
      if (insertError) throw insertError;
      setImportedIds(ids => [...ids, post.id]);
      setMessage('أُضيف المقال إلى مكتبة المسودات السحابية كمسودة للمراجعة، دون نشر. حدّث الصفحة ثم افتح «منشئ المنشورات» لعرضه.');
    } catch (error) {
      setMessage(error instanceof Error ? `تعذر الاستيراد: ${error.message}` : 'تعذر استيراد المقال إلى المكتبة.');
    } finally {
      setSavingId(null);
    }
  }, [user]);

  const refresh = useCallback(async () => {
    if (!user) {
      setMessage('سجّل الدخول إلى Nasser Social AI أولًا لقراءة موجز المدونة.');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      const { data, error } = await supabase.functions.invoke('blogger-feed', { body: {} });
      if (error) throw error;
      if (!data || typeof data.connected !== 'boolean') throw new Error('استجابة غير متوقعة من موصل Blogger.');
      setResult(data as BloggerResult);
      if (!data.connected) setMessage('تعذر جلب موجز Blogger حاليًا. حاول التحديث لاحقًا.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'تعذر الاتصال بموصل Blogger.');
    } finally {
      setBusy(false);
    }
  }, [user]);

  useEffect(() => {
    if (user) void refresh();
    else {
      setResult(null);
      setMessage('سجّل الدخول لعرض مقالات المدونة.');
    }
  }, [user?.id, refresh]);

  return (
    <section className="panel" aria-labelledby="blogger-panel-title" style={{ marginBottom: 18 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span className="upload-icon"><Rss size={22} /></span>
          <div>
            <h3 id="blogger-panel-title" style={{ margin: 0 }}>Blogger — مدونتي</h3>
            <p className="muted" style={{ margin: '5px 0 0' }}>قراءة المقالات العامة من مدونة ناصر واستيرادها للمراجعة.</p>
          </div>
        </div>
        <button className="outline" type="button" onClick={() => void refresh()} disabled={busy || !user}>
          <RefreshCw size={15} /> {busy ? 'جارٍ التحديث...' : 'تحديث المقالات'}
        </button>
      </div>
      <div className="notice" style={{ marginTop: 14 }}>
        <ShieldCheck size={18} />
        <div>
          <b>اتصال آمن للقراءة فقط</b>
          <span>لا يحتاج هذا الربط إلى OAuth أو كلمة مرور Google. لا يملك صلاحية إنشاء المقالات أو تعديلها أو حذفها.</span>
        </div>
      </div>
      {message && <p role="status" style={{ marginTop: 12 }}>{message}</p>}
      {result?.connected && (
        <>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', margin: '14px 0' }}>
            <span className="tag">{result.count ?? 0} مقالًا</span>
            <span className="tag">قراءة فقط</span>
            {result.fetchedAt && <small className="muted">آخر تحديث: {new Date(result.fetchedAt).toLocaleString('ar')}</small>}
          </div>
          <div style={{ display: 'grid', gap: 10 }}>
            {(result.posts ?? []).map(post => (
              <article key={post.id} style={{ border: '1px solid var(--border, #e5e7eb)', borderRadius: 12, padding: 14 }}>
                {isTrustedImage(post.imageUrl) && (
                  <img
                    src={post.imageUrl}
                    alt={post.title ? `صورة مقال: ${post.title}` : 'صورة المقال'}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    style={{ display: 'block', width: '100%', maxHeight: 240, objectFit: 'cover', borderRadius: 9, marginBottom: 12, background: 'var(--surface, #f3f4f6)' }}
                  />
                )}
                <h4 style={{ margin: '0 0 6px' }}>{post.title}</h4>
                {post.publishedAt && <small className="muted">{post.publishedAt}</small>}
                {post.summary && <p style={{ margin: '8px 0', lineHeight: 1.7 }}>{post.summary}</p>}
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  <a href={post.link} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    فتح المقال <ExternalLink size={14} />
                  </a>
                  <button className="outline" type="button" onClick={() => void importToLibrary(post)} disabled={savingId === post.id || importedIds.includes(post.id)}>
                    {savingId === post.id ? 'جارٍ الاستيراد...' : importedIds.includes(post.id) ? 'مضاف إلى المكتبة' : 'استيراد إلى مكتبة المسودات'}
                  </button>
                </div>
              </article>
            ))}
            {(!result.posts || result.posts.length === 0) && <p className="muted">لم يعثر الموجز على مقالات منشورة.</p>}
          </div>
          <p className="muted" style={{ marginTop: 12, fontSize: 12 }}>المصدر: <a href="https://nasar721.blogspot.com/" target="_blank" rel="noopener noreferrer">nasar721.blogspot.com</a></p>
        </>
      )}
    </section>
  );
}
