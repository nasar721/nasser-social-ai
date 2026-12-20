import { useCallback, useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { supabase } from './supabase';

type Account = {
  id: string;
  display_name: string;
  external_account_id: string;
  connection_status: string;
  connected_at: string | null;
  acct?: string;
  avatar?: string | null;
  url?: string | null;
};

export default function MastodonPanel({ user }: { user: User | null }) {
  const [instance, setInstance] = useState('https://mastodon.social');
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('سجّل الدخول أولًا لعرض الحسابات المرتبطة.');

  const refresh = useCallback(async () => {
    if (!user) {
      setAccounts([]);
      setStatus('سجّل الدخول أولًا لربط حساب Mastodon.');
      return;
    }
    setBusy(true);
    const { data, error } = await supabase.functions.invoke('mastodon-oauth', {
      body: { action: 'status' },
    });
    setBusy(false);
    if (error) {
      setStatus('تعذر جلب حالة الربط. تحقق من تسجيل الدخول ثم أعد المحاولة.');
      return;
    }
    const list = Array.isArray(data?.accounts) ? data.accounts as Account[] : [];
    const enriched = await Promise.all(list.map(async account => {
      const { data: profileData } = await supabase.functions.invoke('mastodon-oauth', {
        body: { action: 'profile', account_id: account.id },
      });
      const profile = profileData?.profile;
      return profile ? {
        ...account,
        display_name: profile.display_name || account.display_name,
        acct: profile.acct || profile.username || '',
        avatar: profile.avatar || profile.avatar_static || null,
        url: profile.url || null,
      } : account;
    }));
    setAccounts(enriched);
    setStatus(list.length ? 'تم العثور على حسابات مرتبطة.' : 'لا يوجد حساب Mastodon مرتبط حتى الآن.');
  }, [user?.id]);

  useEffect(() => { void refresh(); }, [refresh]);

  async function connect() {
    if (!user) {
      setStatus('سجّل الدخول إلى التطبيق أولًا.');
      return;
    }
    let normalized = instance.trim();
    if (!/^https:\/\//i.test(normalized)) normalized = 'https://' + normalized;
    try {
      const parsed = new URL(normalized);
      if (parsed.protocol !== 'https:' || parsed.pathname !== '/' || parsed.search || parsed.hash) {
        throw new Error('invalid');
      }
      normalized = parsed.origin;
    } catch {
      setStatus('أدخل عنوان خادم صحيحًا يبدأ بـ https://');
      return;
    }
    setBusy(true);
    const { data, error } = await supabase.functions.invoke('mastodon-oauth', {
      body: { action: 'start', instance_url: normalized },
    });
    setBusy(false);
    if (error || !data?.authorization_url) {
      setStatus('تعذر بدء التفويض. تحقق من إعدادات OAuth في الخادم.');
      return;
    }
    window.location.assign(data.authorization_url);
  }

  async function disconnect(accountId: string) {
    if (!window.confirm('هل تريد فصل حساب Mastodon هذا؟')) return;
    setBusy(true);
    const { error } = await supabase.functions.invoke('mastodon-oauth', {
      body: { action: 'disconnect', account_id: accountId },
    });
    setBusy(false);
    if (error) {
      setStatus('تعذر فصل الحساب. أعد المحاولة.');
      return;
    }
    setStatus('تم فصل الحساب.');
    await refresh();
  }

  return <section className="panel settings-panel" style={{ marginBottom: 18 }}>
    <h3>Mastodon</h3>
    <p>اربط حسابك بتفويض رسمي. لا تطلب هذه العملية كلمة مرور Mastodon داخل التطبيق.</p>
    <div className="settings-actions">
      <input type="url" value={instance} onChange={e => setInstance(e.target.value)} placeholder="https://mastodon.social" aria-label="عنوان خادم Mastodon" />
      <button className="primary" disabled={busy || !user} onClick={() => void connect()}>
        {busy ? 'جارٍ التنفيذ...' : 'ربط حساب Mastodon'}
      </button>
      <button className="outline" disabled={busy || !user} onClick={() => void refresh()}>تحديث الحالة</button>
    </div>
    <span className="status">{status}</span>
    {accounts.map(account => <div className="post-row" key={account.id}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        {account.avatar && <img src={account.avatar} alt="صورة حساب Mastodon" referrerPolicy="no-referrer" style={{ width: 48, height: 48, borderRadius: '50%', objectFit: 'cover' }} />}
        <div>
          <b>{account.display_name}</b>
          {account.acct && <p dir="ltr">@{account.acct}</p>}
          <p>{account.connection_status === 'connected' ? 'متصل' : 'غير متصل'}</p>
          {account.url && <a href={account.url} target="_blank" rel="noreferrer">عرض الملف الشخصي</a>}
        </div>
      </div>
      <button className="outline danger" disabled={busy} onClick={() => void disconnect(account.id)}>فصل الحساب</button>
    </div>)}
  </section>;
}
