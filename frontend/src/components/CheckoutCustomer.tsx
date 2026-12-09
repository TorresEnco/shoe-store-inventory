import { useEffect, useState } from 'react';
import { searchCustomers, type ApiCustomer } from '../services/api';

export interface CustomerSelection {
  mode: 'general' | 'existing' | 'new';
  customerId?: number;
  customerName: string;
  customerPhone: string;
}

interface CheckoutCustomerProps {
  value: CustomerSelection;
  onChange: (value: CustomerSelection) => void;
}

const inputClass = 'w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm text-stone-800 focus:outline-none focus:ring-2 focus:ring-leather';

export default function CheckoutCustomer({ value, onChange }: CheckoutCustomerProps) {
  const [lookup, setLookup] = useState<{ query: string; customers: ApiCustomer[]; error?: string }>();
  const [attempt, setAttempt] = useState(0);
  const query = value.customerName.trim();

  useEffect(() => {
    if (value.mode !== 'existing' || query.length < 2) return;
    let active = true;
    const timer = setTimeout(() => {
      searchCustomers(query).then(customers => {
        if (active) setLookup({ query, customers });
      }).catch((cause: unknown) => {
        if (active) setLookup({ query, customers: [], error: cause instanceof Error ? cause.message : 'No se pudo buscar clientes.' });
      });
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [value.mode, query, attempt]);

  const current = lookup?.query === query ? lookup : undefined;
  return (
    <section className="space-y-3" aria-label="Cliente de la venta">
      <label htmlFor="customer-mode" className="block text-xs font-bold text-stone-700">Cliente (opcional)</label>
      <select id="customer-mode" className={inputClass} value={value.mode} onChange={event => {
        onChange({ mode: event.target.value as CustomerSelection['mode'], customerName: '', customerPhone: '' });
      }}>
        <option value="general">Público General</option>
        <option value="existing">Cliente existente</option>
        <option value="new">Cliente nuevo</option>
      </select>
      {value.mode === 'existing' && <>
        <label htmlFor="customer-search" className="block text-xs font-semibold text-stone-700">Buscar por nombre o teléfono</label>
        <input id="customer-search" type="search" maxLength={255} className={inputClass}
          value={value.customerName} placeholder="Escribe al menos 2 caracteres"
          onChange={event => onChange({ ...value, customerName: event.target.value, customerId: undefined })} />
        {query.length >= 2 && !current && <p role="status" className="text-sm text-stone-600">Buscando clientes…</p>}
        {current?.error && <div role="alert" className="space-y-2 text-sm text-red-700">
          <p>{current.error}</p>
          <button type="button" className="min-h-11 underline" onClick={() => {
            setLookup(undefined);
            setAttempt(currentAttempt => currentAttempt + 1);
          }}>Reintentar búsqueda</button>
        </div>}
        {current && !current.error && current.customers.length === 0 &&
          <p role="status" className="text-sm text-stone-600">Sin coincidencias. Elige «Cliente nuevo» para registrarlo.</p>}
        {current && !current.error && current.customers.length > 0 && <>
          <label htmlFor="customer-id" className="block text-xs font-semibold text-stone-700">Selecciona al cliente</label>
          <select id="customer-id" className={inputClass} value={value.customerId ?? ''} onChange={event => {
            const customer = current.customers.find(item => item.id === Number(event.target.value));
            onChange({ ...value, customerId: customer?.id });
          }}>
            <option value="">Selecciona una coincidencia</option>
            {current.customers.map(customer => <option key={customer.id} value={customer.id}>
              {customer.name} · {customer.phone || 'Sin teléfono'} · #{customer.id}
            </option>)}
          </select>
        </>}
      </>}
      {value.mode === 'new' && <>
        <label htmlFor="customer-name" className="block text-xs font-semibold text-stone-700">Nombre del cliente</label>
        <input id="customer-name" type="text" maxLength={255} className={inputClass} value={value.customerName}
          onChange={event => onChange({ ...value, customerName: event.target.value })} />
        <label htmlFor="customer-phone" className="block text-xs font-semibold text-stone-700">Teléfono (opcional)</label>
        <input id="customer-phone" type="tel" maxLength={255} className={inputClass} value={value.customerPhone}
          onChange={event => onChange({ ...value, customerPhone: event.target.value })} />
        <p className="text-xs text-stone-600">Se registrará un cliente nuevo al confirmar la venta.</p>
      </>}
    </section>
  );
}
