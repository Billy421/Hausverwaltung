import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  CheckCircle2,
  FileText,
  Mail,
  Pencil,
  Plus,
  Printer,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import {
  LETTER_STATUS_LABELS,
  LETTER_TYPE_LABELS,
  addMonthsIso,
  formatCents,
  formatDateDe,
  todayIsoDate,
  type CreateLetterInput,
  type LeaseDetail,
  type LetterDetail,
  type LetterMetadata,
  type LetterStatus,
  type LetterType,
  type Property,
} from '@hausverwaltung/shared';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { EmptyState } from '../ui/EmptyState';
import { EuroInput } from '../ui/EuroInput';
import { Modal } from '../ui/Modal';
import { LetterStatusBadge, LetterTypeBadge } from '../ui/StatusBadge';
import { useToast } from '../ui/ToastProvider';
import { api } from '../../lib/api';

const LETTER_TYPES = Object.keys(LETTER_TYPE_LABELS) as LetterType[];
const LETTER_STATUSES = Object.keys(LETTER_STATUS_LABELS) as LetterStatus[];

interface LetterFormState {
  letterType: LetterType;
  status: LetterStatus;
  unitId: string;
  leaseId: string;
  tenantId: string;
  letterDate: string;
  recipientName: string;
  recipientAddress: string;
  subject: string;
  salutation: string;
  body: string;
  closing: string;
  currentColdRentCents: number | null;
  newColdRentCents: number | null;
  effectiveDate: string;
  consentDeadline: string;
  justification: string;
}

function buildSalutation(lease: LeaseDetail | undefined): string {
  if (!lease || lease.tenants.length === 0) return 'Sehr geehrte Damen und Herren,';
  const names = lease.tenants.map((t) =>
    t.salutation ? `${t.salutation} ${t.lastName}` : t.fullName
  );
  return `Sehr geehrte(r) ${names.join(', ')},`;
}

function buildRecipientName(lease: LeaseDetail | undefined): string {
  if (!lease || lease.tenants.length === 0) return '';
  return lease.tenants.map((t) => t.fullName).join(' & ');
}

function buildPropertyAddress(property: Property | undefined, unitCode?: string): string {
  if (!property) return '';
  return [
    property.street,
    [property.postalCode, property.city].filter(Boolean).join(' '),
    unitCode ? `Wohneinheit ${unitCode}` : null,
  ]
    .filter(Boolean)
    .join('\n');
}

