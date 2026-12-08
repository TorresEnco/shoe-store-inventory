import { useState } from 'react';
import type { PaymentType } from '../services/api';

interface CheckoutYapeSectionProps {
  paymentType: PaymentType;
  onPaymentChange: (payment: PaymentType) => void;
  received: boolean;
  onReceivedChange: (received: boolean) => void;
  totalPrice: number;
}

export default function CheckoutYapeSection({ paymentType, onPaymentChange, received, onReceivedChange, totalPrice }: CheckoutYapeSectionProps) {
  const [imageStatus, setImageStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const qrPath = '/payments/yape-estilo-torres.png';

  return (
    <section className="my-4 space-y-3" aria-label="Método de pago">
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-semibold text-stone-800">Método de pago</legend>
        <div className="grid grid-cols-1 gap-2 min-[380px]:grid-cols-2">
          {([['CASH', 'Efectivo'], ['YAPE_PLIN', 'Yape']] as const).map(([value, label]) => (
            <label key={value} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-stone-300 bg-white px-3 py-3 text-sm text-stone-800 has-checked:border-leather has-checked:bg-cream">
              <input type="radio" name="payment-method" value={value} checked={paymentType === value}
                onChange={() => { setImageStatus('loading'); onPaymentChange(value); }}
                className="h-4 w-4 accent-leather" />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      {paymentType === 'YAPE_PLIN' && (
        <div className="space-y-3">
          <p className="text-sm text-stone-800">Paga S/. {totalPrice.toFixed(2)} a <strong>Roger Edgar Torres Romero</strong>.</p>
          <img src={qrPath} alt="QR de Yape de Roger Edgar Torres Romero" className="mx-auto h-auto w-full max-w-sm rounded-xl"
            onLoad={() => setImageStatus('ready')}
            onError={() => { setImageStatus('error'); onReceivedChange(false); }} />
          {imageStatus === 'loading' && <p role="status" className="text-sm text-stone-600">Cargando QR…</p>}
          {imageStatus === 'error' && <p role="alert" className="text-sm text-rose-700">No se pudo cargar el QR. Recarga la página o selecciona efectivo.</p>}
          {imageStatus === 'ready' && <a href={qrPath} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-sm font-semibold text-leather underline underline-offset-4">Ampliar QR (nueva pestaña)</a>}
          <p className="text-sm text-stone-600">Comprueba en Yape que recibiste el importe completo. Mostrar el QR no confirma el pago.</p>
          <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-stone-300 bg-white p-3 text-sm text-stone-800">
            <input id="yape-received" type="checkbox" checked={received} disabled={imageStatus !== 'ready'}
              onChange={event => onReceivedChange(event.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-leather" />
            He verificado la recepción del pago de S/. {totalPrice.toFixed(2)}
          </label>
        </div>
      )}
    </section>
  );
}
