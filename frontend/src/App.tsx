import { useEffect, useRef, useState, type CSSProperties } from 'react';

import { fetchTicket, recordShowView, TicketDialog } from './Tickets';
import { DemoCheckout } from './DemoCheckout';
import { clearTelegramMain, showTelegramBack, ticketTap } from './telegram';

import { buttonText, type TheaterSettings } from './theater';
import { demoPoster } from './demoPosters';
import wordmark from './media/pokrovka-wordmark.png';

type Show = { slug: string; title: string; posterUrl: string; age: number; demo: boolean };
type Card = Show & { director: string; nextAt: number; priceFrom: number | null };
type Performance = {
  id: number;
  canBuy: boolean;
  startsAt: number;
  stage: string;
  price: number;
  status: 'available' | 'limited' | 'sold_out';
};
type Detail = Show & {
  description: string;
  duration: number;
  stage: string;
  tags: string[];
  director: string;
  cast: string;
  performances: Performance[];
};
type Result<T> = { kind: 'loading' | 'error' | 'missing' } | { kind: 'ready'; data: T };

const zone = 'Europe/Moscow';
const date = new Intl.DateTimeFormat('ru-RU', { timeZone: zone, day: 'numeric', month: 'long', year: 'numeric' });
const shortDate = new Intl.DateTimeFormat('ru-RU', { timeZone: zone, day: '2-digit', month: '2-digit' });
const weekday = new Intl.DateTimeFormat('ru-RU', { timeZone: zone, weekday: 'short' });
const clock = new Intl.DateTimeFormat('ru-RU', { timeZone: zone, hour: '2-digit', minute: '2-digit' });
const money = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', minimumFractionDigits: 0 });
const statusLabels = { available: 'Есть билеты', limited: 'Мало билетов', sold_out: 'Нет билетов' };

function useCatalog<T>(url: string) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result<T>>({ kind: 'loading' });

  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    let active = true;
    const timeout = window.setTimeout(() => controller.abort(), 8000);

    async function load() {
      try {
        const response = await fetch(url, { signal: controller.signal });
        if (response.status === 404) {
          if (active) setResult({ kind: 'missing' });
          return;
        }
        if (!response.ok) throw new Error('Ошибка API');
        const data: T = await response.json();
        if (active) setResult({ kind: 'ready', data });
      } catch {
        if (active) setResult({ kind: 'error' });
      } finally {
        window.clearTimeout(timeout);
      }
    }

    void load();
    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, [url, attempt]);

  return {
    result,
    retry: () => {
      setResult({ kind: 'loading' });
      setAttempt(value => value + 1);
    },
  };
}

function Poster({ show }: { show: Show }) {
  const [failed, setFailed] = useState(false);
  if (show.posterUrl && !failed) {
    return <img className="poster" src={show.posterUrl} alt="" decoding="async" onError={() => setFailed(true)} />;
  }
  const demo = show.demo ? demoPoster(show.slug) : undefined;
  if (demo) return <div className="poster demo-poster" aria-hidden="true">
    <div className="demo-poster-scene" data-sheet={demo.sheet} style={demo.style} />
  </div>;
  return <div className="poster poster-fallback" aria-hidden="true"><span>Покровка.Театр</span></div>;
}

function Feedback({ kind, retry, back }: { kind: string; retry: () => void; back: string }) {
  if (kind === 'loading') return <p className="feedback" role="status">Загружаем…</p>;
  if (kind === 'missing') return <p className="feedback" role="status">Спектакль не найден. <a href={back}>К афише</a></p>;
  return <div className="feedback">
    <p role="alert">Не удалось загрузить данные. Проверьте подключение и попробуйте снова.</p>
    <button type="button" onClick={retry}>Повторить</button>
  </div>;
}

const monthLabel = new Intl.DateTimeFormat('ru-RU', { timeZone: zone, year: 'numeric', month: 'long' });
const socials = [
  { name: 'Telegram', url: 'https://t.me/pokrovkateatr', icon: 'telegram' },
  { name: 'ВКонтакте', url: 'https://vk.com/pokrovkateatr', icon: 'vk' },
  { name: 'MAX', url: 'https://max.ru/id7701045549_gos', icon: 'max' },
];

