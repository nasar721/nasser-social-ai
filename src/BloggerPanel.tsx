import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, RefreshCw, Rss, ShieldCheck, CalendarDays, FileText } from 'lucide-react';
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

function explainFeedError(code?: string): string {
  const value = String(code || '').toLowerCase();
  if (value.includes('origin_not_allowed')) return 'تم رفض عنوان اتصال التطبيق؛ راجعنا قائمة السماح لتشمل تطبيق Android والنسخة الرئيسية.';
  if (value.includes('blogger_http_404')) return 'لم يعثر Blogger على الموجز المطلوب. تحقق من عنوان المدونة وإعدادات إتاحتها.';
  if (value.includes('blogger_http_403') || value.includes('blogger_http_401')) return 'رفض Blogger إتاحة الموجز. قد تكون المدونة أو خلاصتها غير متاحة للعامة.';
  if (value.includes('blogger_redirect_not_allowed')) return 'حوّل Blogger الطلب إلى نطاق غير معتمد؛ أوقفنا القراءة لحماية الاتصال.';
  if (value.includes('invalid_blogger_feed') || value.includes('unexpected_feed_content_type')) return 'استجاب Blogger بمحتوى ليس موجز RSS أو Atom صالحًا.';
  if (value.includes('timed out') || value.includes('timeout')) return 'استغرق جلب الموجز وقتًا أطول من المسموح. أعد المحاولة.';
  if (value.includes('feed_too_large')) return 'حجم الموجز أكبر من الحد الآمن للقراءة.';
  return 'تعذر جلب موجز Blogger حاليًا. تحقق من الاتصال ثم أعد المحاولة.';
}

export default function BloggerPanel({ user }: { user: User | null }) {
  const [result, setResult] = useState<BloggerResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [importedIds, setImportedIds] = useState<string[]>([]);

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
      // Blogger's RSS description is converted to plain text by the Edge Function.
      // Keep the full feed content in the draft instead of silently truncating it.
      const body = [post.summary?.trim(), sourceMarker].filter(Boolean).join('\n\n');
      const { error: insertError } = await supabase.from('content_drafts').insert({
        user_id: user.id,
        title: post.title.trim() || 'مقال مستورد من Blogger',
        body,
        status: 'draft',
      });
      if (insertError) throw insertError;
      setImportedIds(ids => [...ids, post.id]);
      setMessage('أُضيف محتوى المقال إلى مكتبة المسودات السحابية للمراجعة، دون نشر. افتح «منشئ المنشورات» لعرضه.');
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
      if (!data.connected) setMessage(explainFeedError(data.error));
    } catch (error) {
      const detail = error instanceof Error ? error.message : '';\n      setMessage(detail.toLowerCase().includes('failed to send a request') || detail.toLowerCase().includes('fetch')\n        ? 'تعذر الوصول إلى موصل Blogger من التطبيق. قد يكون السبب اتصال الشبكة أو إعدادات الوصول؛ أعد المحاولة بعد تحديث التطبيق.'\n        : explainFeedError(detail));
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
    <section className="panel blogger-panel" aria-labelledby="blogger-panel-title">
      <div className="blogger-heading">
        <div className="blogger-brand">
          <span className="blogger-icon"><Rss size={22} aria-hidden="true" /></span>
          <div className="blogger-heading-copy">
            <span className="blogger-kicker">مصدر المحتوى</span>
            <h3 id="blogger-panel-title">Blogger <span>— مدونتي</span></h3>
            <p>اقرأ مقالات مدونتك واستورد المحتوى الكامل المتاح في الموجز إلى مكتبة المسودات للمراجعة.</p>
          </div>
        </div>
        <button className="outline blogger-refresh" type="button" onClick={() => void refresh()} disabled={busy || !user}>
          <RefreshCw size={15} className={busy ? 'blogger-spinning' : ''} />
          {busy ? 'جارٍ التحديث...' : 'تحديث المقالات'}
        </button>
      </div>

      <div className="blogger-safety">
        <span className="blogger-safety-icon"><ShieldCheck size={18} /></span>
        <div>
          <b>اتصال آمن — قراءة فقط</b>
          <p>لا يحتاج الربط إلى OAuth أو كلمة مرور Google، ولا يملك صلاحية إنشاء المقالات أو تعديلها أو حذفها. الاستيراد ينشئ مسودة داخل التطبيق فقط.</p>
        </div>
      </div>

      {message && <div className="blogger-message" role="status">{message}</div>}

      {result?.connected && (
        <>
          <div className="blogger-summary">
            <div className="blogger-count"><FileText size={17} /><strong>{result.count ?? result.posts?.length ?? 0}</strong><span>مقالًا متاحًا</span></div>
            <span className="blogger-readonly">قراءة فقط</span>
            {result.fetchedAt && <span className="blogger-updated"><CalendarDays size={14} /> آخر تحديث: {new Date(result.fetchedAt).toLocaleString('ar')}</span>}
          </div>

          <div className="blogger-post-list">
            {(result.posts ?? []).map(post => (
              <article className="blogger-post" key={post.id}>
                {post.imageUrl ? <div className="blogger-image-wrap"><img src={post.imageUrl} alt={post.title || 'صورة المقال'} loading="lazy" decoding="async" referrerPolicy="no-referrer" /></div> : <div className="blogger-image-placeholder"><FileText size={22}/><span>لا توجد صورة في الموجز</span></div>}
                <div className="blogger-post-top">
                  <h4>{post.title || 'مقال بدون عنوان'}</h4>
                  {post.publishedAt && <time>{post.publishedAt}</time>}
                </div>
                {post.summary && <p className="blogger-post-summary">{post.summary}</p>}
                <div className="blogger-post-actions">
                  <a className="blogger-open-link" href={post.link} target="_blank" rel="noopener noreferrer">
                    فتح المقال <ExternalLink size={14} />
                  </a>
                  <button className="outline blogger-import" type="button" onClick={() => void importToLibrary(post)} disabled={savingId === post.id || importedIds.includes(post.id)}>
                    {savingId === post.id ? 'جارٍ الاستيراد...' : importedIds.includes(post.id) ? 'مضاف إلى المكتبة' : 'استيراد إلى المسودات'}
                  </button>
                </div>
              </article>
            ))}
            {(!result.posts || result.posts.length === 0) && <div className="blogger-empty">لا توجد مقالات منشورة في الموجز حاليًا.</div>}
          </div>
          <div className="blogger-source">المصدر: <a href="https://nasar721.blogspot.com/" target="_blank" rel="noopener noreferrer">nasar721.blogspot.com</a></div>
        </>
      )}
    </section>
  );
}
