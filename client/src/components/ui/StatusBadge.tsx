import {
  BANK_TX_STATUS_LABELS,
  CHARGE_STATUS_LABELS,
  CONTACT_CATEGORY_LABELS,
  DEPOSIT_STATUS_LABELS,
  DEPOSIT_TX_TYPE_LABELS,
  DOCUMENT_CATEGORY_LABELS,
  DUNNING_LEVEL_LABELS,
  DUNNING_STATUS_LABELS,
  HANDOVER_PROTOCOL_TYPE_LABELS,
  LEASE_STATUS_LABELS,
  LETTER_STATUS_LABELS,
  LETTER_TYPE_LABELS,
  MAINTENANCE_PRIORITY_LABELS,
  MAINTENANCE_STATUS_LABELS,
  METER_READING_TYPE_LABELS,
  METER_TYPE_LABELS,
  UNIT_STATUS_LABELS,
  UTILITY_SETTLEMENT_STATUS_LABELS,
  type BankTransactionStatus,
  type CalendarUrgency,
  type ChargeStatus,
  type ContactCategory,
  type DepositStatus,
  type DepositTransactionType,
  type DocumentCategory,
  type DunningLevel,
  type DunningStatus,
  type HandoverProtocolType,
  type LeaseStatus,
  type LetterStatus,
  type LetterType,
  type MaintenancePriority,
  type MaintenanceStatus,
  type MeterReadingType,
  type MeterType,
  type UnitStatus,
  type UtilitySettlementStatus,
} from '@hausverwaltung/shared';

export function UnitStatusBadge({ status }: { status: UnitStatus }) {
  const styles: Record<UnitStatus, string> = {
    rented: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    vacant: 'bg-amber-50 text-amber-800 border-amber-200',
    owner_occupied: 'bg-slate-100 text-slate-700 border-slate-200',
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${styles[status]}`}
    >
      {UNIT_STATUS_LABELS[status]}
    </span>
  );
}

export function LeaseStatusBadge({ status }: { status: LeaseStatus }) {
  const styles: Record<LeaseStatus, string> = {
    active: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    terminated: 'bg-amber-50 text-amber-800 border-amber-200',
    ended: 'bg-slate-100 text-slate-600 border-slate-200',
    draft: 'bg-sky-50 text-sky-700 border-sky-200',
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${styles[status]}`}
    >
      {LEASE_STATUS_LABELS[status]}
    </span>
  );
}

export function DepositStatusBadge({ status }: { status: DepositStatus }) {
  const styles: Record<DepositStatus, string> = {
    paid: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    partial: 'bg-amber-50 text-amber-800 border-amber-200',
    open: 'bg-rose-50 text-rose-700 border-rose-200',
    returned: 'bg-slate-100 text-slate-600 border-slate-200',
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${styles[status]}`}
    >
      {DEPOSIT_STATUS_LABELS[status]}
    </span>
  );
}

export function ContactCategoryBadge({ category }: { category: ContactCategory }) {
  const styles: Record<ContactCategory, string> = {
    property_manager: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    owner: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    craftsman: 'bg-amber-50 text-amber-800 border-amber-200',
    service_provider: 'bg-sky-50 text-sky-700 border-sky-200',
    utility: 'bg-cyan-50 text-cyan-800 border-cyan-200',
    insurance: 'bg-violet-50 text-violet-700 border-violet-200',
    authority: 'bg-rose-50 text-rose-700 border-rose-200',
    other: 'bg-slate-100 text-slate-700 border-slate-200',
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${styles[category]}`}
    >
      {CONTACT_CATEGORY_LABELS[category]}
    </span>
  );
}

export function ChargeStatusBadge({ status }: { status: ChargeStatus }) {
  const styles: Record<ChargeStatus, string> = {
    paid: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    partial: 'bg-amber-50 text-amber-800 border-amber-200',
    open: 'bg-sky-50 text-sky-700 border-sky-200',
    overdue: 'bg-rose-50 text-rose-700 border-rose-200',
  };
  const dotStyles: Record<ChargeStatus, string> = {
    paid: 'bg-emerald-500',
    partial: 'bg-amber-500',
    open: 'bg-sky-500',
    overdue: 'bg-rose-500',
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${styles[status]}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dotStyles[status]}`} />
      {CHARGE_STATUS_LABELS[status]}
    </span>
  );
}

export function BankTxStatusBadge({ status }: { status: BankTransactionStatus }) {
  const styles: Record<BankTransactionStatus, string> = {
    unassigned: 'bg-amber-50 text-amber-800 border-amber-200',
    partial: 'bg-sky-50 text-sky-700 border-sky-200',
    assigned: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    ignored: 'bg-slate-100 text-slate-500 border-slate-200',
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${styles[status]}`}
    >
      {BANK_TX_STATUS_LABELS[status]}
    </span>
  );
}

