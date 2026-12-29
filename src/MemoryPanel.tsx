import { useCallback, useEffect, useMemo, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { Archive, Brain, Pencil, Plus, RefreshCw, Search, Trash2 } from "lucide-react";
import { supabase } from "./supabase";

type Category = "project" | "preference" | "decision" | "workflow" | "reference";
type Memory = {
  id: string; memory_key: string; title: string; content: string; category: Category;
  importance: number; tags: string[]; source_type: string; expires_at: string | null;
  updated_at: string; is_active: boolean;
};
const categories: { value: Category; label: string }[] = [
  { value: "project", label: "مشروع" }, { value: "preference", label: "تفضيل" },
  { value: "decision", label: "قرار" }, { value: "workflow", label: "إجراء عمل" },
  { value: "reference", label: "مرجع" },
];
const labels: Record<string, string> = Object.fromEntries(categories.map(item => [item.value, item.label]));

export default function MemoryPanel({ user }: { user: User | null }) {
  const [items, setItems] = useState<Memory[]>([]);
  const [query, setQuery] = useState("");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [category, setCategory] = useState<Category>("project");
  const [importance, setImportance] = useState(3);
  const [expiresAt, setExpiresAt] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [showArchived, setShowArchived] = useState(false);

  const refresh = useCallback(async () => {
    if (!user) { setItems([]); setNotice("سجّل الدخول لإدارة ذاكرتك الخاصة."); return; }
    setBusy(true); setNotice("");
    const { data, error } = await supabase.from("assistant_memories").select("*")
      .eq("user_id", user.id).eq("is_active", !showArchived)
      .order("updated_at", { ascending: false }).limit(100);
    if (error) setNotice("تعذر تحميل الذاكرة. تأكد من تطبيق ترحيل قاعدة البيانات.");
    else setItems((data || []) as Memory[]);
    setBusy(false);
  }, [user?.id, showArchived]);

  useEffect(() => { void refresh(); }, [refresh]);

  const visible = useMemo(() => items.filter(item =>
    (item.title + " " + item.content + " " + item.memory_key + " " + item.tags.join(" ")).toLowerCase().includes(query.trim().toLowerCase())
  ), [items, query]);

  function resetForm() {
    setTitle(""); setContent(""); setCategory("project"); setImportance(3); setExpiresAt(""); setEditing(null);
  }

  async function save() {
    if (!user) { setNotice("سجّل الدخول أولًا."); return; }
    const cleanTitle = title.trim(), cleanContent = content.trim();
    if (!cleanTitle || !cleanContent) { setNotice("أدخل عنوانًا ومحتوى للذاكرة."); return; }
    if (cleanTitle.length > 180 || cleanContent.length > 5000) { setNotice("العنوان أو المحتوى أطول من الحد المسموح."); return; }
    setBusy(true); setNotice("");
    const memoryKey = editing ? items.find(item => item.id === editing)?.memory_key : `manual-${crypto.randomUUID()}`;
    const payload = {
      user_id: user.id, memory_key: memoryKey, title: cleanTitle, content: cleanContent,
      category, importance, source_type: "user", expires_at: expiresAt ? new Date(expiresAt).toISOString() : null,
    };
    const result = editing
      ? await supabase.from("assistant_memories").update(payload).eq("id", editing).eq("user_id", user.id)
      : await supabase.from("assistant_memories").insert(payload);
    if (result.error) setNotice("تعذر حفظ الذاكرة. قد يكون ترحيل قاعدة البيانات غير مطبّق.");
    else { setNotice("تم حفظ الذاكرة في حسابك."); resetForm(); await refresh(); }
    setBusy(false);
  }

  function edit(item: Memory) {
    setEditing(item.id); setTitle(item.title); setContent(item.content); setCategory(item.category);
    setImportance(item.importance); setExpiresAt(item.expires_at ? item.expires_at.slice(0, 10) : "");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function archive(item: Memory) {
    if (!user) return;
    setBusy(true);
    const { error } = await supabase.from("assistant_memories").update({ is_active: false })
      .eq("id", item.id).eq("user_id", user.id);
    setNotice(error ? "تعذر أرشفة السجل." : "نُقل السجل إلى الأرشيف.");
    await refresh(); setBusy(false);
  }

  async function remove(item: Memory) {
    if (!user || !window.confirm("سيُحذف هذا السجل نهائيًا من ذاكرتك. هل تتابع؟")) return;
    setBusy(true);
    const { error } = await supabase.from("assistant_memories").delete().eq("id", item.id).eq("user_id", user.id);
    setNotice(error ? "تعذر حذف السجل." : "حُذف السجل.");
    await refresh(); setBusy(false);
  }

  return <section className="memory-workspace">
    <div className="memory-hero"><Brain size={27}/><div><small>NASSER CENTRAL MEMORY</small><h2>الذاكرة المركزية</h2><p>احفظ قرارات المشاريع وتفضيلات العمل والمراجع في مساحة خاصة بحسابك.</p></div></div>
    <div className="notice"><Archive size={18}/><div><b>خصوصية الذاكرة</b><span>لا تحفظ كلمات المرور أو مفاتيح API أو رموز الدخول أو المعلومات الحساسة. لا تُستورد المحادثات تلقائيًا؛ أضف فقط المعلومات التي راجعتها بنفسك.</span></div></div>
    {!user && <div className="panel">سجّل الدخول لفتح الذاكرة المركزية الخاصة بك.</div>}
    {user && <>
      <div className="panel memory-editor">
        <div className="panel-head"><div><h3>{editing ? "تعديل سجل الذاكرة" : "إضافة إلى الذاكرة"}</h3><p>كل سجل يظل مرتبطًا بحسابك ولا يظهر للمستخدمين الآخرين.</p></div><button className="outline" onClick={resetForm}>مسح الحقول</button></div>
        <label>العنوان<input value={title} maxLength={180} onChange={e => setTitle(e.target.value)} placeholder="مثال: مشروع NASSER AI"/></label>
        <label>المحتوى<textarea value={content} maxLength={5000} onChange={e => setContent(e.target.value)} rows={4} placeholder="اكتب قرارًا أو معلومة مشروع مفيدة للمستقبل..."/></label>
        <div className="memory-fields">
          <label>التصنيف<select value={category} onChange={e => setCategory(e.target.value as Category)}>{categories.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
          <label>الأهمية<select value={importance} onChange={e => setImportance(Number(e.target.value))}>{[1,2,3,4,5].map(n => <option key={n} value={n}>{n} / 5</option>)}</select></label>
          <label>تاريخ انتهاء اختياري<input type="date" value={expiresAt} onChange={e => setExpiresAt(e.target.value)}/></label>
        </div>
        <button className="primary" disabled={busy} onClick={() => void save()}><Plus size={15}/>{busy ? "جارٍ الحفظ..." : editing ? "حفظ التعديلات" : "حفظ في الذاكرة"}</button>
      </div>
      <div className="memory-toolbar">
        <div className="islamic-search"><Search size={16}/><input value={query} onChange={e => setQuery(e.target.value)} placeholder="ابحث في ذاكرتك..."/></div>
        <button className="outline" onClick={() => setShowArchived(value => !value)}>{showArchived ? "عرض النشط" : "عرض الأرشيف"}</button>
        <button className="outline" disabled={busy} onClick={() => void refresh()}><RefreshCw size={15}/> تحديث</button>
      </div>
      {notice && <div className="islamic-library-notice" role="status">{notice}</div>}
      <div className="memory-list">
        {visible.map(item => <article className="panel memory-item" key={item.id}>
          <div className="memory-item-head"><span>{labels[item.category] || item.category}</span><small>الأهمية {item.importance}/5</small></div>
          <h3>{item.title}</h3><p>{item.content}</p>
          <small>آخر تحديث: {new Date(item.updated_at).toLocaleString("ar")}{item.expires_at ? " · ينتهي: " + new Date(item.expires_at).toLocaleDateString("ar") : ""}</small>
          <div className="memory-actions"><button className="outline" onClick={() => edit(item)}><Pencil size={14}/> تعديل</button>{!showArchived && <button className="outline" onClick={() => void archive(item)}><Archive size={14}/> أرشفة</button>}<button className="danger" onClick={() => void remove(item)}><Trash2 size={14}/> حذف</button></div>
        </article>)}
        {!visible.length && <div className="panel memory-empty">{busy ? "جارٍ تحميل الذاكرة..." : "لا توجد سجلات هنا بعد."}</div>}
      </div>
    </>}
  </section>;
}
