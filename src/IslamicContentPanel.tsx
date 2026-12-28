import { useMemo, useState } from 'react';
import { BookOpen, RefreshCw, Search, Copy, FilePlus2 } from 'lucide-react';

type Item = { id: string; category: string; text: string; heading?: string; repeat?: number; source?: string };
const cacheKey = 'nsa_islamic_content_cache_v1';
const base = 'https://raw.githubusercontent.com/ModatherAli/open-azkar/main/json/';
const files = [
  ['1_athkar.json', 'الأذكار'],
  ['2_quraan_ad3yah.json', 'الأدعية القرآنية'],
  ['3_sunnah_ad3yah.json', 'الأدعية النبوية'],
  ['4_ruqiya.json', 'الرقية الشرعية'],
  ['6_allah_names.json', 'أسماء الله الحسنى'],
] as const;

function normalize(raw: unknown, label: string): Item[] {
  const out: Item[] = [];
  const add = (value: unknown, category: string) => {
    if (!value || typeof value !== 'object') return;
    const item = value as Record<string, unknown>;
    const heading = typeof item.name === 'string' ? item.name.trim() : '';
    const text = String(item.text ?? item.zekr ?? item.name ?? '').trim();
    if (!text) return;
    out.push({
      id: String(item.id ?? label + '-' + out.length),
      category,
      heading: heading && heading !== text ? heading : undefined,
      text,
      repeat: Number(item.counter ?? item.repeat ?? item.count) || undefined,
      source: String(item.info ?? item.source ?? item.reference ?? '').trim() || undefined,
    });
  };
  if (Array.isArray(raw)) raw.forEach(value => add(value, label));
  else if (raw && typeof raw === 'object') {
    Object.entries(raw as Record<string, unknown>).forEach(([category, values]) => {
      if (Array.isArray(values)) values.forEach(value => add(value, category));
      else add(values, category);
    });
  }
  return out;
}

function unique(items: Item[]) {
  const seen = new Set<string>();
  return items.filter(item => {
    const key = (item.heading || '') + '|' + item.text.normalize('NFKC').replace(/[\u064B-\u065F\u0670\u0640\s]/g, '');
    if (!item.text.trim() || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export default function IslamicContentPanel({ onCreateDraft }: { onCreateDraft: (title: string, body: string) => void }) {
  const [items, setItems] = useState<Item[]>(() => {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(cacheKey) || '[]');
      return Array.isArray(stored) ? stored as Item[] : [];
    } catch { return []; }
  });
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('الكل');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [cacheWarning, setCacheWarning] = useState(false);

  const categories = useMemo(() => ['الكل', ...Array.from(new Set(items.map(item => item.category)))], [items]);
  const visible = useMemo(() => items.filter(item =>
    (category === 'الكل' || item.category === category) &&
    (!query.trim() || (item.text + ' ' + (item.heading || '') + ' ' + item.category + ' ' + (item.source || '')).includes(query.trim()))
  ), [items, category, query]);

  async function sync() {
    setBusy(true);
    setNotice('');
    try {
      const batches = await Promise.all(files.map(async ([file, label]) => {
        const response = await fetch(base + file, { cache: 'no-cache' });
        if (!response.ok) throw new Error(file + ' HTTP ' + response.status);
        return normalize(await response.json(), label);
      }));
      const merged = unique(batches.flat());
      if (!merged.length) throw new Error('لم تُرجع المصادر بيانات قابلة للقراءة.');
      setItems(merged);
      try {
        localStorage.setItem(cacheKey, JSON.stringify(merged));
        setCacheWarning(false);
      } catch {
        setCacheWarning(true);
      }
      setNotice('اكتملت المزامنة من المصادر المفتوحة. راجع النصوص والمراجع قبل استخدامها في منشور.');
    } catch (error) {
      setNotice('تعذر تحديث المصادر؛ احتفظنا بالنسخة المحلية السابقة إن كانت موجودة. ' + (error instanceof Error ? error.message : ''));
    } finally {
      setBusy(false);
    }
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setNotice('تم نسخ النص.');
    } catch {
      setNotice('تعذر النسخ التلقائي؛ حدّد النص وانسخه يدويًا.');
    }
  }

  return <section className="islamic-library">
    <div className="islamic-library-hero">
      <BookOpen size={27}/>
      <div><small>NASSER ISLAMIC CONTENT HUB</small><h2>المكتبة الإسلامية المركزية</h2><p>أذكار وأدعية ورقية وأسماء الله الحسنى، مع حفظ محلي بعد أول مزامنة.</p></div>
    </div>
    <div className="islamic-library-toolbar">
      <div className="islamic-search"><Search size={16}/><input value={query} onChange={event => setQuery(event.target.value)} placeholder="ابحث في النصوص والمراجع..."/></div>
      <select value={category} onChange={event => setCategory(event.target.value)} aria-label="تصنيف المكتبة">{categories.map(value => <option key={value}>{value}</option>)}</select>
      <button className="primary" disabled={busy} onClick={() => void sync()}><RefreshCw size={15}/>{busy ? 'جارٍ التحديث...' : 'تحديث المصادر'}</button>
    </div>
    <div className="islamic-library-stats"><b>{items.length.toLocaleString('ar')} نص</b><span>{categories.length - 1} تصنيفًا</span><span>{items.length ? 'بيانات محمّلة على هذا الجهاز' : 'لم تُحمّل البيانات بعد'}</span></div>
    {notice && <div className="islamic-library-notice" role="status">{notice}</div>}
    {cacheWarning && <div className="islamic-library-notice" role="status">تعذر حفظ نسخة دائمة في مساحة المتصفح؛ صدّر أو انسخ المحتوى المهم قبل إغلاقه.</div>}
    {!items.length && <div className="panel islamic-library-empty"><b>المكتبة جاهزة للتهيئة</b><span>حدّث المصادر لتنزيل البيانات المفتوحة.</span></div>}
    <div className="islamic-items">
      {visible.slice(0, 100).map((item, index) => <article className="panel islamic-item" key={item.id + '-' + index}>
        <div className="islamic-item-meta"><span>{item.category}</span><small>{item.repeat ? 'التكرار: ' + item.repeat : ''}</small></div>
        {item.heading && <h3 className="islamic-item-heading">{item.heading}</h3>}
        <p>{item.text}</p>
        {item.source && <small className="islamic-source">المرجع كما ورد في ملف البيانات: {item.source}</small>}
        <div className="islamic-item-actions">
          <button className="outline" onClick={() => void copy([item.heading, item.text].filter(Boolean).join('\n'))}><Copy size={14}/> نسخ</button>
          <button className="outline" onClick={() => onCreateDraft('محتوى إسلامي — ' + (item.heading || item.category), [item.heading, item.text, item.source ? 'المرجع: ' + item.source : ''].filter(Boolean).join('\n'))}><FilePlus2 size={14}/> تحويل إلى مسودة</button>
        </div>
      </article>)}
    </div>
    {visible.length > 100 && <p className="islamic-library-limit">يُعرض أول 100 نتيجة؛ استخدم البحث لتضييق النتائج.</p>}
    {items.length > 0 && !visible.length && <div className="panel islamic-library-empty">لا توجد نتائج مطابقة.</div>}
    <div className="islamic-library-footnote">المصدر: ModatherAli/open-azkar — CC0 1.0. البيانات مقدمة كما هي؛ وجود فضل أو نسبة في الملف لا يعني التحقق المستقل منها. لا يتم النشر تلقائيًا من هذه المكتبة.</div>
  </section>;
}