export function DepositTxTypeBadge({ type }: { type: DepositTransactionType }) {
  const styles: Record<DepositTransactionType, string> = {
    payment_in: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    interest: 'bg-sky-50 text-sky-700 border-sky-200',
    payout: 'bg-slate-100 text-slate-700 border-slate-200',
    retention: 'bg-amber-50 text-amber-800 border-amber-200',
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${styles[type]}`}
    >
      {DEPOSIT_TX_TYPE_LABELS[type]}
    </span>
  );
}

export function DunningLevelBadge({ level }: { level: DunningLevel }) {
  const styles: Record<DunningLevel, string> = {
    1: 'bg-amber-50 text-amber-800 border-amber-200',
    2: 'bg-orange-50 text-orange-800 border-orange-200',
    3: 'bg-rose-50 text-rose-700 border-rose-200',
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${styles[level]}`}
    >
      {DUNNING_LEVEL_LABELS[level]}
    </span>
  );
}

export function DunningStatusBadge({ status }: { status: DunningStatus }) {
  const styles: Record<DunningStatus, string> = {
    created: 'bg-slate-100 text-slate-700 border-slate-200',
    sent: 'bg-sky-50 text-sky-700 border-sky-200',
    settled: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${styles[status]}`}
    >
      {DUNNING_STATUS_LABELS[status]}
    </span>
  );
}

export function AllocatableBadge({ isAllocatable }: { isAllocatable: boolean }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${
        isAllocatable
          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
          : 'border-slate-200 bg-slate-100 text-slate-600'
      }`}
    >
      {isAllocatable ? 'Umlagefähig' : 'Nicht umlagefähig'}
    </span>
  );
}

export function DocumentCategoryBadge({ category }: { category: DocumentCategory }) {
  const styles: Record<DocumentCategory, string> = {
    invoice: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    lease_contract: 'border-sky-200 bg-sky-50 text-sky-700',
    protocol: 'border-indigo-200 bg-indigo-50 text-indigo-700',
    utility_bill: 'border-amber-200 bg-amber-50 text-amber-800',
    correspondence: 'border-slate-200 bg-slate-100 text-slate-700',
    insurance: 'border-violet-200 bg-violet-50 text-violet-700',
    tax: 'border-rose-200 bg-rose-50 text-rose-700',
    meter_reading: 'border-cyan-200 bg-cyan-50 text-cyan-800',
    maintenance: 'border-amber-200 bg-amber-50 text-amber-800',
    energy_certificate: 'border-lime-200 bg-lime-50 text-lime-800',
    house_rules: 'border-teal-200 bg-teal-50 text-teal-800',
    guide: 'border-fuchsia-200 bg-fuchsia-50 text-fuchsia-800',
    other: 'border-slate-200 bg-slate-100 text-slate-600',
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${styles[category]}`}
    >
      {DOCUMENT_CATEGORY_LABELS[category]}
    </span>
  );
}

export function MeterTypeBadge({ type }: { type: MeterType }) {
  const styles: Record<MeterType, string> = {
    electricity: 'border-amber-200 bg-amber-50 text-amber-800',
    cold_water: 'border-sky-200 bg-sky-50 text-sky-700',
    hot_water: 'border-rose-200 bg-rose-50 text-rose-700',
    heating: 'border-orange-200 bg-orange-50 text-orange-800',
    gas: 'border-indigo-200 bg-indigo-50 text-indigo-700',
    other: 'border-slate-200 bg-slate-100 text-slate-700',
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${styles[type]}`}
    >
      {METER_TYPE_LABELS[type]}
    </span>
  );
}

