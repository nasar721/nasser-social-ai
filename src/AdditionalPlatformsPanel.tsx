import { useState } from 'react';
import { ExternalLink, ShieldCheck, LockKeyhole, Instagram, Youtube, Linkedin, Send, Camera, MessageCircle, Globe2, Share2, Copy } from 'lucide-react';

type Platform = {
  name: string;
  purpose: string;
  auth: string;
  portal: string;
  note: string;
  icon: typeof Instagram;
};

const platforms: Platform[] = [
  {
    name: 'Instagram',
    purpose: 'إدارة حساب Instagram الاحترافي ومحتواه المصرح به.',
    auth: 'Meta OAuth / Instagram Platform',
    portal: 'https://developers.facebook.com/docs/instagram-platform/',
    note: 'يتطلب حسابًا مؤهلًا وتطبيق Meta ومراجعة الصلاحيات المطلوبة.',
    icon: Instagram,
  },
  {
    name: 'Threads',
    purpose: 'ربط حساب Threads وإدارة المحتوى وفق واجهة Threads API.',
    auth: 'Threads OAuth',
    portal: 'https://developers.facebook.com/docs/threads/',
    note: 'يحتاج إعداد تطبيق Threads وصلاحياته بصورة مستقلة عن اتصال Facebook الحالي.',
    icon: MessageCircle,
  },
  {
    name: 'LinkedIn',
    purpose: 'ربط ملف أو صفحة تملك صلاحية إدارتها.',
    auth: 'LinkedIn OAuth 2.0',
    portal: 'https://learn.microsoft.com/linkedin/',
    note: 'قد تتطلب واجهات النشر موافقة LinkedIn على المنتجات والصلاحيات.',
    icon: Linkedin,
  },
  {
    name: 'TikTok',
    purpose: 'ربط حساب TikTok واستخدام واجهات المطور المعتمدة.',
    auth: 'TikTok Login Kit / Content Posting API',
    portal: 'https://developers.tiktok.com/',
    note: 'النشر يخضع لأهلية التطبيق ومراجعة TikTok وقيود الحساب.',
    icon: Camera,
  },
  {
    name: 'YouTube',
    purpose: 'ربط قناة YouTube لإدارة بيانات القناة والمحتوى المصرح به.',
    auth: 'Google OAuth 2.0 / YouTube Data API',
    portal: 'https://developers.google.com/youtube/v3',
    note: 'سيكون تفويض YouTube منفصلًا عن تسجيل الدخول إلى التطبيق، دون تغيير جلسة Google الحالية.',
    icon: Youtube,
  },
  {
    name: 'Telegram',
    purpose: 'ربط قناة أو مجموعة عبر بوت تملكه أو تديره.',
    auth: 'Telegram Bot API',
    portal: 'https://core.telegram.org/bots/api',
    note: 'هذا تكامل بوت/قناة، وليس تسجيل دخول إلى حساب Telegram الشخصي.',
    icon: Send,
  },
  {
    name: 'Pinterest',
    purpose: 'ربط حساب Pinterest وإدارة اللوحات والمحتوى المسموح به.',
    auth: 'Pinterest OAuth 2.0',
    portal: 'https://developers.pinterest.com/',
    note: 'يتطلب تطبيق مطور ومراجعة نطاقات الوصول وفق متطلبات Pinterest.',
    icon: Camera,
  },
  {
    name: '1SIGN',
    purpose: 'الحساب المستهدف في 1SIGN: @nasar721؛ تجهيز ربطه بمنظومة NASSER AI.',
    auth: 'بانتظار اعتماد وصول الشركاء إلى API وإصدار بيانات تطبيق رسمية',
    portal: 'https://sign-sm.com/u/nasar721',
    note: 'تم تسجيل اسم الحساب المستهدف. حالة الاتصال: غير موثّق بعد؛ لا تُدخل كلمة المرور هنا ولا تستخدم جلسة المتصفح. يتطلب الربط الآمن موافقة 1SIGN وتفويضًا رسميًا أو بيانات API معتمدة.',
    icon: Globe2,
  },
];

