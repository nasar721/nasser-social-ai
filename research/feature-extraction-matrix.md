# مصفوفة استخراج المميزات — Nasser Social AI

> حالة هذه المرحلة: تحليل وتخطيط فقط. لا نسخ لكود خارجي، لا دمج، لا نشر، ولا تغيير في إعدادات OAuth أو Supabase.

## المستودعات المرجعية الخمسة

| المصدر | الملفات/الوحدات المرشحة للفحص | الميزة المطلوب دراستها | القرار |
|---|---|---|---|
| [Mixpost](https://github.com/inovector/mixpost) | `resources/js/Components/Post/*`, `PostPreview/*`, `Calendar/CalendarPostItem.vue`, `Components/Analytics/*`, `Composables/usePost.js`, `usePostValidator.js`, `usePostVersions.js`, `database/migrations/create_mixpost_tables.php` | تقويم النشر، معاينة خاصة بكل منصة، تحقق قيود المنشور، إصدارات المسودة، التحليلات | مرجع UX وسلوك فقط مبدئيًا؛ ترخيص Mixpost AGPL يتطلب مراجعة قانونية قبل نقل أي كود أو إنشاء مشتق |
| [LangGraph](https://github.com/langchain-ai/langgraph) | `libs/langgraph/langgraph/graph/state.py`, `examples/human_in_the_loop/wait-user-input.ipynb`, `libs/checkpoint-sqlite/`, `libs/checkpoint-postgres/` | تدفق محتوى بحالة محفوظة، مراجعة بشرية قبل النشر، إعادة المحاولة والاستئناف | اعتماد معماري محتمل للخادم؛ لا تشغيل وكيل يرسل منشورات دون موافقة |
| [CrewAI](https://github.com/crewAIInc/crewAI) | `docs/edge/en/concepts/flows.mdx`, `docs/edge/en/concepts/memory.mdx`, `docs/edge/en/learn/human-in-the-loop.mdx`, `docs/edge/en/learn/create-custom-tools.mdx` | تقسيم مهام البحث/الكتابة/التدقيق، الأدوات، الذاكرة، نقاط موافقة بشرية | مقارنة مع LangGraph؛ لا نعتمد الإطارين معًا في الإصدار الأول |
| [Supabase](https://github.com/supabase/supabase) | `packages/supabase-js/`, وثائق Auth/OAuth وEdge Functions وRLS ضمن `apps/docs/content/guides/` | جلسات المستخدم، OAuth، RLS، الوظائف الخادمية، إدارة الأسرار | الاستمرار على Supabase الحالي؛ نراجع التوافق ونحسن الموجود بدل إعادة بناء المصادقة |
| [ERPNext](https://github.com/frappe/erpnext) | `erpnext/accounts/`, `erpnext/stock/`, `erpnext/selling/` | ليس مناسبًا مباشرة للنشر الاجتماعي؛ يستفاد منه فقط في نماذج التقارير/القيود إن ظهرت حاجة | خارج نطاق هذا المشروع |

## المطابقة مع الملفات الحالية

- الواجهة: `src/App.tsx`, `src/ScheduledPostsPanel.tsx`, `src/ReportsPanel.tsx`, `src/InsightsPanel.tsx`, `src/FacebookPanel.tsx`, `src/MastodonPanel.tsx`, `src/XPanel.tsx`.
- الخادم: `supabase/functions/social-scheduler/index.ts`, `content-assistant/index.ts`, `social-reports/index.ts`, ووظائف OAuth الحالية.
- قاعدة البيانات: `supabase/migrations/*`.

## ترتيب التنفيذ المقترح

1. توحيد نموذج المنشور وحالاته ومخرجات التحقق، مع الحفاظ على تكاملات Meta/X/Mastodon الحالية.
2. إضافة معاينة المنصة والتحقق من حدود النص والوسائط قبل جدولة المنشور.
3. إنشاء مرحلة موافقة بشرية واضحة قبل أي عملية نشر، مع سجل تدقيق.
4. تحسين الجدولة وإعادة المحاولة بطريقة idempotent ومنع تكرار النشر.
5. ربط التحليلات بالمصادر الرسمية المتاحة فقط.

## بوابات السلامة

- لا مفاتيح أو رموز OAuth في الواجهة أو ملفات Git.
- لا scraping ولا تجاوز صلاحيات المنصات؛ الالتزام بالـ APIs الرسمية ومراجعاتها.
- لا تفعيل نشر تلقائي جديد قبل اختبارات sandbox ومراجعة صلاحيات كل منصة.
- Mixpost AGPL: لا نقل أو اشتقاق كود قبل حسم التزامات الترخيص.

## الاختبارات المطلوبة قبل أي دمج لاحق

اختبارات وحدات لحالات الجدولة والتوقيت والمنطقة الزمنية، اختبارات منع التكرار، اختبارات صلاحيات RLS، اختبار OAuth state/PKCE، واختبار فشل مزود المنصة.