function catalogPrice(price: number | null) {
  return price === null ? 'Нет билетов' : 'от ' + money.format(price / 100);
}

function CatalogResults({ month }: { month: string }) {
  const query = month ? '?' + new URLSearchParams({ month }) : '';
  const { result, retry } = useCatalog<Card[]>('/api/shows' + query);
  const shows = result.kind === 'ready' ? result.data : undefined;
  const [priceUnits, setPriceUnits] = useState<number>();

  useEffect(() => {
    if (!shows?.length) return;
    const context = document.createElement('canvas').getContext('2d');
    if (!context) return;
    const labels = shows.map(show => catalogPrice(show.priceFrom));
    let active = true;

    const measure = () => {
      if (!active) return;
      context.font = '800 100px Manrope, Arial, sans-serif';
      const longestPrice = labels.reduce((width, label) =>
        Math.max(width, context.measureText(label).width), 1);
      setPriceUnits(longestPrice / 100);
    };

    measure();
    void document.fonts.ready.then(measure);
    return () => { active = false; };
  }, [shows]);

  if (result.kind !== 'ready') return <Feedback kind={result.kind} retry={retry} back="/" />;
  if (result.data.length === 0) return <p className="feedback" role="status">На выбранные даты спектаклей пока нет.</p>;
  return <ul className="catalog-grid" style={{ '--ticket-price-units': priceUnits } as CSSProperties}>
      {result.data.map(show => {
        return (
          <li key={show.slug}>
            <a className="show-card" href={'/shows/' + encodeURIComponent(show.slug) + query}>
              <div className="ticket-art" aria-hidden="true"><Poster show={show} /></div>
              <div className="ticket-main">
                <div className="card-facts">
                  <div className="card-timing">
                    <time dateTime={new Date(show.nextAt * 1000).toISOString()} aria-label={date.format(show.nextAt * 1000)}>
                      {shortDate.format(show.nextAt * 1000).replace('.', '/')}
                    </time>
                    <span>{weekday.format(show.nextAt * 1000)}, {clock.format(show.nextAt * 1000)}</span>
                  </div>
                  <span className="rating">{show.age}+</span>
                </div>
                <div className="card-heading">
                  <h2>{show.title}</h2>
                  <p className="card-director" title={show.director || undefined}>
                    {show.director ? 'Режиссёр — ' + show.director : 'Режиссёр не указан'}
                  </p>
                </div>
              </div>
              <div className="ticket-stub">
                <span className="action-label">
                  {show.priceFrom === null ? <span className="ticket-details-label">О спектакле</span> : <>
                    <span className="sr-only">Билеты</span>
                    <span className="ticket-letters" aria-hidden="true">
                      {[...'БИЛЕТЫ'].map(letter => <span key={letter}>{letter}</span>)}
                    </span>
                  </>}
                </span>
                <span className="card-price"><span>{catalogPrice(show.priceFrom)}</span></span>
              </div>
            </a>
          </li>
        );
      })}
    </ul>;
}

