import { useEffect, useState, type FormEvent } from 'react';

import { AdminError, api, showError } from './adminApi';
import { AdminSettings, AdminStats } from './AdminOverview';

type Show = {
  id: number; slug: string; title: string; description: string; posterUrl: string;
  duration: number; age: number; stage: string; tags: string; director: string;
  cast: string; hidden: boolean; demo: boolean;
};
type Session = {
  id: number; dateTime: string; stage: string; price: number;
  status: string; ticketEmbed: string; ticketUrl: string;
};
const emptyShow: Show = { id: 0, slug: '', title: '', description: '', posterUrl: '', duration: 90, age: 12,
  stage: '', tags: '', director: '', cast: '', hidden: false, demo: false };
const emptySession: Session = { id: 0, dateTime: '', stage: '', price: 0, status: 'available', ticketEmbed: '', ticketUrl: '' };
const statuses: Record<string, string> = { available: 'Есть билеты', limited: 'Мало билетов', sold_out: 'Нет билетов' };

export function Admin() {
  const [csrf, setCSRF] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ csrf: string }>('/session').then(data => setCSRF(data.csrf))
      .catch(error => {
        if (!(error instanceof AdminError && error.status === 401)) setError(showError(error));
      }).finally(() => setLoading(false));
  }, []);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const data = await api<{ csrf: string }>('/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Admin-Login': '1' },
        body: JSON.stringify({ username: fields.get('username'), password: fields.get('password') }),
      });
      setCSRF(data.csrf);
    } catch (error) {
      setError(showError(error));
    } finally {
      setBusy(false);
    }
  }

  return <main className="shell admin-shell mx-auto max-w-4xl">
    <header className="admin-header">
      <h1>Админка театра</h1>
      <a href="/">К афише</a>
    </header>
    {error && <p role="alert">{error}</p>}
    {loading ? <p role="status">Проверяем вход…</p> : csrf
      ? <AdminWorkspace csrf={csrf} onLogout={() => setCSRF(undefined)} />
      : <form className="admin-form admin-login" onSubmit={signIn}>
        <label>Логин<input name="username" autoComplete="username" required /></label>
        <label>Пароль<input name="password" type="password" autoComplete="current-password" required /></label>
        <button disabled={busy}>{busy ? 'Входим…' : 'Войти'}</button>
      </form>}
  </main>;
}

function AdminWorkspace({ csrf, onLogout }: { csrf: string; onLogout: () => void }) {
  const [section, setSection] = useState('shows');
  const [notice, setNotice] = useState('');
  const [signingOut, setSigningOut] = useState(false);

  async function signOut() {
    setSigningOut(true);
    try {
      await api('/logout', { method: 'POST', headers: { 'X-CSRF-Token': csrf } });
      onLogout();
    } catch (error) {
      if (error instanceof AdminError && error.status === 401) onLogout();
      else setNotice(showError(error));
    } finally {
      setSigningOut(false);
    }
  }

  return <>
    <nav className="admin-actions admin-nav" aria-label="Разделы админки">
      {[['shows', 'Спектакли'], ['stats', 'Статистика'], ['settings', 'Настройки']].map(([value, label]) =>
        <button key={value} type="button" aria-pressed={section === value}
          className={section === value ? '' : 'admin-secondary'} onClick={() => setSection(value)}>{label}</button>)}
      <button type="button" className="admin-secondary" disabled={signingOut} onClick={() => void signOut()}>Выйти</button>
    </nav>
    {notice && <p role="alert">{notice}</p>}
    <div hidden={section !== 'shows'}><Editor csrf={csrf} onLogout={onLogout} /></div>
    {section === 'stats' && <AdminStats />}
    {section === 'settings' && <AdminSettings csrf={csrf} onPasswordChanged={onLogout} />}
  </>;
}

