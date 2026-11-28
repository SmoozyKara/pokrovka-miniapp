import { useEffect, useState, type FormEvent } from 'react';
import { api, showError } from './adminApi';
import { buttonText, type TheaterSettings } from './theater';

type ShowStats = { id: number; title: string; demo: boolean; views: number; clicks: number };
const number = new Intl.NumberFormat('ru-RU');

export function AdminStats() {
  const [days, setDays] = useState('7');
  return <section aria-labelledby="stats-title">
    <h2 id="stats-title">Статистика</h2>
    <div className="month-filter">
      <label htmlFor="stats-days">Период</label>
      <select id="stats-days" value={days} onChange={event => setDays(event.target.value)}>
        <option value="7">Последние 7 дней</option>
        <option value="30">Последние 30 дней</option>
      </select>
    </div>
    <p className="metadata">Период включает сегодняшний день по Москве. Клики показывают переходы к покупке.</p>
    <StatsResults key={days} days={days} />
  </section>;
}

function StatsResults({ days }: { days: string }) {
  const [rows, setRows] = useState<ShowStats[]>();
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    api<ShowStats[]>('/stats?days=' + days, { signal: controller.signal }).then(setRows).catch(error => {
      if (!controller.signal.aborted) setError(showError(error));
    });
    return () => controller.abort();
  }, [days, attempt]);

  if (error) return <>
    <p role="alert">{error}</p>
    <button onClick={() => { setError(''); setAttempt(n => n + 1); }}>Повторить</button>
  </>;
  if (!rows) return <p role="status">Загружаем статистику…</p>;
  if (!rows.length) return <p className="feedback">Добавьте спектакль, чтобы увидеть статистику.</p>;

  const top = rows.filter(row => row.views || row.clicks).slice(0, 6);
  const maximum = top.reduce((max, row) => Math.max(max, row.views, row.clicks), 1);
  const title = (row: ShowStats) => row.demo ? row.title + ' · демо' : row.title;
  return <>
    {top.length === 0 ? <p className="feedback">За этот период событий пока нет.</p> :
      <figure className="stats-chart" aria-labelledby="activity-chart">
        <figcaption id="activity-chart">До шести спектаклей с активностью</figcaption>
        <ul>
          {top.map(row => <li key={row.id}>
            <strong>{title(row)}</strong>
            <div className="stats-series"><span>Просмотры <b>{number.format(row.views)}</b></span>
              <div className="stats-track" aria-hidden="true"><div style={{ width: (row.views / maximum) * 100 + '%' }} /></div>
            </div>
            <div className="stats-series"><span>Клики «Купить» <b>{number.format(row.clicks)}</b></span>
              <div className="stats-track stats-clicks" aria-hidden="true"><div style={{ width: (row.clicks / maximum) * 100 + '%' }} /></div>
            </div>
          </li>)}
        </ul>
      </figure>}
    <table className="stats-table">
      <caption>Статистика по всем спектаклям</caption>
      <thead><tr><th scope="col">Спектакль</th><th scope="col">Просмотры</th><th scope="col">Клики</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.id}>
        <th scope="row">{title(row)}</th><td>{number.format(row.views)}</td><td>{number.format(row.clicks)}</td>
      </tr>)}</tbody>
    </table>
  </>;
}

export function AdminSettings({ csrf, onPasswordChanged }: { csrf: string; onPasswordChanged: () => void }) {
  const [settings, setSettings] = useState<TheaterSettings>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    api<TheaterSettings>('/settings', { signal: controller.signal }).then(setSettings).catch(error => {
      if (!controller.signal.aborted) setError(showError(error));
    });
    return () => controller.abort();
  }, []);

  function change(key: keyof TheaterSettings, value: string) {
    setSettings(previous => previous && { ...previous, [key]: value });
  }

  async function submit(event: FormEvent<HTMLFormElement>, password: boolean) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const current = String(form.get('current') ?? '');
    const next = String(form.get('next') ?? '');
    setError('');
    setNotice('');
    if (password && next !== form.get('confirm')) {
      setError('Новые пароли не совпадают');
      return;
    }
    setBusy(true);
    try {
      const response = await api<TheaterSettings>(password ? '/password' : '/settings', {
        method: password ? 'POST' : 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
        body: JSON.stringify(password ? { current, next } : settings),
      });
      if (password) onPasswordChanged();
      else {
        setSettings(response);
        setNotice('Настройки сохранены');
      }
    } catch (error) {
      setError(showError(error));
    } finally {
      setBusy(false);
    }
  }

  return <section aria-labelledby="settings-title">
    <h2 id="settings-title">Настройки театра</h2>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {!settings && !error && <p role="status">Загружаем настройки…</p>}
    {settings && <form className="admin-form" onSubmit={event => void submit(event, false)}>
      <fieldset disabled={busy}>
        <label>Название театра<input required maxLength={80} value={settings.name} onChange={e => change('name', e.target.value)} /></label>
        <label>Акцентный цвет<input type="color" value={settings.accent} onChange={e => change('accent', e.target.value)} />
          <small>{settings.accent} · цвет кнопок в афише</small>
        </label>
        <span className="color-preview" style={{ background: settings.accent, color: buttonText(settings.accent) }}>Пример кнопки</span>
        <label>Текст внизу афиши<textarea maxLength={500} rows={3} value={settings.footer} onChange={e => change('footer', e.target.value)} /></label>
        <label>Контакты<textarea maxLength={500} rows={3} value={settings.contacts} onChange={e => change('contacts', e.target.value)} /></label>
        <div><button>Сохранить настройки</button></div>
      </fieldset>
    </form>}
    <h2>Смена пароля</h2>
    <p className="metadata">После смены пароля потребуется войти заново.</p>
    <form className="admin-form" onSubmit={event => void submit(event, true)}>
      <fieldset disabled={busy}>
        <label>Текущий пароль<input name="current" type="password" autoComplete="current-password" required /></label>
        <label>Новый пароль<input name="next" type="password" autoComplete="new-password" required minLength={12} />
          <small>От 12 до 72 байт. Для латиницы и цифр это 12–72 символа.</small>
        </label>
        <label>Повторите новый пароль<input name="confirm" type="password" autoComplete="new-password" required minLength={12} /></label>
        <div><button>Сменить пароль</button></div>
      </fieldset>
    </form>
  </section>;
}
