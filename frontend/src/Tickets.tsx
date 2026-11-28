import { useEffect, useRef } from 'react';
import { openTicketLink } from './telegram';

type Widget = { frameUrl?: string; html?: string; fallback: string; demo: boolean };

export function recordShowView(slug: string) {
  void viewerPost('/api/shows/' + encodeURIComponent(slug) + '/view').catch(() => {});
}

function viewerPost(path: string, signal?: AbortSignal) {
  return fetch(path, {
    method: 'POST',
    headers: { 'X-Pokrovka-Action': '1' },
    credentials: 'omit',
    keepalive: !signal,
    signal,
  });
}

export async function fetchTicket(id: number): Promise<Widget> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 8000);
  try {
    const response = await viewerPost('/api/performances/' + id + '/buy', controller.signal);
    if (response.status === 409 || response.status === 404) throw new Error('Покупка на этот сеанс сейчас недоступна.');
    if (!response.ok) throw new Error('Не удалось открыть покупку. Попробуйте ещё раз.');
    return await response.json();
  } finally {
    window.clearTimeout(timeout);
  }
}

export function TicketDialog({ widget, onClose }: { widget: Widget; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const hasFrame = Boolean(widget.frameUrl || widget.html);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  return <dialog className="ticket-dialog" ref={dialog} onClose={onClose} aria-labelledby="ticket-title">
    <div className="ticket-heading">
      <h2 id="ticket-title">{widget.demo ? 'Демо покупки' : 'Покупка билета'}</h2>
      <button type="button" onClick={() => dialog.current?.close()}>Закрыть</button>
    </div>
    <p className="metadata">
      {hasFrame
        ? 'Если виджет недоступен, откройте билетную систему в браузере.'
        : 'Этот сеанс открывается на сайте билетной системы.'}
    </p>
    <a className="ticket-external" href={widget.fallback} target="_blank" rel="noopener noreferrer"
      onClick={event => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        openTicketLink(widget.fallback);
      }}>Открыть в браузере</a>
    {hasFrame && <iframe title={widget.demo ? 'Демо билетной системы' : 'Виджет билетной системы'}
      sandbox={widget.demo ? '' : 'allow-scripts allow-forms'} referrerPolicy="no-referrer"
      src={widget.frameUrl} srcDoc={widget.html} />}
  </dialog>;
}