export function MeterReadingTypeBadge({ type }: { type: MeterReadingType }) {
  const styles: Record<MeterReadingType, string> = {
    regular: 'border-slate-200 bg-slate-100 text-slate-700',
    initial: 'border-sky-200 bg-sky-50 text-sky-700',
    move_in: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    move_out: 'border-amber-200 bg-amber-50 text-amber-800',
    meter_change: 'border-indigo-200 bg-indigo-50 text-indigo-700',
    final: 'border-rose-200 bg-rose-50 text-rose-700',
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${styles[type]}`}
    >
      {METER_READING_TYPE_LABELS[type]}
    </span>
  );
}

export function UtilitySettlementStatusBadge({
  status,
}: {
  status: UtilitySettlementStatus;
}) {
  const styles: Record<UtilitySettlementStatus, string> = {
    draft: 'border-slate-200 bg-slate-100 text-slate-700',
    calculated: 'border-sky-200 bg-sky-50 text-sky-700',
    finalized: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${styles[status]}`}
    >
      {UTILITY_SETTLEMENT_STATUS_LABELS[status]}
    </span>
  );
}


export function MaintenanceStatusBadge({ status }: { status: MaintenanceStatus }) {
  const styles: Record<MaintenanceStatus, string> = {
    open: 'border-amber-200 bg-amber-50 text-amber-800',
    in_progress: 'border-sky-200 bg-sky-50 text-sky-700',
    waiting: 'border-violet-200 bg-violet-50 text-violet-700',
    completed: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    cancelled: 'border-slate-200 bg-slate-100 text-slate-500',
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${styles[status]}`}
    >
      {MAINTENANCE_STATUS_LABELS[status]}
    </span>
  );
}

export function MaintenancePriorityBadge({ priority }: { priority: MaintenancePriority }) {
  const styles: Record<MaintenancePriority, string> = {
    low: 'border-slate-200 bg-slate-100 text-slate-600',
    normal: 'border-sky-200 bg-sky-50 text-sky-700',
    high: 'border-amber-200 bg-amber-50 text-amber-800',
    urgent: 'border-rose-200 bg-rose-50 text-rose-700',
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${styles[priority]}`}
    >
      {MAINTENANCE_PRIORITY_LABELS[priority]}
    </span>
  );
}

export function CalendarUrgencyBadge({ urgency }: { urgency: CalendarUrgency }) {
  const styles: Record<CalendarUrgency, string> = {
    overdue: 'border-rose-200 bg-rose-50 text-rose-700',
    soon: 'border-amber-200 bg-amber-50 text-amber-800',
    upcoming: 'border-slate-200 bg-slate-100 text-slate-700',
    done: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  };
  const labels: Record<CalendarUrgency, string> = {
    overdue: 'Überfällig',
    soon: 'Bald fällig',
    upcoming: 'Geplant',
    done: 'Erledigt',
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${styles[urgency]}`}
    >
      {labels[urgency]}
    </span>
  );
}

export function HandoverProtocolTypeBadge({ type }: { type: HandoverProtocolType }) {
  const styles: Record<HandoverProtocolType, string> = {
    move_in: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    move_out: 'border-amber-200 bg-amber-50 text-amber-800',
    interim: 'border-sky-200 bg-sky-50 text-sky-700',
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${styles[type]}`}
    >
      {HANDOVER_PROTOCOL_TYPE_LABELS[type]}
    </span>
  );
}

export function LetterTypeBadge({ type }: { type: LetterType }) {
  const styles: Record<LetterType, string> = {
    rent_increase: 'border-amber-200 bg-amber-50 text-amber-800',
    termination_confirmation: 'border-rose-200 bg-rose-50 text-rose-700',
    landlord_certificate: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    advance_adjustment: 'border-sky-200 bg-sky-50 text-sky-700',
    appointment_notice: 'border-indigo-200 bg-indigo-50 text-indigo-700',
    warning: 'border-orange-200 bg-orange-50 text-orange-800',
    privacy_notice: 'border-cyan-200 bg-cyan-50 text-cyan-800',
    deposit_confirmation: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    welcome_info: 'border-teal-200 bg-teal-50 text-teal-800',
    heating_ventilation_guide: 'border-sky-200 bg-sky-50 text-sky-800',
    house_rules: 'border-violet-200 bg-violet-50 text-violet-800',
    sepa_mandate: 'border-indigo-200 bg-indigo-50 text-indigo-800',
    general: 'border-slate-200 bg-slate-100 text-slate-700',
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${styles[type]}`}
    >
      {LETTER_TYPE_LABELS[type]}
    </span>
  );
}

export function LetterStatusBadge({ status }: { status: LetterStatus }) {
  const styles: Record<LetterStatus, string> = {
    draft: 'border-slate-200 bg-slate-100 text-slate-700',
    finalized: 'border-sky-200 bg-sky-50 text-sky-700',
    sent: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${styles[status]}`}
    >
      {LETTER_STATUS_LABELS[status]}
    </span>
  );
}
