import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Save } from 'lucide-react';
import { formatAreaSqm } from '@hausverwaltung/shared';
import { useToast } from '../components/ui/ToastProvider';
import { api } from '../lib/api';

export function PropertyPage() {
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useToast();

  const { data: property, isLoading } = useQuery({
    queryKey: ['property'],
    queryFn: api.getProperty,
  });

  const [form, setForm] = useState({
    name: '',
    street: '',
    postalCode: '',
    city: '',
    yearBuilt: '',
    totalAreaSqm: '',
    landlordName: '',
    landlordAddress: '',
    landlordEmail: '',
    landlordPhone: '',
    bankName: '',
    iban: '',
    bic: '',
    taxNumber: '',
    notes: '',
  });

  useEffect(() => {
    if (!property) return;
    setForm({
      name: property.name ?? '',
      street: property.street ?? '',
      postalCode: property.postalCode ?? '',
      city: property.city ?? '',
      yearBuilt: property.yearBuilt ? String(property.yearBuilt) : '',
      totalAreaSqm:
        property.totalAreaSqm !== null && property.totalAreaSqm !== undefined
          ? String(property.totalAreaSqm)
          : '',
      landlordName: property.landlordName ?? '',
      landlordAddress: property.landlordAddress ?? '',
      landlordEmail: property.landlordEmail ?? '',
      landlordPhone: property.landlordPhone ?? '',
      bankName: property.bankName ?? '',
      iban: property.iban ?? '',
      bic: property.bic ?? '',
      taxNumber: property.taxNumber ?? '',
      notes: property.notes ?? '',
    });
  }, [property]);

  const mutation = useMutation({
    mutationFn: api.updateProperty,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['property'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      showSuccess('Objektdaten wurden gespeichert.');
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    mutation.mutate({
      name: form.name.trim(),
      street: form.street.trim() || null,
      postalCode: form.postalCode.trim() || null,
      city: form.city.trim() || null,
      yearBuilt: form.yearBuilt ? Number(form.yearBuilt) : null,
      totalAreaSqm: form.totalAreaSqm ? Number(form.totalAreaSqm.replace(',', '.')) : null,
      landlordName: form.landlordName.trim() || null,
      landlordAddress: form.landlordAddress.trim() || null,
      landlordEmail: form.landlordEmail.trim() || null,
      landlordPhone: form.landlordPhone.trim() || null,
      bankName: form.bankName.trim() || null,
      iban: form.iban.trim() || null,
      bic: form.bic.trim() || null,
      taxNumber: form.taxNumber.trim() || null,
      notes: form.notes.trim() || null,
    });
  };

  if (isLoading) {
    return <div className="h-64 animate-pulse rounded-xl bg-slate-200" />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Objekt- & Vermieterdaten</h1>
        <p className="mt-1 text-sm text-slate-500">
          Stammdaten des Mietshauses für Abrechnungen, Schreiben (DIN 5008) und Steuer-Auswertungen.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="grid gap-6 lg:grid-cols-2">
          {/* Gebäude */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
            <h2 className="text-base font-semibold text-slate-900">Mietobjekt</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700">Objektname *</label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700">Straße & Hausnummer</label>
                <input
                  type="text"
                  value={form.street}
                  onChange={(e) => setForm({ ...form, street: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">PLZ</label>
                <input
                  type="text"
                  value={form.postalCode}
                  onChange={(e) => setForm({ ...form, postalCode: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Ort</label>
                <input
                  type="text"
                  value={form.city}
                  onChange={(e) => setForm({ ...form, city: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Baujahr</label>
                <input
                  type="number"
                  min={1800}
                  max={2100}
                  value={form.yearBuilt}
                  onChange={(e) => setForm({ ...form, yearBuilt: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Gesamtwohnfläche (m²)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={form.totalAreaSqm}
                  onChange={(e) => setForm({ ...form, totalAreaSqm: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                />
                {property?.computedLivingAreaSqm !== undefined && (
                  <p className="mt-1 text-[11px] text-slate-500">
                    Summe erfasster Wohnungen: {formatAreaSqm(property.computedLivingAreaSqm)}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Vermieter & Bank */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
            <h2 className="text-base font-semibold text-slate-900">Vermieter & Bankverbindung</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700">
                  Vermieter / Eigentümer (Briefkopf)
                </label>
                <input
                  type="text"
                  value={form.landlordName}
                  onChange={(e) => setForm({ ...form, landlordName: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700">Anschrift Vermieter</label>
                <input
                  type="text"
                  value={form.landlordAddress}
                  onChange={(e) => setForm({ ...form, landlordAddress: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">E-Mail</label>
                <input
                  type="email"
                  value={form.landlordEmail}
                  onChange={(e) => setForm({ ...form, landlordEmail: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Telefon</label>
                <input
                  type="text"
                  value={form.landlordPhone}
                  onChange={(e) => setForm({ ...form, landlordPhone: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Bankname</label>
                <input
                  type="text"
                  value={form.bankName}
                  onChange={(e) => setForm({ ...form, bankName: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Steuernummer / Az.</label>
                <input
                  type="text"
                  value={form.taxNumber}
                  onChange={(e) => setForm({ ...form, taxNumber: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">IBAN</label>
                <input
                  type="text"
                  value={form.iban}
                  onChange={(e) => setForm({ ...form, iban: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">BIC</label>
                <input
                  type="text"
                  value={form.bic}
                  onChange={(e) => setForm({ ...form, bic: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <label className="block text-xs font-medium text-slate-700">Notizen zum Objekt</label>
          <textarea
            rows={3}
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
          />
          <div className="mt-4 flex justify-end">
            <button
              type="submit"
              disabled={mutation.isPending}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {mutation.isPending ? 'Speichern…' : 'Objektdaten speichern'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