export default function AdditionalPlatformsPanel() {
  const profileUrl = 'https://sign-sm.com/u/nasar721';
  const [shareState, setShareState] = useState<'idle' | 'shared' | 'copied' | 'error'>('idle');

  const shareProfile = async () => {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({ title: '1SIGN - @nasar721', url: profileUrl });
        setShareState('shared');
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(profileUrl);
        setShareState('copied');
        return;
      }
      setShareState('error');
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return;
      setShareState('error');
    }
  };

  return (
    <section className="panel settings-panel" aria-labelledby="additional-platforms-title">
      <div className="panel-head">
        <div>
          <h3 id="additional-platforms-title">الحسابات الاجتماعية الإضافية</h3>
          <p>إدارة المنصات الإضافية ومراجعة حالة التفويض الرسمي لكل حساب.</p>
        </div>
        <span className="tag">8 منصات</span>
      </div>

      <div className="notice">
        <ShieldCheck size={19} />
        <div>
          <b>حماية الاتصالات الحالية</b>
          <span>لن نعيد تفويض Facebook أو X أو Mastodon، ولن نغيّر صلاحياتها أو إعدادات النشر. كل تكامل جديد سيستخدم مسار OAuth أو API مستقلًا.</span>
        </div>
      </div>

      <div className="stats" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
        {platforms.map((platform) => {
          const Icon = platform.icon;
          return (
            <article className="stat" key={platform.name} style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 9 }}>
              <div className="stat-top" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Icon size={19} aria-hidden="true" />
                <b>{platform.name}</b>
                <span className="tag" style={{ marginInlineStart: 'auto' }}>غير مربوط</span>
              </div>
              <p style={{ margin: 0 }}>{platform.purpose}</p>
              <small className="muted">{platform.auth}</small>
              <small>{platform.note}</small>
              {platform.name === '1SIGN' ? (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 'auto' }}>
                  <a className="outline" href={profileUrl} target="_blank" rel="noreferrer">
                    زيارة الملف الشخصي <ExternalLink size={14} />
                  </a>
                  <button className="outline" type="button" onClick={() => { void shareProfile(); }}>
                    <Share2 size={14} /> مشاركة الحساب
                  </button>
                  <button className="outline" type="button" onClick={() => {
                    if (navigator.clipboard?.writeText) {
                      void navigator.clipboard.writeText(profileUrl).then(() => setShareState('copied')).catch(() => setShareState('error'));
                    } else setShareState('error');
                  }}>
                    <Copy size={14} /> نسخ الرابط
                  </button>
                  {shareState !== 'idle' && (
                    <small role="status" aria-live="polite" style={{ width: '100%' }}>
                      {shareState === 'shared' ? 'تم فتح خيارات المشاركة.' : shareState === 'copied' ? 'تم نسخ رابط الحساب.' : 'تعذرت المشاركة أو النسخ في هذا المتصفح.'}
                    </small>
                  )}
                </div>
              ) : (
                <a className="outline" href={platform.portal} target="_blank" rel="noreferrer">
                  بوابة المطور الرسمية <ExternalLink size={14} />
                </a>
              )}
            </article>
          );
        })}
      </div>

      <div className="notice" style={{ marginTop: 14 }}>
        <Globe2 size={19} />
        <div>
          <b>حساب 1SIGN المسجل</b>
          <span>NASER MANSOOR THABET DHAWRAH · @nasar721 · <a href={profileUrl} target="_blank" rel="noreferrer">sign-sm.com/u/nasar721</a>. هذا رابط عام للملف الشخصي، وليس اتصال API أو تفويضًا للحساب.</span>
        </div>
      </div>

      <div className="notice" style={{ marginTop: 14 }}>
        <LockKeyhole size={19} />
        <div>
          <b>لم يبدأ التفويض بعد</b>
          <span>لم تُضَف بيانات تطبيقات المطور أو مفاتيحها ضمن هذا التغيير، ولم يتم التحقق بعد من وجود أسرار مهيأة في الخادم. لذلك لم أضع أزرار اتصال وهمية ولم أطلب منك أسرارًا داخل المحادثة. بعد التحقق من إعداد Client ID وClient Secret أو Bot Token في مخزن أسرار الخادم، يمكن تفعيل OAuth واختباره لكل منصة على حدة.</span>
        </div>
      </div>
    </section>
  );
}