function buildTemplateTexts(
  type: LetterType,
  lease: LeaseDetail | undefined,
  property: Property | undefined,
  letterDate: string,
  extra?: {
    currentColdRentCents?: number;
    newColdRentCents?: number;
    effectiveDate?: string;
    consentDeadline?: string;
    justification?: string;
  }
): { subject: string; body: string } {
  const unitLabel = lease ? `${lease.unitCode} (${lease.unitName})` : 'Ihre Mieteinheit';

  switch (type) {
    case 'rent_increase': {
      const cur = extra?.currentColdRentCents ?? lease?.currentRent?.coldRentCents ?? 0;
      const next = extra?.newColdRentCents ?? cur;
      const eff = extra?.effectiveDate || addMonthsIso(letterDate.slice(0, 7) + '-01', 3);
      const deadline = extra?.consentDeadline || addMonthsIso(letterDate.slice(0, 7) + '-01', 2);
      const just =
        extra?.justification ||
        'Die Anpassung orientiert sich an der ortsüblichen Vergleichsmiete sowie der allgemeinen Entwicklung der Bewirtschaftungskosten.';
      return {
        subject: `Mieterhöhungsverlangen gemäß § 558 BGB – ${unitLabel}`,
        body: `für die von Ihnen gemietete Wohnung ${unitLabel} beträgt die monatliche Nettokaltmiete derzeit ${formatCents(cur)}.\n\nGemäß § 558 BGB bitten wir um Ihre Zustimmung zur Erhöhung der monatlichen Nettokaltmiete auf ${formatCents(next)} mit Wirkung ab dem ${formatDateDe(eff)}.\n\n${just}\n\nWir bitten Sie, uns Ihre schriftliche Zustimmung bis zum ${formatDateDe(deadline)} unter Verwendung des beigefügten Rückabschnitts zukommen zu lassen.`,
      };
    }
    case 'landlord_certificate': {
      const moveIn = lease?.startDate ? formatDateDe(lease.startDate) : '[Einzugsdatum]';
      const landlord = property?.landlordName || property?.name || '[Vermieter]';
      const addr = [property?.street, [property?.postalCode, property?.city].filter(Boolean).join(' ')]
        .filter(Boolean)
        .join(', ');
      return {
        subject: `Wohnungsgeberbestätigung gemäß § 19 Abs. 3 BMG – ${unitLabel}`,
        body: `hiermit wird gemäß § 19 Bundesmeldegesetz (BMG) bestätigt, dass folgende Person(en) am ${moveIn} in die nachstehend genannte Wohnung eingezogen sind:\n\nAnschrift der Wohnung: ${addr || '[Anschrift]'}, Einheit ${unitLabel}\nEinziehende Person(en): ${buildRecipientName(lease) || '[Name(n)]'}\nName und Anschrift des Wohnungsgebers: ${landlord}${property?.landlordAddress ? `, ${property.landlordAddress}` : ''}\n\nDer Wohnungsgeber ist zugleich Eigentümer der Wohnung.`,
      };
    }
    case 'termination_confirmation': {
      const end = lease?.endDate ? formatDateDe(lease.endDate) : '[Mietende]';
      return {
        subject: `Bestätigung Ihrer Kündigung – ${unitLabel}`,
        body: `hiermit bestätigen wir den Eingang Ihres Kündigungsschreibens für die Wohnung ${unitLabel}.\n\nDas Mietverhältnis endet fristgerecht mit Ablauf des ${end}.\n\nBitte setzen Sie sich rechtzeitig wegen eines Termins zur Vorabnahme und Wohnungsübergabe mit uns in Verbindung. Bei der Übergabe sind sämtliche Schlüssel sowie aktuelle Zählerstände zu übergeben.`,
      };
    }
    case 'advance_adjustment': {
      const curOp = lease?.currentRent?.operatingCostAdvanceCents ?? 0;
      const curHeat = lease?.currentRent?.heatingAdvanceCents ?? 0;
      return {
        subject: `Anpassung der Betriebskostenvorauszahlung gemäß § 560 Abs. 4 BGB – ${unitLabel}`,
        body: `auf Grundlage der aktuellen Betriebskostenabrechnung passen wir die monatlichen Vorauszahlungen für ${unitLabel} gemäß § 560 Abs. 4 BGB ab dem [Datum] wie folgt an:\n\nBisherige Vorauszahlung (BK + HK): ${formatCents(curOp + curHeat)} / Monat\nNeue Vorauszahlung: [Neuer Betrag] / Monat\n\nBitte passen Sie Ihren Dauerauftrag entsprechend an.`,
      };
    }
    case 'appointment_notice':
      return {
        subject: `Terminankündigung / Handwerkereinsatz – ${unitLabel}`,
        body: `in Ihrer Wohnung / im Haus stehen erforderliche Wartungs- bzw. Instandhaltungsarbeiten an.\n\nGeplanter Termin: [Datum, Uhrzeit]\nAusführende Firma: [Handwerker / Firma]\nAnlass: [Beschreibung]\n\nWir bitten Sie, den Zugang zu den betroffenen Bereichen zu ermöglichen oder sich bei Terminänderungsbedarf kurzfristig bei uns zu melden.`,
      };
    case 'warning':
      return {
        subject: `Hinweis / Abmahnung wegen Verstoßes gegen die Hausordnung – ${unitLabel}`,
        body: `leider mussten wir feststellen, dass es im Zusammenhang mit dem Mietverhältnis ${unitLabel} zu folgendem Verstoß gekommen ist:\n\n[Konkrete Beschreibung mit Datum/Uhrzeit]\n\nWir bitten Sie eindringlich, dies ab sofort zu unterlassen und den vertraglichen Pflichten nachzukommen.`,
      };
    case 'privacy_notice': {
      const landlord = property?.landlordName || property?.name || '[Name Vermieter]';
      const landlordAddress =
        property?.landlordAddress ||
        [property?.street, [property?.postalCode, property?.city].filter(Boolean).join(' ')]
          .filter(Boolean)
          .join(', ') ||
        '[Anschrift Vermieter]';
      const contactLines = [
        landlord,
        landlordAddress,
        property?.landlordPhone ? `Telefon: ${property.landlordPhone}` : null,
        property?.landlordEmail ? `E-Mail: ${property.landlordEmail}` : null,
      ]
        .filter(Boolean)
        .join('\n');

      return {
        subject: `Informationen zur Verarbeitung personenbezogener Daten gemäß Art. 13 DSGVO – ${unitLabel}`,
        body: `nachfolgend informieren wir Sie gemäß Art. 13 der Datenschutz-Grundverordnung (DSGVO) über die Verarbeitung Ihrer personenbezogenen Daten im Zusammenhang mit Ihrem Mietverhältnis für ${unitLabel}.\n\n1. Verantwortlicher (Art. 13 Abs. 1 lit. a DSGVO)\n${contactLines}\n\n2. Verarbeitete Datenkategorien\nIm Rahmen des Mietverhältnisses verarbeiten wir insbesondere folgende personenbezogene Daten: Stamm- und Kontaktdaten (Name, Anrede, Anschrift, Telefonnummer, E-Mail-Adresse), Vertragsdaten (Mietvertrag, Ein- und Auszugsdaten, Personenzahl, Kautionsdaten), Zahlungs- und Bankdaten (IBAN, BIC, Mietzahlungen, Mahnungen, Nebenkostenabrechnungen) sowie Korrespondenz, Übergabeprotokolle und verbrauchsbezogene Zählerstände.\n\n3. Zwecke und Rechtsgrundlagen der Verarbeitung\nDie Verarbeitung erfolgt zur Anbahnung, Durchführung und Beendigung des Mietvertrags einschließlich Nebenkostenabrechnung, Kommunikation und Instandhaltung (Art. 6 Abs. 1 lit. b DSGVO), zur Erfüllung gesetzlicher Pflichten – insbesondere steuerrechtlicher Nachweis- und Aufbewahrungspflichten (Art. 6 Abs. 1 lit. c DSGVO) – sowie zur Wahrung berechtigter Interessen, etwa zur Geltendmachung oder Durchsetzung von Forderungen im Mahnwesen (Art. 6 Abs. 1 lit. f DSGVO).\n\n4. Empfänger personenbezogener Daten\nEine Weitergabe erfolgt nur, soweit dies für die Durchführung des Mietvertrags, gesetzliche Pflichten oder berechtigte Interessen erforderlich ist. Mögliche Empfänger sind insbesondere Messdienstleister (z. B. für Heiz- und Wasserkostenabrechnung), beauftragte Handwerker und Dienstleister (zur Terminvereinbarung bei Reparaturen/Wartung), Banken (Zahlungsverkehr), Steuerberater, Finanzämter, Versicherungen sowie im Streitfall Rechtsbeistände. Eine Übermittlung in Drittländer außerhalb der EU/des EWR findet durch uns nicht statt.\n\n5. Speicherdauer\nIhre Daten werden für die Dauer des Mietverhältnisses gespeichert. Nach Beendigung werden sie im Rahmen der gesetzlichen Verjährungsfristen (regelmäßig 3 Jahre gemäß § 195 BGB zuzüglich Abrechnungsfristen) sowie steuer- und handelsrechtlicher Aufbewahrungspflichten (in der Regel 6 bis 10 Jahre gemäß § 147 AO) aufbewahrt und anschließend gelöscht oder anonymisiert.\n\n6. Ihre Rechte als betroffene Person\nSie haben gegenüber dem Verantwortlichen das Recht auf Auskunft (Art. 15 DSGVO), Berichtigung (Art. 16 DSGVO), Löschung (Art. 17 DSGVO), Einschränkung der Verarbeitung (Art. 18 DSGVO), Datenübertragbarkeit (Art. 20 DSGVO) sowie Widerspruch gegen Verarbeitungen auf Grundlage berechtigter Interessen (Art. 21 DSGVO). Zudem haben Sie das Recht, sich bei einer zuständigen Landesdatenschutz-Aufsichtsbehörde über die Verarbeitung Ihrer personenbezogenen Daten zu beschweren (Art. 77 DSGVO).\n\n7. Pflicht zur Bereitstellung der Daten (Art. 13 Abs. 2 lit. e DSGVO)\nDie Bereitstellung der genannten Daten ist für den Abschluss und die ordnungsgemäße Durchführung des Mietverhältnisses erforderlich. Ohne diese Daten kann der Mietvertrag nicht geschlossen oder erfüllt werden.`,
      };
    }
    default:
      return {
        subject: `Mitteilung zum Mietverhältnis – ${unitLabel}`,
        body: `bezüglich des Mietverhältnisses für ${unitLabel} möchten wir Ihnen Folgendes mitteilen:\n\n[Ihr Text]`,
      };
  }
}