function Editor({ csrf, onLogout }: { csrf: string; onLogout: () => void }) {
  const [shows, setShows] = useState<Show[]>([]);
  const [show, setShow] = useState<Show>();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [draft, setDraft] = useState<Session>();
  const [draftForm, setDraftForm] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  function report(error: unknown) {
    if (error instanceof AdminError && error.status === 401) {
      onLogout();
      return;
    }
    setError(showError(error));
  }

  useEffect(() => {
    api<Show[]>('/shows').then(setShows).catch(report);
  }, []);

  function change<K extends keyof Show>(key: K, value: Show[K]) {
    setShow(current => current ? { ...current, [key]: value } : current);
  }

  function changeSession<K extends keyof Session>(key: K, value: Session[K]) {
    setDraft(current => current ? { ...current, [key]: value } : current);
  }

  function mutation<T>(path: string, method: string, body?: Show | Session) {
    return api<T>(path, {
      method, headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: body ? JSON.stringify(body) : undefined,
    });
  }

  async function run(action: () => Promise<void>, success = '') {
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await action();
      setMessage(success);
    } catch (error) {
      report(error);
    } finally {
      setBusy(false);
    }
  }

  function select(item?: Show) {
    void run(async () => {
      const list = item ? await api<Session[]>('/shows/' + item.id + '/performances') : [];
      setSessions(list);
      setDraft(undefined);
      setShow(item ?? { ...emptyShow });
    });
  }

  async function saveShow() {
    if (!show) return;
    const id = show.id || (await mutation<{ id: number }>('/shows', 'POST', show)).id;
    if (show.id) await mutation('/shows/' + id, 'PUT', show);
    const updated = await api<Show[]>('/shows');
    setShows(updated);
    setShow(updated.find(item => item.id === id));
  }

  function removeShow() {
    if (!show?.id || !window.confirm('Удалить спектакль вместе с сеансами и статистикой?')) return;
    void run(async () => {
      await mutation('/shows/' + show.id, 'DELETE');
      setShow(undefined);
      setSessions([]);
      setDraft(undefined);
      setShows(await api<Show[]>('/shows'));
    }, 'Спектакль удалён');
  }

  function upload(file?: File) {
    if (!file) return;
    void run(async () => {
      if (file.size > 5 * 1024 * 1024) throw new AdminError('Файл должен быть не больше 5 МБ', 400);
      const data = await api<{ posterUrl: string }>('/poster', {
        method: 'POST', headers: { 'X-CSRF-Token': csrf }, body: file,
      });
      change('posterUrl', data.posterUrl);
    }, 'Постер загружен. Сохраните спектакль.');
  }

  const sessionPath = show?.id ? '/shows/' + show.id + '/performances' : '';

  function editSession(item: Session) {
    setDraft(item);
    setDraftForm(form => form + 1);
  }

  async function saveSession(dateTime: string) {
    if (!draft || !sessionPath) return;
    await mutation(sessionPath + (draft.id ? '/' + draft.id : ''), draft.id ? 'PUT' : 'POST', { ...draft, dateTime });
    setDraft(undefined);
    setSessions(await api<Session[]>(sessionPath));
  }

  function removeSession(item: Session) {
    if (!window.confirm('Удалить этот сеанс?')) return;
    void run(async () => {
      await mutation(sessionPath + '/' + item.id, 'DELETE');
      if (draft?.id === item.id) setDraft(undefined);
      setSessions(await api<Session[]>(sessionPath));
    }, 'Сеанс удалён');
  }

  return <>
    <div className="admin-actions">
      <button disabled={busy} onClick={() => select()}>Добавить спектакль</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    <ul className="admin-list">
      {shows.map(item => <li key={item.id}>
        <button type="button" className="admin-secondary" disabled={busy} onClick={() => select(item)}>
          {item.title}{item.hidden ? ' · скрыт' : ''}{item.demo ? ' · демо' : ''}
        </button>
      </li>)}
    </ul>
    {show && <>
      <h2>{show.id ? 'Редактирование спектакля' : 'Новый спектакль'}</h2>
      <form className="admin-form" onSubmit={event => { event.preventDefault(); void run(saveShow, 'Спектакль сохранён'); }}>
        <fieldset disabled={busy}>
          <label>Название<input required maxLength={150} value={show.title} onChange={e => change('title', e.target.value)} /></label>
          <label>Описание<textarea rows={4} value={show.description} onChange={e => change('description', e.target.value)} /></label>
          <div className="admin-fields">
            <label>Длительность, мин<input required type="number" min="1" max="1440" value={show.duration} onChange={e => change('duration', Number(e.target.value))} /></label>
            <label>Возраст<input required type="number" min="0" max="18" value={show.age} onChange={e => change('age', Number(e.target.value))} /></label>
          </div>
          <label>Сцена<input value={show.stage} onChange={e => change('stage', e.target.value)} /></label>
          <label>Теги<input value={show.tags} onChange={e => change('tags', e.target.value)} /><small>Разделяйте теги запятой</small></label>
          <label>Режиссёр<input value={show.director} onChange={e => change('director', e.target.value)} /></label>
          <label>Актёры<input value={show.cast} onChange={e => change('cast', e.target.value)} /></label>
          <label>Постер<input type="file" accept="image/jpeg,image/png" onChange={e => upload(e.target.files?.[0])} /><small>JPEG или PNG, до 5 МБ</small></label>
          {show.posterUrl && <div>
            <img className="admin-poster" src={show.posterUrl} alt="Предпросмотр постера" />
            <button type="button" className="admin-secondary" onClick={() => change('posterUrl', '')}>Убрать постер</button>
          </div>}
          <label className="admin-checkbox"><input type="checkbox" checked={show.hidden} onChange={e => change('hidden', e.target.checked)} /> Скрыть спектакль из афиши</label>
          <div className="admin-actions">
            <button>Сохранить спектакль</button>
            {show.id !== 0 && <>
              <a href={'/admin/preview/' + show.slug} target="_blank" rel="noopener">Как это увидит зритель</a>
              <button type="button" className="admin-secondary" onClick={removeShow}>Удалить спектакль</button>
            </>}
          </div>
        </fieldset>
      </form>
    </>}
    {show && show.id !== 0 && <section className="admin-sessions" aria-label="Сеансы">
      <h2>Сеансы</h2>
      <p className="metadata">Даты и время указываются по Москве.</p>
      <div className="admin-actions"><button disabled={busy} onClick={() => editSession({ ...emptySession, stage: show.stage })}>Добавить сеанс</button></div>
      {sessions.length === 0 && <p>Сеансов пока нет.</p>}
      <ul className="admin-list">
        {sessions.map(item => <li key={item.id}>
          <strong>{item.dateTime.replace('T', ' ')}</strong> · {item.price / 100} ₽ · {statuses[item.status]}
          <div className="admin-actions">
            <button className="admin-secondary" disabled={busy} onClick={() => editSession(item)}>Изменить сеанс</button>
            <button className="admin-secondary" disabled={busy} onClick={() => editSession({ ...item, id: 0, dateTime: '' })}>Дублировать сеанс</button>
            <button className="admin-secondary" disabled={busy} onClick={() => removeSession(item)}>Удалить сеанс</button>
          </div>
        </li>)}
      </ul>
      {draft && <form className="admin-form" key={draftForm} onSubmit={event => {
        event.preventDefault();
        const dateTime = String(new FormData(event.currentTarget).get('dateTime') ?? '');
        void run(() => saveSession(dateTime), 'Сеанс сохранён');
      }}>
        <h2>{draft.id ? 'Изменение сеанса' : 'Новый сеанс'}</h2>
        <fieldset disabled={busy}>
          <label>Дата и время<input required type="datetime-local" name="dateTime" defaultValue={draft.dateTime} /></label>
          <label>Сцена<input value={draft.stage} onChange={e => changeSession('stage', e.target.value)} /></label>
          <label>Цена, ₽<input required type="number" min="0" max="1000000" step="0.01" value={draft.price / 100} onChange={e => changeSession('price', Math.round(Number(e.target.value) * 100))} /></label>
          <label>Статус<select value={draft.status} onChange={e => changeSession('status', e.target.value)}>
            {Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <label>Виджет<textarea rows={3} value={draft.ticketEmbed} onChange={e => changeSession('ticketEmbed', e.target.value)} /><small>HTTPS-ссылка или HTML-код от билетной системы</small></label>
          <label>Прямая ссылка на покупку<input type="url" value={draft.ticketUrl} onChange={e => changeSession('ticketUrl', e.target.value)} /><small>Обязательна, если выше вставлен HTML</small></label>
          <div className="admin-actions"><button>Сохранить сеанс</button><button className="admin-secondary" type="button" onClick={() => setDraft(undefined)}>Отмена</button></div>
        </fieldset>
      </form>}
    </section>}
  </>;
}
