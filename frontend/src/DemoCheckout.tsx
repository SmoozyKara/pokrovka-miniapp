import { useEffect, useRef, useState } from 'react';
import { confirmDemoOrder, type Seat } from './Tickets';
import { ticketTap } from './telegram';

type Props = {
  seats: Seat[];
  show: string;
  session: { id: number; price: number; startsAt: number };
  dateTime: string;
  formatMoney: (kopecks: number) => string;
  onClose: () => void;
};

export function DemoCheckout({ seats, show, session, dateTime, formatMoney, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [step, setStep] = useState<'seats' | 'review' | 'confirmed'>('seats');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [confirmedTotal, setConfirmedTotal] = useState<number>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const selected = seats.filter(seat => selectedIds.includes(seat.id));
  const total = confirmedTotal ?? selected.length * session.price;
  const rows = [...new Set(seats.map(seat => seat.row))];

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  useEffect(() => {
    heading.current?.focus();
    if (dialog.current) dialog.current.scrollTop = 0;
  }, [step]);

  function toggleSeat(id: number) {
    ticketTap();
    setSelectedIds(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id]);
  }

  async function confirm() {
    if (pending || selected.length === 0) return;
    setPending(true);
    setError('');
    try {
      const receipt = await confirmDemoOrder(session.id, {
        seatIds: selected.map(seat => seat.id),
        price: session.price,
        startsAt: session.startsAt,
      });
      setConfirmedTotal(receipt.total);
      setStep('confirmed');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось подтвердить заказ.');
    } finally {
      setPending(false);
    }
  }

  return <dialog className="ticket-dialog demo-checkout" ref={dialog} onClose={onClose} aria-labelledby="checkout-title">
    <div className="ticket-heading">
      <h2 id="checkout-title" ref={heading} tabIndex={-1}>
        {step === 'seats' ? 'Выбор мест' : step === 'review' ? 'Оформление заказа' : 'Демо-заказ подтверждён'}
      </h2>
      <button type="button" className="ticket-secondary" onClick={() => dialog.current?.close()}>Закрыть</button>
    </div>
    <div className="checkout-event">
      <strong>{show}</strong>
      <p className="metadata">{dateTime}</p>
    </div>
    {step === 'seats' ? <>
      <div className="seat-map" aria-label="Схема зала">
        <p className="seat-stage">Сцена</p>
        {rows.map(row => <div className="seat-row" key={row} role="group" aria-label={'Ряд ' + row}>
          <span className="seat-row-number" aria-hidden="true">{row}</span>
          {seats.filter(seat => seat.row === row).map(seat => <button
            type="button" key={seat.id} className="seat" disabled={!seat.available}
            aria-label={'Ряд ' + row + ', место ' + seat.number + (seat.available ? '' : ', занято')}
            aria-pressed={seat.available ? selectedIds.includes(seat.id) : undefined}
            onClick={() => toggleSeat(seat.id)}>{seat.number}</button>)}
        </div>)}
      </div>
      <ul className="seat-legend" aria-label="Обозначения мест">
        <li>Свободно</li><li data-kind="occupied">Занято</li><li data-kind="selected">Выбрано</li>
      </ul>
    </> : <>
      <p className="checkout-demo-notice">
        {step === 'confirmed' ? 'Это демонстрационное подтверждение. Места не забронированы, списания не было.'
          : 'Демонстрационное оформление. Оплата не производится, банковские данные не нужны.'}
      </p>
      <ul className="checkout-seats" aria-label="Выбранные места">
        {rows.filter(row => selected.some(seat => seat.row === row)).map(row => <li key={row}>
          Ряд {row} · места {selected.filter(seat => seat.row === row).map(seat => seat.number).join(', ')}
        </li>)}
      </ul>
      {error && <p role="alert">{error}</p>}
    </>}
    <div className="checkout-total" aria-live="polite">
      <span>Билетов: {selected.length}</span>
      <strong>Итого {formatMoney(total)}</strong>
    </div>
    <div className="checkout-actions">
      {step === 'seats' && <button type="button" disabled={selected.length === 0}
        onClick={() => setStep('review')}>К оформлению</button>}
      {step === 'review' && <>
        <button type="button" className="ticket-secondary" disabled={pending} onClick={() => {
          setError('');
          setStep('seats');
        }}>К выбору мест</button>
        <button type="button" disabled={pending} onClick={() => void confirm()}>
          {pending ? 'Подтверждаем…' : 'Подтвердить демо-заказ'}
        </button>
      </>}
      {step === 'confirmed' && <button type="button" onClick={() => dialog.current?.close()}>Готово</button>}
    </div>
  </dialog>;
}
