import { useEffect, useRef } from 'react';
import { openTicketLink } from './telegram';

export type Seat = { id: number; row: number; number: number; available: boolean };
type ExternalWidget = { frameUrl?: string; html?: string; fallback: string; demo: false };
type Widget = ExternalWidget | { demo: true; seats: Seat[] };

export function recordShowView(slug: string) {
  void viewerPost('/api/shows/' + encodeURIComponent(slug) + '/view').catch(() => {});
}

function viewerPost(path: string, signal?: AbortSignal, payload?: object) {
  return fetch(path, {
    method: 'POST',
    headers: payload ? { 'X-Pokrovka-Action': '1', 'Content-Type': 'application/json' } : { 'X-Pokrovka-Action': '1' },
    body: payload && JSON.stringify(payload),
    credentials: 'omit',
    keepalive: !signal,
    signal,
  });
}

async function ticketRequest<T>(path: string, error: string, conflict: string, payload?: object): Promise<T> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 8000);
  try {
    const response = await viewerPost(path, controller.signal, payload);
    if (response.status === 409 || response.status === 404) throw new Error(conflict);
    if (!response.ok) throw new Error(error);
    return await response.json();
  } catch (cause) {
    if (cause instanceof TypeError || controller.signal.aborted) throw new Error(error);
    throw cause;
  } finally {
    window.clearTimeout(timeout);
  }
}

export function fetchTicket(id: number) {
  return ticketRequest<Widget>('/api/performances/' + id + '/buy',
    'Не удалось открыть покупку. Попробуйте ещё раз.', 'Покупка на этот сеанс сейчас недоступна.');
}

export function confirmDemoOrder(id: number, payload: { seatIds: number[]; price: number; startsAt: number }) {
  return ticketRequest<{ total: number }>('/api/performances/' + id + '/demo-order',
    'Не удалось подтвердить заказ. Попробуйте ещё раз.',
    'Условия сеанса изменились. Обновите страницу и выберите места заново.', payload);
}

export function TicketDialog({ widget, onClose }: { widget: ExternalWidget; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const hasFrame = Boolean(widget.frameUrl || widget.html);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  return <dialog className="ticket-dialog" ref={dialog} onClose={onClose} aria-labelledby="ticket-title">
    <div className="ticket-heading">
      <h2 id="ticket-title">Покупка билета</h2>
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
    {hasFrame && <iframe title="Виджет билетной системы"
      sandbox="allow-scripts allow-forms" referrerPolicy="no-referrer"
      src={widget.frameUrl} srcDoc={widget.html} />}
  </dialog>;
}
