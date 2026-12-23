# خطة استخراج المميزات — Nasser Social AI

## مراجع عامة
- Mixpost: دراسة بنية مزودي Meta/Twitter/Mastodon في `src/SocialProviders/`، ومهمة النشر `src/Jobs/AccountPublishPostJob.php`، والجدولة `src/Schedule.php`. الترخيص AGPL-3.0؛ نعتمد الأنماط المعمارية فقط حتى مراجعة قانونية، ولا ننسخ الكود.
- Supabase: الاعتماد على SDK والوثائق الرسمية وRLS وEdge Functions؛ لا نسخ أجزاء من المنصة.

## نقاط الربط في هذا المشروع
- `src/FacebookPanel.tsx`
- `src/XPanel.tsx`
- `src/MastodonPanel.tsx`
- `src/ScheduledPostsPanel.tsx`
- `src/InsightsPanel.tsx` و`src/ReportsPanel.tsx`
- `src/supabase.ts`
- `supabase/functions/` و`supabase/migrations/`

## نطاق التطوير المقترح
1. واجهة Provider موحدة مع إبقاء OAuth الرسمي لكل منصة مستقلاً.
2. دورة حالة للنشر: draft → scheduled → publishing → published/failed/cancelled.
3. Idempotency keys ومنع التكرار، مع إعادة محاولة محدودة وسجل تدقيق.
4. حفظ الأسرار على الخادم فقط، وفحص JWT وRLS وحدود المعدل.
5. فصل مؤشرات API الرسمية عن البيانات المستوردة مع توثيق المصدر.

## اختبارات القبول
- اختبارات صلاحيات المستخدم والصفحة قبل النشر.
- اختبار عدم تكرار المنشور عند إعادة المحاولة.
- اختبار انتهاء/إبطال OAuth وفشل الشبكة.
- اختبارات RLS وعدم تسرب بيانات مستخدم إلى آخر.
- لا نشر تلقائي فعلي قبل اختبار Sandbox/حسابات مصرح بها وموافقة بشرية.

**الحالة:** خطة فقط؛ لم يتم تعديل وحدات التطبيق أو إجراء نشر.