export function LettersTab() {
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useToast();

  const [typeFilter, setTypeFilter] = useState<LetterType | ''>('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<LetterDetail | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<LetterDetail | null>(null);

  const { data: letters = [], isLoading } = useQuery({
    queryKey: ['letters'],
    queryFn: () => api.listLetters(),
  });

  const { data: leases = [] } = useQuery({
    queryKey: ['leases'],
    queryFn: () => api.listLeases(),
  });

  const { data: property } = useQuery({
    queryKey: ['property'],
    queryFn: api.getProperty,
  });

  const [form, setForm] = useState<LetterFormState>(() => ({
    letterType: 'general',
    status: 'draft',
    unitId: '',
    leaseId: '',
    tenantId: '',
    letterDate: todayIsoDate(),
    recipientName: '',
    recipientAddress: '',
    subject: '',
    salutation: 'Sehr geehrte Damen und Herren,',
    body: '',
    closing: 'Mit freundlichen Grüßen',
    currentColdRentCents: null,
    newColdRentCents: null,
    effectiveDate: addMonthsIso(todayIsoDate().slice(0, 7) + '-01', 3),
    consentDeadline: addMonthsIso(todayIsoDate().slice(0, 7) + '-01', 2),
    justification: '',
  }));

  const filteredLetters = useMemo(() => {
    if (!typeFilter) return letters;
    return letters.filter((l) => l.letterType === typeFilter);
  }, [letters, typeFilter]);

  const rentIncreaseStats = useMemo(() => {
    if (
      form.letterType !== 'rent_increase' ||
      !form.currentColdRentCents ||
      !form.newColdRentCents
    ) {
      return null;
    }
    const diff = form.newColdRentCents - form.currentColdRentCents;
    const pct = Math.round((diff / form.currentColdRentCents) * 10000) / 100;
    return { diff, pct };
  }, [form.letterType, form.currentColdRentCents, form.newColdRentCents]);

  const invalidateLetters = () => {
    queryClient.invalidateQueries({ queryKey: ['letters'] });
    queryClient.invalidateQueries({ queryKey: ['documents'] });
    queryClient.invalidateQueries({ queryKey: ['leases'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const saveMutation = useMutation({
    mutationFn: (payload: CreateLetterInput) =>
      editing ? api.updateLetter(editing.id, payload) : api.createLetter(payload),
    onSuccess: () => {
      invalidateLetters();
      setModalOpen(false);
      showSuccess(editing ? 'Schreiben aktualisiert.' : 'Schreiben gespeichert.');
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    },
  });

  const archiveMutation = useMutation({
    mutationFn: (id: number) => api.archiveLetter(id),
    onSuccess: () => {
      invalidateLetters();
      showSuccess('PDF in der Dokumentenablage archiviert.');
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Archivierung fehlgeschlagen.');
    },
  });

  const applyRentMutation = useMutation({
    mutationFn: (id: number) => api.applyRentIncreaseFromLetter(id),
    onSuccess: () => {
      invalidateLetters();
      showSuccess('Neue Kaltmiete wurde als Mietkondition im Vertrag hinterlegt.');
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Übernahme fehlgeschlagen.');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.deleteLetter(id),
    onSuccess: () => {
      invalidateLetters();
      setDeleteTarget(null);
      showSuccess('Schreiben gelöscht.');
    },
    onError: (err) => {
      setDeleteTarget(null);
      showError(err instanceof Error ? err.message : 'Löschen fehlgeschlagen.');
    },
  });

  const openCreateWithTemplate = (type: LetterType) => {
    setEditing(null);
    const today = todayIsoDate();
    const defaultLease = leases.find((l) => l.status === 'active') ?? leases[0];
    const curCold = defaultLease?.currentRent?.coldRentCents ?? null;
    const eff = addMonthsIso(today.slice(0, 7) + '-01', 3);
    const deadline = addMonthsIso(today.slice(0, 7) + '-01', 2);
    const texts = buildTemplateTexts(type, defaultLease, property, today, {
      currentColdRentCents: curCold ?? 0,
      newColdRentCents: curCold ?? 0,
      effectiveDate: eff,
      consentDeadline: deadline,
    });

    setForm({
      letterType: type,
      status: 'draft',
      unitId: defaultLease ? String(defaultLease.unitId) : '',
      leaseId: defaultLease ? String(defaultLease.id) : '',
      tenantId: defaultLease?.tenants[0] ? String(defaultLease.tenants[0].tenantId) : '',
      letterDate: today,
      recipientName: buildRecipientName(defaultLease),
      recipientAddress: buildPropertyAddress(property, defaultLease?.unitCode),
      subject: texts.subject,
      salutation: buildSalutation(defaultLease),
      body: texts.body,
      closing: 'Mit freundlichen Grüßen',
      currentColdRentCents: curCold,
      newColdRentCents: curCold,
      effectiveDate: eff,
      consentDeadline: deadline,
      justification: '',
    });
    setModalOpen(true);
  };

  const openEdit = (l: LetterDetail) => {
    setEditing(l);
    setForm({
      letterType: l.letterType,
      status: l.status,
      unitId: l.unitId ? String(l.unitId) : '',
      leaseId: l.leaseId ? String(l.leaseId) : '',
      tenantId: l.tenantId ? String(l.tenantId) : '',
      letterDate: l.letterDate,
      recipientName: l.recipientName,
      recipientAddress: l.recipientAddress ?? '',
      subject: l.subject,
      salutation: l.salutation,
      body: l.body,
      closing: l.closing,
      currentColdRentCents: l.metadata?.currentColdRentCents ?? null,
      newColdRentCents: l.metadata?.newColdRentCents ?? null,
      effectiveDate: l.metadata?.effectiveDate ?? addMonthsIso(l.letterDate.slice(0, 7) + '-01', 3),
      consentDeadline: l.metadata?.consentDeadline ?? '',
      justification: l.metadata?.justification ?? '',
    });
    setModalOpen(true);
  };

  const handleLeaseChange = (leaseIdStr: string) => {
    const lease = leases.find((l) => String(l.id) === leaseIdStr);
    const curCold = lease?.currentRent?.coldRentCents ?? null;
    const texts = buildTemplateTexts(form.letterType, lease, property, form.letterDate, {
      currentColdRentCents: curCold ?? 0,
      newColdRentCents: curCold ?? 0,
      effectiveDate: form.effectiveDate,
      consentDeadline: form.consentDeadline,
      justification: form.justification,
    });
    setForm((prev) => ({
      ...prev,
      leaseId: leaseIdStr,
      unitId: lease ? String(lease.unitId) : '',
      tenantId: lease?.tenants[0] ? String(lease.tenants[0].tenantId) : '',
      recipientName: lease ? buildRecipientName(lease) : prev.recipientName,
      recipientAddress: lease ? buildPropertyAddress(property, lease.unitCode) : prev.recipientAddress,
      salutation: lease ? buildSalutation(lease) : prev.salutation,
      subject: texts.subject,
      body: texts.body,
      currentColdRentCents: curCold,
      newColdRentCents: curCold,
    }));
  };

  const regenerateBodyFromRentIncrease = (nextCold: number | null) => {
    const lease = leases.find((l) => String(l.id) === form.leaseId);
    const texts = buildTemplateTexts('rent_increase', lease, property, form.letterDate, {
      currentColdRentCents: form.currentColdRentCents ?? 0,
      newColdRentCents: nextCold ?? form.currentColdRentCents ?? 0,
      effectiveDate: form.effectiveDate,
      consentDeadline: form.consentDeadline,
      justification: form.justification,
    });
    setForm((prev) => ({
      ...prev,
      newColdRentCents: nextCold,
      subject: texts.subject,
      body: texts.body,
    }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    let metadata: LetterMetadata = null;
    if (form.letterType === 'rent_increase') {
      const cur = form.currentColdRentCents ?? 0;
      const next = form.newColdRentCents ?? cur;
      const diff = next - cur;
      const pct = cur > 0 ? Math.round((diff / cur) * 10000) / 100 : 0;
      metadata = {
        ...(editing?.metadata ?? {}),
        currentColdRentCents: cur,
        newColdRentCents: next,
        increaseCents: diff,
        increasePercent: pct,
        effectiveDate: form.effectiveDate,
        consentDeadline: form.consentDeadline || null,
        justification: form.justification.trim() || null,
      };
    }

    saveMutation.mutate({
      letterType: form.letterType,
      status: form.status,
      unitId: form.unitId ? Number(form.unitId) : null,
      leaseId: form.leaseId ? Number(form.leaseId) : null,
      tenantId: form.tenantId ? Number(form.tenantId) : null,
      letterDate: form.letterDate,
      recipientName: form.recipientName.trim(),
      recipientAddress: form.recipientAddress.trim() || null,
      subject: form.subject.trim(),
      salutation: form.salutation.trim(),
      body: form.body.trim(),
      closing: form.closing.trim() || 'Mit freundlichen Grüßen',
      metadata,
    });
  };

  return (
    <div className="space-y-6">
      {/* Quick Templates */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
          Schnellstart aus Vorlage (DIN 5008 PDF)
        </p>
        <div className="flex flex-wrap gap-2">
          {LETTER_TYPES.map((type) => (
            <button
              key={type}
              type="button"
              onClick={() => openCreateWithTemplate(type)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                type === 'rent_increase'
                  ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                  : type === 'privacy_notice'
                    ? 'border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{LETTER_TYPE_LABELS[type]}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as LetterType | '')}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
        >
          <option value="">Alle Schreibenarten</option>
          {LETTER_TYPES.map((t) => (
            <option key={t} value={t}>
              {LETTER_TYPE_LABELS[t]}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={() => openCreateWithTemplate('general')}
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
        >
          <Plus className="h-4 w-4" />
          Neues Schreiben
        </button>
      </div>

      {/* List */}
      {isLoading ? (
        <div className="h-48 animate-pulse rounded-xl bg-slate-200" />
      ) : filteredLetters.length === 0 ? (
        <EmptyState
          icon={<Mail className="h-6 w-6" />}
          title="Noch keine Schreiben erstellt"
          description="Erstellen Sie DIN-5008-konforme Mieterhöhungen, Wohnungsgeberbestätigungen, Kündigungsbestätigungen oder allgemeine Mieterschreiben als PDF."
          action={
            <button
              type="button"
              onClick={() => openCreateWithTemplate('rent_increase')}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
            >
              <Plus className="h-4 w-4" />
              Erstes Schreiben erstellen
            </button>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Datum</th>
                  <th className="px-4 py-3">Art & Status</th>
                  <th className="px-4 py-3">Empfänger / Einheit</th>
                  <th className="px-4 py-3">Betreff / Details</th>
                  <th className="px-4 py-3 text-right">Aktionen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLetters.map((l) => {
                  const isRentIncrease = l.letterType === 'rent_increase';
                  const isApplied = Boolean(l.metadata?.appliedRentScheduleId);

                  return (
                    <tr key={l.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono text-xs text-slate-700">
                        {formatDateDe(l.letterDate)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col items-start gap-1">
                          <LetterTypeBadge type={l.letterType} />
                          <LetterStatusBadge status={l.status} />
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{l.recipientName}</div>
                        {l.unitCode && (
                          <div className="text-xs text-slate-500">
                            {l.unitCode} ({l.unitName})
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-800">{l.subject}</div>
                        {isRentIncrease &&
                          typeof l.metadata?.newColdRentCents === 'number' &&
                          l.metadata?.effectiveDate && (
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                              <span className="text-slate-600">
                                Neue Kaltmiete: <strong>{formatCents(l.metadata.newColdRentCents)}</strong> ab{' '}
                                {formatDateDe(l.metadata.effectiveDate)}
                              </span>
                              {isApplied && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                                  <CheckCircle2 className="h-3 w-3" />
                                  In Vertrag übernommen
                                </span>
                              )}
                            </div>
                          )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1">
                          <a
                            href={api.letterPdfUrl(l.id)}
                            target="_blank"
                            rel="noreferrer"
                            title="PDF öffnen / drucken"
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <Printer className="h-3.5 w-3.5" />
                            <span>PDF</span>
                          </a>

                          {!l.documentId ? (
                            <button
                              type="button"
                              onClick={() => archiveMutation.mutate(l.id)}
                              disabled={archiveMutation.isPending}
                              title="In Dokumentenablage archivieren"
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              <Archive className="h-3.5 w-3.5" />
                              <span>Archivieren</span>
                            </button>
                          ) : (
                            <a
                              href={api.getDocumentFileUrl(l.documentId)}
                              target="_blank"
                              rel="noreferrer"
                              title="Archiviertes Dokument öffnen"
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
                            >
                              <FileText className="h-3.5 w-3.5" />
                              <span>Archiviert</span>
                            </a>
                          )}

                          {isRentIncrease && l.leaseId && !isApplied && (
                            <button
                              type="button"
                              onClick={() => applyRentMutation.mutate(l.id)}
                              disabled={applyRentMutation.isPending}
                              className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-amber-700 disabled:opacity-50"
                            >
                              <TrendingUp className="h-3.5 w-3.5" />
                              <span>In Vertrag übernehmen</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => openEdit(l)}
                            title="Bearbeiten"
                            className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(l)}
                            title="Löschen"
                            className="rounded p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Schreiben bearbeiten' : 'Neues Schreiben erstellen'}
        maxWidthClass="max-w-4xl"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700">Schreibenart</label>
              <select
                value={form.letterType}
                onChange={(e) => {
                  const nextType = e.target.value as LetterType;
                  const lease = leases.find((l) => String(l.id) === form.leaseId);
                  const texts = buildTemplateTexts(nextType, lease, property, form.letterDate, {
                    currentColdRentCents: form.currentColdRentCents ?? 0,
                    newColdRentCents: form.newColdRentCents ?? 0,
                    effectiveDate: form.effectiveDate,
                    consentDeadline: form.consentDeadline,
                    justification: form.justification,
                  });
                  setForm((prev) => ({
                    ...prev,
                    letterType: nextType,
                    subject: texts.subject,
                    body: texts.body,
                  }));
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              >
                {LETTER_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {LETTER_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Datum *</label>
              <input
                type="date"
                required
                value={form.letterDate}
                onChange={(e) => setForm({ ...form, letterDate: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Status</label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as LetterStatus })}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              >
                {LETTER_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {LETTER_STATUS_LABELS[s]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              Mietvertrag (befüllt Empfänger, Einheit & aktuelle Miete vor)
            </label>
            <select
              value={form.leaseId}
              onChange={(e) => handleLeaseChange(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
            >
              <option value="">— Kein Mietvertrag ausgewählt —</option>
              {leases.map((l) => (
                <option key={l.id} value={String(l.id)}>
                  {l.unitCode} ({l.unitName}) · {l.tenants.map((t) => t.fullName).join(', ')}
                  {l.currentRent ? ` · Kaltmiete ${formatCents(l.currentRent.coldRentCents)}` : ''}
                </option>
              ))}
            </select>
          </div>

          {form.letterType === 'privacy_notice' && (
            <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs text-sky-900">
              <strong className="font-semibold">Hinweis zur Vorlage:</strong> Dieses Schreiben
              deckt die wesentlichen Informationspflichten nach Art. 13 DSGVO für private Vermieter
              ab und ersetzt keine Rechtsberatung. Bitte prüfen Sie vor dem Versand insbesondere die
              genannten Empfänger (z. B. Messdienstleister, Hausverwaltung, Steuerberater) und
              ergänzen Sie den Text bei Bedarf.
            </div>
          )}

          {form.letterType === 'rent_increase' && (
            <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-amber-900">
                  Mieterhöhung (§ 558 BGB) berechnen
                </p>
                {rentIncreaseStats && (
                  <span
                    className={`text-xs font-semibold ${
                      rentIncreaseStats.pct > 20
                        ? 'text-rose-700'
                        : rentIncreaseStats.pct > 15
                          ? 'text-amber-800'
                          : 'text-emerald-800'
                    }`}
                  >
                    Erhöhung: +{formatCents(rentIncreaseStats.diff)} (+
                    {rentIncreaseStats.pct.toFixed(2).replace('.', ',')} %)
                    {rentIncreaseStats.pct > 20
                      ? ' · Achtung: > 20 % Kappungsgrenze!'
                      : rentIncreaseStats.pct > 15
                        ? ' · Hinweis: > 15 % (angespannter Wohnungsmarkt prüfen)'
                        : ''}
                  </span>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Bisherige Kaltmiete</label>
                  <EuroInput
                    valueCents={form.currentColdRentCents ?? 0}
                    onChangeCents={(c: number) => setForm({ ...form, currentColdRentCents: c })}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Neue Kaltmiete *</label>
                  <EuroInput
                    valueCents={form.newColdRentCents ?? 0}
                    onChangeCents={(c: number) => regenerateBodyFromRentIncrease(c)}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Wirksam ab *</label>
                  <input
                    type="date"
                    value={form.effectiveDate}
                    onChange={(e) => setForm({ ...form, effectiveDate: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Zustimmungsfrist</label>
                  <input
                    type="date"
                    value={form.consentDeadline}
                    onChange={(e) => setForm({ ...form, consentDeadline: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">Empfängername *</label>
              <input
                type="text"
                required
                value={form.recipientName}
                onChange={(e) => setForm({ ...form, recipientName: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Empfängeradresse</label>
              <textarea
                rows={2}
                value={form.recipientAddress}
                onChange={(e) => setForm({ ...form, recipientAddress: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">Betreff *</label>
              <input
                type="text"
                required
                value={form.subject}
                onChange={(e) => setForm({ ...form, subject: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Anrede *</label>
              <input
                type="text"
                required
                value={form.salutation}
                onChange={(e) => setForm({ ...form, salutation: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">Brieftext *</label>
            <textarea
              rows={8}
              required
              value={form.body}
              onChange={(e) => setForm({ ...form, body: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm leading-relaxed focus:border-emerald-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">Grußformel</label>
            <input
              type="text"
              value={form.closing}
              onChange={(e) => setForm({ ...form, closing: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-3 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              disabled={saveMutation.isPending}
              className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {saveMutation.isPending ? 'Speichern…' : 'Speichern'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
        title="Schreiben löschen"
        message={`Möchten Sie das Schreiben "${deleteTarget?.subject}" wirklich löschen?`}
        isLoading={deleteMutation.isPending}
      />
    </div>
  );
}
