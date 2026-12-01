import type { ApiSale } from '../services/api';
import SheetDialog from './SheetDialog';

interface SaleSummaryDialogProps {
  sale: ApiSale;
  onClose: () => void;
}

export default function SaleSummaryDialog({ sale, onClose }: SaleSummaryDialogProps) {
  const pairs = sale.items.reduce((sum, item) => sum + item.quantity, 0);
  const status = sale.status === 'CANCELLED' ? 'Venta anulada' : 'Venta registrada';
  const payment = sale.paymentType === 'CASH' ? 'Efectivo' : 'Yape/Plin';
  const total = `S/. ${sale.total.toFixed(2)}`;
  const text = `Comercial Torres · Resumen de venta #${sale.id}\n${status}\n${pairs} ${pairs === 1 ? 'par' : 'pares'}\nTotal registrado: ${total}\nMedio de pago: ${payment}\nEste resumen no es un comprobante de pago.`;

  return (
    <SheetDialog label="Resumen de venta" onClose={onClose}>
      <section className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-t-2xl bg-cream p-5 space-y-4">
        <div>
          <h2 className="text-lg font-bold text-stone-900">Resumen de venta #{sale.id}</h2>
          <p role="status" className="text-sm font-semibold text-leather">{status}</p>
        </div>
        <dl className="space-y-2 text-sm text-stone-700">
          <div className="flex justify-between gap-4"><dt>Pares</dt><dd>{pairs}</dd></div>
          <div className="flex justify-between gap-4"><dt>Medio de pago</dt><dd>{payment}</dd></div>
          <div className="flex justify-between gap-4 border-t border-stone-200 pt-3 font-bold">
            <dt>Total registrado</dt><dd className="shrink-0 whitespace-nowrap text-leather">{total}</dd>
          </div>
        </dl>
        <p className="text-xs text-stone-600">Este resumen no es un comprobante de pago.</p>
        <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer"
          className="block rounded-xl border border-stone-300 px-4 py-3 text-center text-sm font-semibold text-stone-700 hover:bg-stone-100">
          Compartir resumen por WhatsApp
        </a>
        <button type="button" onClick={onClose}
          className="w-full rounded-xl bg-leather-dark px-4 py-3 text-sm font-bold text-white hover:brightness-110">
          Volver a Venta Rápida
        </button>
      </section>
    </SheetDialog>
  );
}
