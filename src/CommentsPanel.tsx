import { useMemo, useState } from "react";
import { Download, MessageCircle, Search, Trash2, PlusCircle, ShieldCheck } from "lucide-react";

type CommentItem = { id: string; text: string; createdAt: string };
type Category = "سؤال" | "يحتاج مراجعة" | "إيجابي" | "عام";
const legacyKey = "nsa_audience_comments";
const storageKey = (ownerId: string) => `nsa_audience_comments:${ownerId}`;
const readComments = (ownerId: string): CommentItem[] => {
  try {
    const key = storageKey(ownerId);
    const raw = localStorage.getItem(key) ?? (ownerId === "guest" ? localStorage.getItem(legacyKey) : null) ?? "[]";
    const value = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((item): item is CommentItem => !!item && typeof item.id === "string" && typeof item.text === "string") : [];
  } catch { return []; }
};
const questionPattern = /[؟?]|(?:^|[^\p{L}])(كيف|متى|أين|لماذا|هل|ما|ماذا|كم)(?=$|[^\p{L}])/u;
const positivePattern = /(شكرا|شكرًا|ممتاز|رائع|جميل|أحسنت|مفيد|أحببت|مبدع|بالتوفيق|👍|❤️|👏)/u;
const negativePattern = /(سيئ|سيء|مشكلة|خطأ|غير صحيح|لا يعجب|مزعج|ضعيف|فاشل|👎)/u;
function classify(text: string): Category {
  if (questionPattern.test(text)) return "سؤال";
  if (negativePattern.test(text)) return "يحتاج مراجعة";
  if (positivePattern.test(text)) return "إيجابي";
  return "عام";
}
const csvCell = (value: string) => {
  const safe = /^[\s]*[=+\-@]/u.test(value) ? "'" + value : value;
  return '"' + safe.replace(/"/g, '""') + '"';
};

export default function CommentsPanel({ ownerId }: { ownerId: string }) {
  const [items, setItems] = useState<CommentItem[]>(() => readComments(ownerId));
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [notice, setNotice] = useState("أضف تعليقاتك أو الصقها، وسيجري فرز أولي محلي دون إرسالها إلى أي خدمة.");
  const persist = (next: CommentItem[]) => {
    setItems(next);
    try { localStorage.setItem(storageKey(ownerId), JSON.stringify(next)); setNotice("حُفظت التعليقات في مساحة هذا الحساب على هذا الجهاز."); }
    catch { setNotice("تعذر الحفظ في تخزين المتصفح؛ صدّر نسخة CSV للاحتفاظ بالبيانات."); }
  };
  const add = () => {
    const rows = draft.split(/\r?\n/).map(value => value.trim()).filter(Boolean);
    if (!rows.length) { setNotice("ألصق تعليقًا واحدًا على الأقل، كل تعليق في سطر."); return; }
    const known = new Set(items.map(item => item.text.trim().toLocaleLowerCase()));
    const fresh = rows.filter(value => { const key = value.toLocaleLowerCase(); if (known.has(key)) return false; known.add(key); return true; });
    persist([...fresh.map(text => ({ id: crypto.randomUUID(), text, createdAt: new Date().toISOString() })), ...items]);
    setDraft("");
    setNotice(fresh.length ? `أُضيف ${fresh.length} تعليقًا، وتم تجاهل ${rows.length-fresh.length} مكررًا.` : "كل التعليقات المدخلة موجودة مسبقًا.");
  };
  const counts = useMemo(() => { const acc: Record<Category, number> & { total: number } = { total: 0, "سؤال": 0, "إيجابي": 0, "يحتاج مراجعة": 0, "عام": 0 }; for (const item of items) { acc.total++; acc[classify(item.text)]++; } return acc; }, [items]);
  const visible = useMemo(() => items.filter(item => (filter === "all" || classify(item.text) === filter) && item.text.toLocaleLowerCase().includes(query.toLocaleLowerCase())), [items, filter, query]);
  const exportCsv = () => {
    const rows = [["comment", "category", "added_at"], ...items.map(item => [item.text, classify(item.text), item.createdAt])];
    const blob = new Blob(["\uFEFF" + rows.map(row => row.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob); const link = document.createElement("a");
    link.href = url; link.download = "nasser-social-ai-comments.csv"; link.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return <section className="comments-workspace">
    <div className="notice"><ShieldCheck size={18}/><div><b>خصوصية التعليقات</b><span>الفرز بالكلمات المفتاحية فقط، ويُحفظ محليًا لكل حساب على هذا الجهاز. لا يمثل تحليلًا دقيقًا للمشاعر ولا يرسل التعليقات إلى خادم.</span></div></div>
    <div className="panel editor">
      <label>أضف التعليقات (تعليق واحد في كل سطر)<textarea rows={5} value={draft} onChange={event => setDraft(event.target.value)} placeholder={"ما أفضل وقت للنشر؟\nشكرًا على المعلومة المفيدة\nأحتاج توضيحًا لهذه النقطة..."}/></label>
      <div className="settings-actions"><button className="primary" onClick={add}><PlusCircle size={15}/> إضافة التعليقات</button><button className="outline" disabled={!items.length} onClick={exportCsv}><Download size={15}/> تصدير CSV</button><button className="outline danger" disabled={!items.length} onClick={() => { if (window.confirm("حذف جميع التعليقات المحفوظة لهذا الحساب على هذا الجهاز؟")) persist([]); }}><Trash2 size={15}/> مسح الكل</button></div>
      <small className="muted" aria-live="polite">{notice}</small>
    </div>
    <div className="stats">
      {([[ "إجمالي التعليقات", counts.total], ["أسئلة", counts["سؤال"]], ["إيجابية", counts["إيجابي"]], ["تحتاج مراجعة", counts["يحتاج مراجعة"]]] as [string, number][]).map(([label, value]) => <article className="stat" key={label}><div className="stat-top">{label}</div><strong>{new Intl.NumberFormat("ar").format(value)}</strong></article>)}
    </div>
    <div className="panel">
      <div className="toolbar"><div className="searchbox"><Search size={16}/><input value={query} onChange={event => setQuery(event.target.value)} placeholder="ابحث في التعليقات..."/></div><select value={filter} onChange={event => setFilter(event.target.value)} aria-label="تصفية التعليقات"><option value="all">كل التصنيفات</option><option value="سؤال">أسئلة</option><option value="إيجابي">إيجابية</option><option value="يحتاج مراجعة">تحتاج مراجعة</option><option value="عام">عامة</option></select><span className="muted">{visible.length} نتيجة</span></div>
      {visible.length ? <div className="post-list">{visible.map(item => <article className="post-row" key={item.id}><div className="draft-title-row"><b>{classify(item.text)}</b><small>{new Date(item.createdAt).toLocaleString("ar")}</small></div><p className="longtext">{item.text}</p></article>)}</div> : <div className="empty-state"><MessageCircle size={28}/><b>لا توجد تعليقات مطابقة</b><span>أضف التعليقات يدويًا أو غيّر كلمات البحث والتصفية.</span></div>}
    </div>
  </section>;
}
