/**
 * CheckoutTotals.tsx
 *
 * Cart total in Soles (S/.), before the server confirms the sale.
 */

interface CheckoutTotalsProps {
  totalPairs: number;
  totalPrice: number;
}

export default function CheckoutTotals({ totalPairs, totalPrice }: CheckoutTotalsProps) {
  return (
    <div className="p-3 rounded-2xl bg-white border border-stone-200 flex flex-col gap-1.5">
      <div className="flex justify-between text-xs text-stone-500">
        <span>{totalPairs} {totalPairs === 1 ? 'par' : 'pares'}</span>
        <span>Resumen del carrito</span>
      </div>
      <div className="pt-2 border-t border-stone-100 flex flex-wrap justify-between items-baseline gap-2">
        <div>
          <p className="text-xs font-bold text-stone-700">TOTAL A COBRAR</p>
          <p className="text-[11px] text-stone-600">No emite comprobante electrónico</p>
        </div>
        <span className="text-2xl font-black text-leather">S/. {totalPrice.toFixed(2)}</span>
      </div>
    </div>
  );
}
