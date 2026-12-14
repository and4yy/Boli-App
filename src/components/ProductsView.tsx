import React, { useMemo, useState } from 'react';
import { Edit3, Package, Plus, Search, X } from 'lucide-react';
import { CompanySettings, ProductService } from '../types';
import { formatMoney } from '../utils/formatters';
import { useLanguage } from '../i18n';

interface ProductsViewProps {
  products: ProductService[];
  settings: CompanySettings;
  onSaveProduct: (product: ProductService) => Promise<void>;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const ProductsView: React.FC<ProductsViewProps> = ({
  products,
  settings,
  onSaveProduct,
  onNotify,
}) => {
  const { t, translateStatus } = useLanguage();
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<ProductService | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const currency = settings.default_currency || 'MVR';

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.code.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q)
    );
  }, [products, search]);

  const startNew = () => {
    const now = new Date().toISOString();
    setEditing({
      product_id: crypto.randomUUID(),
      code: '',
      name: '',
      description: '',
      unit: 'Unit',
      default_price: 0,
      status: 'Active',
      track_inventory: false,
      stock_qty: 0,
      created_at: now,
      updated_at: now,
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !editing.name.trim()) {
      onNotify(t.products.nameReqErr, 'error');
      return;
    }
    try {
      setIsSaving(true);
      await onSaveProduct(editing);
      onNotify(t.products.savedToast.replace('{name}', editing.name), 'success');
      setEditing(null);
    } catch (err: any) {
      onNotify(err?.message || 'Failed to save product/service', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#0B3C5D] tracking-tight">
            {t.products.title}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">{t.products.subtitle}</p>
        </div>
        <button
          type="button"
          onClick={startNew}
          className="btn-tactile w-full sm:w-auto min-h-[46px] sm:min-h-[42px] px-4 py-2 text-sm font-bold bg-[#0B3C5D] text-[#F4EBDD] rounded-xl hover:bg-[#092F4A] shadow-sm shadow-[#0B3C5D]/20 inline-flex items-center justify-center gap-2"
        >
          <Plus className="w-4 h-4 text-[#1FB5B0]" strokeWidth={2.5} />
          <span>{t.products.addBtn}</span>
        </button>
      </div>

      <div className="bg-white border border-slate-200/90 rounded-2xl p-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.products.searchPlaceholder}
            className="w-full min-h-[44px] sm:min-h-[42px] ps-9 pe-3 py-2 text-sm border border-slate-300 rounded-xl"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white border border-slate-200/90 rounded-2xl p-10 text-center space-y-3">
          <Package className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-sm text-slate-600">{t.products.empty}</p>
          <button
            type="button"
            onClick={startNew}
            className="btn-tactile min-h-[44px] px-5 py-2 text-xs font-bold bg-[#0B3C5D] text-[#F4EBDD] rounded-xl"
          >
            {t.products.addFirst}
          </button>
        </div>
      ) : (
        <>
          <div className="lg:hidden space-y-3">
            {filtered.map((prod) => (
              <div
                key={prod.product_id}
                className="bg-white border border-slate-200/90 rounded-2xl p-4 flex items-start justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs">
                    {prod.code && (
                      <span className="font-mono-num font-bold text-[#1FB5B0]">
                        {prod.code}
                      </span>
                    )}
                    {prod.code && <span className="text-slate-300">·</span>}
                    <span
                      className={`font-semibold ${
                        prod.status === 'Active' ? 'text-emerald-700' : 'text-slate-500'
                      }`}
                    >
                      {translateStatus(prod.status)}
                    </span>
                  </div>
                  <div className="text-sm font-bold text-[#0B3C5D] mt-1">{prod.name}</div>
                  {prod.description && (
                    <p className="text-xs text-slate-500 mt-0.5 line-clamp-2">{prod.description}</p>
                  )}
                  <div className="mt-2 text-xs font-mono-num font-bold text-[#0B3C5D]">
                    {formatMoney(prod.default_price, currency)} / {prod.unit}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setEditing(prod)}
                  aria-label={`${t.common.edit} ${prod.name}`}
                  className="btn-tactile min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-[#0B3C5D] shrink-0"
                >
                  <Edit3 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>

          <div className="hidden lg:block bg-white border border-slate-200 rounded-xl overflow-hidden">
            <table className="w-full text-start border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">{t.products.codeCol}</th>
                  <th className="py-3 px-4">{t.products.nameCol}</th>
                  <th className="py-3 px-4">{t.common.description}</th>
                  <th className="py-3 px-4">{t.common.unit}</th>
                  <th className="py-3 px-4 text-end">{t.products.defaultPriceCol}</th>
                  <th className="py-3 px-4">{t.common.status}</th>
                  <th className="py-3 px-4 text-end">{t.common.actions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((prod) => (
                  <tr key={prod.product_id} className="hover:bg-slate-50/80">
                    <td className="py-3 px-4 font-mono-num text-xs font-bold text-[#2563EB]">
                      {prod.code || '—'}
                    </td>
                    <td className="py-3 px-4 font-semibold text-slate-900">{prod.name}</td>
                    <td className="py-3 px-4 text-xs text-slate-600 max-w-xs truncate">
                      {prod.description || '—'}
                    </td>
                    <td className="py-3 px-4 text-slate-700">{prod.unit}</td>
                    <td className="py-3 px-4 text-end font-mono-num font-semibold text-slate-900">
                      {formatMoney(prod.default_price, currency)}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`text-xs font-semibold px-2 py-0.5 rounded-md border ${
                          prod.status === 'Active'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}
                      >
                        {translateStatus(prod.status)}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-end">
                      <button
                        type="button"
                        onClick={() => setEditing(prod)}
                        className="p-2 text-slate-600 hover:text-[#0F2744] hover:bg-slate-100 rounded-lg"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {editing && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-sm p-0 sm:p-4">
          <form
            onSubmit={handleSave}
            className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-2xl p-4 sm:p-6 space-y-4 max-h-[90dvh] overflow-y-auto pb-safe"
          >
            <div className="sm:hidden flex justify-center -mt-1">
              <span className="w-10 h-1.5 rounded-full bg-slate-300" />
            </div>
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-[#0B3C5D]">
                {products.some((p) => p.product_id === editing.product_id)
                  ? t.products.editTitle
                  : t.products.newTitle}
              </h2>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="btn-tactile min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-500 hover:bg-slate-100 rounded-xl"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.products.codeOpt}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={editing.code}
                  onChange={(e) => setEditing({ ...editing, code: e.target.value })}
                  placeholder="SRV-001"
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.common.status}
                </label>
                <select
                  value={editing.status}
                  onChange={(e) =>
                    setEditing({ ...editing, status: e.target.value as 'Active' | 'Inactive' })
                  }
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="Active">{translateStatus('Active')}</option>
                  <option value="Inactive">{translateStatus('Inactive')}</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.products.nameReq}
                </label>
                <input
                  type="text"
                  required
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.common.description}
                </label>
                <textarea
                  rows={2}
                  value={editing.description}
                  onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.common.unit}
                </label>
                <input
                  type="text"
                  value={editing.unit}
                  onChange={(e) => setEditing({ ...editing, unit: e.target.value })}
                  placeholder={t.products.unitPlaceholder}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.products.defaultPriceLabel} ({currency})
                </label>
                <input
                  type="number"
                  dir="ltr"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  value={editing.default_price}
                  onChange={(e) =>
                    setEditing({ ...editing, default_price: parseFloat(e.target.value) || 0 })
                  }
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="btn-tactile w-full sm:w-auto min-h-[46px] px-4 py-2 text-sm font-semibold border border-slate-300 rounded-xl text-slate-700"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="btn-tactile w-full sm:w-auto min-h-[46px] px-5 py-2 text-sm font-bold bg-[#0B3C5D] text-[#F4EBDD] rounded-xl hover:bg-[#092F4A] shadow-xs"
              >
                {isSaving ? t.common.saving : t.products.saveItem}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