function ShowPage({ slug, back, telegram, preview }: { slug: string; back: string; telegram: boolean; preview: boolean }) {
  const { result, retry } = useCatalog<Detail>((preview ? '/api/admin/preview/' : '/api/shows/') + encodeURIComponent(slug));
  const show = result.kind === 'ready' ? result.data : undefined;
  const viewed = useRef(false);
  const firstAvailableSession = useRef<HTMLButtonElement>(null);
  const [pending, setPending] = useState<number | null>(null);
  const [ticketError, setTicketError] = useState('');
  const [checkout, setCheckout] = useState<{ widget: Awaited<ReturnType<typeof fetchTicket>>; session: Performance }>();
  const firstAvailable = show?.performances.find(item => item.canBuy);

  useEffect(() => {
    if (!show || preview) return;
    if (!viewed.current) {
      viewed.current = true;
      recordShowView(show.slug);
    }
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) recordShowView(show.slug);
    };
    window.addEventListener('pageshow', restored);
    return () => window.removeEventListener('pageshow', restored);
  }, [show, preview]);

  useEffect(() => {
    if (!telegram) return;
    return showTelegramBack(() => {
      if (checkout) setCheckout(undefined);
      else window.location.assign(back);
    });
  }, [telegram, back, checkout]);

  function goToSessions() {
    const target = firstAvailableSession.current;
    if (!target) return;
    const rect = target.getBoundingClientRect();
    if (rect.top < 0 || rect.bottom > window.innerHeight) {
      const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
      target.closest('li')?.scrollIntoView({ behavior, block: 'center' });
    }
    target.focus({ preventScroll: true });
  }

  async function buy(item: Performance) {
    if (pending !== null) return;
    setPending(item.id);
    setTicketError('');
    ticketTap();
    try {
      const widget = await fetchTicket(item.id);
      setCheckout({ widget, session: item });
    } catch (error) {
      setTicketError(error instanceof Error && error.name === 'Error'
        ? error.message : 'Не удалось открыть покупку. Попробуйте ещё раз.');
    } finally {
      setPending(null);
    }
  }

  if (result.kind !== 'ready' || !show) return <Feedback kind={result.kind} retry={retry} back={back} />;

  return <>
    <a className="back-link" href={back}>{preview ? 'К админке' : 'К афише'}</a>
    {preview && <p className="demo-note">Предпросмотр для сотрудника театра</p>}
    <article className="show-detail">
      <div className="detail-intro">
        <div className="detail-heading">
          {show.tags?.length > 0 && <p className="show-tag">{show.tags.join(' · ')}</p>}
          <h1>{show.title}</h1>
          <p className="metadata">{[show.age + '+', show.duration + ' мин', show.stage].filter(Boolean).join(' · ')}</p>
          {show.performances[0] && <>
            <p className="next-performance">Ближайший сеанс · {date.format(show.performances[0].startsAt * 1000)}</p>
            {firstAvailable && !preview && <button type="button" className="choose-session"
              aria-controls="show-sessions" onClick={goToSessions}>Выбрать сеанс <span aria-hidden="true">↓</span></button>}
          </>}
        </div>
        <Poster show={show} />
      </div>
      <section className="sessions" id="show-sessions" aria-labelledby="sessions">
        <h2 id="sessions">Сеансы</h2>
        <p className="metadata">Время московское</p>
        {ticketError && <p role="alert">{ticketError}</p>}
        {show.performances.length === 0 ? <p>Новых сеансов пока нет.</p> : <ul>
          {show.performances.map(item => <li key={item.id}>
            <div>
              <strong>{date.format(item.startsAt * 1000)} · {clock.format(item.startsAt * 1000)}</strong>
              {(item.stage || show.stage) && <p className="metadata">{item.stage || show.stage}</p>}
            </div>
            <div className="session-price">
              <strong>{money.format(item.price / 100)}</strong>
              <p className="availability" data-status={item.status}>{statusLabels[item.status]}</p>
              {item.canBuy && <button type="button" disabled={preview || pending !== null}
                ref={item.id === firstAvailable?.id ? firstAvailableSession : undefined}
                onClick={() => void buy(item)}>
                {pending === item.id ? 'Открываем…' : 'Купить билет'}
              </button>}
            </div>
          </li>)}
        </ul>}
      </section>
      {(show.description || show.director || show.cast) && <section className="about-show" aria-labelledby="about-show">
        <h2 id="about-show">О спектакле</h2>
        {show.description && <p className="description">{show.description}</p>}
        {show.director && <p><strong>Режиссёр</strong> — {show.director}</p>}
        {show.cast && <p><strong>В ролях</strong> — {show.cast}</p>}
      </section>}
    </article>
    {checkout && (checkout.widget.demo
      ? <DemoCheckout seats={checkout.widget.seats} show={show.title} session={checkout.session}
          dateTime={date.format(checkout.session.startsAt * 1000) + ' · ' + clock.format(checkout.session.startsAt * 1000)}
          formatMoney={kopecks => money.format(kopecks / 100)} onClose={() => setCheckout(undefined)} />
      : <TicketDialog widget={checkout.widget} onClose={() => setCheckout(undefined)} />)}
  </>;
}

