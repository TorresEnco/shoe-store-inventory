interface CheckoutHeaderProps {
  locked: boolean;
  onClose: () => void;
}

export default function CheckoutHeader({ locked, onClose }: CheckoutHeaderProps) {
  return (
    <header className="flex-shrink-0 bg-cream/95 px-5 py-3.5 flex items-center justify-between border-b border-stone-200">
      <div className="flex items-center gap-2">
        <button type="button" onClick={onClose} disabled={locked}
          className="p-1 rounded-full text-stone-600 hover:bg-stone-200 active:scale-95" aria-label="Volver">
          ←
        </button>
        <div>
          <h2 className="text-base font-bold text-stone-900 leading-tight">Cobro y Pago</h2>
          <p className="text-[11px] font-semibold text-stone-500">Comercial Torres</p>
        </div>
      </div>
      <button type="button" onClick={onClose} disabled={locked}
        className="h-8 w-8 rounded-full bg-stone-200 flex items-center justify-center text-stone-700 hover:bg-stone-300 active:scale-95"
        aria-label="Cerrar modal">
        ✕
      </button>
    </header>
  );
}
