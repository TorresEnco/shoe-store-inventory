import SheetDialog from './SheetDialog';
// Cash and manually verified Yape payments keep unknown outcomes locked for retry.

import { useRef, useState } from 'react';
import type { CartItem } from '../types/cart';
import { processSale, SaleRejectedError, ApiTransportError, type ApiSale, type PaymentType } from '../services/api';
import CheckoutYapeSection from './CheckoutYapeSection';
import CheckoutItemList from './CheckoutItemList';
import CheckoutTotals from './CheckoutTotals';
import CheckoutCustomer, { type CustomerSelection } from './CheckoutCustomer';
import CheckoutHeader from './CheckoutHeader';

interface CheckoutModalProps {
  isOpen: boolean;
  cart: CartItem[];
  onClose: () => void;
  onRemoveItem: (variantId: number) => void;
  onConfirmSale: (sale: ApiSale) => void;
}

export default function CheckoutModal({
  isOpen,
  cart,
  onClose,
  onRemoveItem,
  onConfirmSale,
}: CheckoutModalProps) {
  const [customer, setCustomer] = useState<CustomerSelection>({ mode: 'general', customerName: '', customerPhone: '' });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [hasPendingSale, setHasPendingSale] = useState(false);
  const [paymentType, setPaymentType] = useState<PaymentType>('CASH');
  const [paymentReceived, setPaymentReceived] = useState(false);
  const pendingKey = useRef<string | null>(null);
  const submitting = useRef(false);

  if (!isOpen) return null;

  const totalPairs = cart.reduce((sum, item) => sum + item.quantity, 0);
  const totalPrice = cart.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);

  const customerReady = customer.mode === 'general' || (customer.mode === 'existing' ? Boolean(customer.customerId) : Boolean(customer.customerName.trim()));
  const paymentReady = paymentType === 'CASH' || paymentReceived;
  const closeCheckout = () => { setPaymentReceived(false); setPaymentType('CASH'); onClose(); };

  const handleFinishSale = async () => {
    if (submitting.current || cart.length === 0 || !customerReady || !paymentReady) return;

    const customerFields = customer.mode === 'existing' ? { customerId: customer.customerId }
      : customer.mode === 'new' ? { customerName: customer.customerName.trim(), customerPhone: customer.customerPhone.trim() }
      : { customerName: 'Público General' };

    try {
      pendingKey.current ??= crypto.randomUUID();
      submitting.current = true;
      setHasPendingSale(true);
      setIsSubmitting(true);
      setErrorMessage(null);
      const sale = await processSale({
        ...customerFields,
        paymentType,
        items: cart.map((item) => ({
          variantId: item.variantId,
          unitPrice: item.unitPrice,
          quantity: item.quantity,
        })),
      }, pendingKey.current);
      pendingKey.current = null;
      setHasPendingSale(false);
      setPaymentReceived(false);
      setPaymentType('CASH');
      setCustomer({ mode: 'general', customerName: '', customerPhone: '' });
      onConfirmSale(sale);
    } catch (cause) {
      if (cause instanceof SaleRejectedError) {
        pendingKey.current = null;
        setHasPendingSale(false);
        setErrorMessage(cause.message);
      } else {
        const detail = cause instanceof ApiTransportError ? `${cause.message} ` : '';
        setErrorMessage(detail + 'El resultado del cobro está pendiente. Reintenta este mismo cobro para confirmarlo.');
      }
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <SheetDialog label="Cobro y pago" onClose={closeCheckout} locked={hasPendingSale}>
      <div className="max-w-md mx-auto w-full h-[92vh] bg-cream rounded-t-3xl flex flex-col overflow-hidden shadow-2xl">
        {/* TOP: Fixed header */}
        <CheckoutHeader locked={hasPendingSale} onClose={closeCheckout} />

        {/* MIDDLE: Scrollable body area */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Status banner */}
          <div className="flex items-center justify-between p-3 rounded-2xl bg-amber-50 border border-amber-200/60">
            <div className="flex items-center gap-2.5">
              <span className="text-xl">📠</span>
              <div>
                <p className="text-xs font-bold text-stone-800">
                  Resumen de Venta <span className="bg-amber-100 text-amber-800 text-[10px] px-2 py-0.5 rounded-full">{totalPairs} {totalPairs === 1 ? 'par' : 'pares'}</span>
                </p>
                <p className="text-[11px] text-stone-600">Revisa los datos antes de confirmar el cobro.</p>
              </div>
            </div>
          </div>

          <fieldset disabled={hasPendingSale}>
          <CheckoutItemList cart={cart} onRemoveItem={id => { setPaymentReceived(false); onRemoveItem(id); }} />
          <CheckoutTotals totalPairs={totalPairs} totalPrice={totalPrice} />

          <CheckoutYapeSection paymentType={paymentType} totalPrice={totalPrice} received={paymentReceived}
            onPaymentChange={payment => { setPaymentType(payment); setPaymentReceived(false); }}
            onReceivedChange={setPaymentReceived} />

          <CheckoutCustomer value={customer} onChange={setCustomer} />
          </fieldset>
        </div>

        {/* BOTTOM: Pinned sticky footer */}
        <footer className="flex-shrink-0 p-4 bg-white border-t border-stone-200 flex flex-col gap-2">
          {errorMessage && (
            <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-semibold text-rose-700">
              <span aria-hidden="true">⚠️</span>
              <span>{errorMessage}</span>
            </div>
          )}
          <button
            type="button"
            disabled={cart.length === 0 || isSubmitting || !customerReady || !paymentReady}
            onClick={handleFinishSale}
            className="w-full py-3.5 rounded-2xl bg-leather-dark text-white font-bold text-sm shadow-lg transition-all active:scale-98 hover:brightness-110 flex items-center justify-center gap-2 disabled:opacity-50"
          >
            <span>
              {isSubmitting
                ? 'Procesando venta...'
                : hasPendingSale ? 'Reintentar el mismo cobro'
                : `Confirmar cobro ${paymentType === 'CASH' ? 'en efectivo' : 'por Yape'} (S/. ${totalPrice.toFixed(2)})`}
            </span>
            <span>{isSubmitting ? '⏳' : '✓'}</span>
          </button>
        </footer>
      </div>
    </SheetDialog>
  );
}