export function App({ telegram }: { telegram: boolean }) {
  const { result: branding } = useCatalog<TheaterSettings>('/api/settings');
  const settings = branding.kind === 'ready' ? branding.data : undefined;
  const name = settings?.name || 'Покровка.Театр';
  const theme = settings ? {
    '--action-fill': settings.accent,
    '--action-text': buttonText(settings.accent),
  } as CSSProperties : undefined;
  useEffect(() => {
    document.title = name + ' — афиша';
  }, [name]);
  const params = new URLSearchParams(window.location.search);
  const [requestedMonth, setRequestedMonth] = useState(params.get('month') ?? '');
  const previewSlug = window.location.pathname.match(/^\/admin\/preview\/([a-z0-9-]+)\/?$/)?.[1];
  const slug = previewSlug ?? window.location.pathname.match(/^\/shows\/([a-z0-9-]+)\/?$/)?.[1];
  useEffect(() => {
    if (!telegram) return;
    clearTelegramMain();
    window.addEventListener('pageshow', clearTelegramMain);
    return () => window.removeEventListener('pageshow', clearTelegramMain);
  }, [telegram]);
  const { result: monthResult, retry: retryMonths } = useCatalog<string[]>(slug ? '' : '/api/show-months');
  const months = monthResult.kind === 'ready' ? monthResult.data : [];
  const month = slug || monthResult.kind !== 'ready' || months.includes(requestedMonth) ? requestedMonth : '';
  const back = previewSlug ? '/admin' : month ? '/?' + new URLSearchParams({ month }) : '/';

  function changeMonth(value: string) {
    setRequestedMonth(value);
    window.history.replaceState(null, '', value ? '/?' + new URLSearchParams({ month: value }) : '/');
  }

  useEffect(() => {
    if (!slug && monthResult.kind === 'ready' && requestedMonth && !month) {
      setRequestedMonth('');
      window.history.replaceState(null, '', '/');
    }
  }, [slug, monthResult.kind, requestedMonth, month]);

  const officialName = name.trim().toLowerCase() === 'покровка.театр';

  return (
    <div className="viewer-page min-h-svh flex flex-col" style={theme}>
      <header className="shell brand-bar mx-auto w-full">
        <a className="wordmark" href="/" aria-label={name + ' — афиша'}>
          {officialName ? <img src={wordmark} alt="" width={536} height={134} /> : name}
        </a>
        {!slug && <select className="date-filter" aria-label="Фильтр по датам"
          value={months.includes(month) ? month : ''} disabled={months.length === 0}
          onChange={event => changeMonth(event.target.value)}>
          <option value="">Все даты</option>
          {months.map(option => <option key={option} value={option}>
            {monthLabel.format(new Date(option + '-01T00:00:00Z'))}
          </option>)}
        </select>}
      </header>
      <main className="shell viewer-shell mx-auto w-full flex-1">
        {slug ? <ShowPage slug={slug} back={back} telegram={telegram} preview={Boolean(previewSlug)} />
          : <>
            <h1 className="sr-only">Афиша</h1>
            {monthResult.kind === 'error' && <div className="filter-error">
              <span role="status">Фильтр по датам пока недоступен.</span>
              <button type="button" onClick={retryMonths}>Повторить</button>
            </div>}
            {!requestedMonth || monthResult.kind !== 'loading'
              ? <CatalogResults key={month} month={month} />
              : <p className="feedback" role="status">Загружаем…</p>}
          </>}
      </main>
      <footer className="theater-footer">
        <div className="shell footer-content mx-auto w-full">
          <div>
            <a className="wordmark footer-wordmark" href="/" aria-label={name + ' — афиша'}>
              {officialName ? <img src={wordmark} alt="" width={536} height={134} /> : name}
            </a>
            {settings?.footer && <p>{settings.footer}</p>}
            {settings?.contacts && <p>{settings.contacts}</p>}
          </div>
          <nav className="footer-socials" aria-label="Наши соцсети">
            <p>Наши соцсети</p>
            <ul>{socials.map(item => <li key={item.icon}>
              <a href={item.url} target="_blank" rel="noopener noreferrer" aria-label={item.name}>
                <span className="social-icon" data-icon={item.icon} aria-hidden="true" />
              </a>
            </li>)}</ul>
          </nav>
        </div>
      </footer>
    </div>
  );
}
