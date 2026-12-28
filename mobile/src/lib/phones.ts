export interface PhoneEntry {
  kind: 'mobile' | 'phone';
  label: string;
  number: string;
}

export function collectPhoneEntries(
  phone?: string | null,
  mobile?: string | null
): PhoneEntry[] {
  const cleanPhone = phone?.trim() || '';
  const cleanMobile = mobile?.trim() || '';
  const entries: PhoneEntry[] = [];

  if (cleanMobile) {
    entries.push({ kind: 'mobile', label: 'Mobil', number: cleanMobile });
  }

  if (cleanPhone) {
    const isDuplicate =
      cleanMobile.length > 0 &&
      cleanPhone.replace(/\s+/g, '') === cleanMobile.replace(/\s+/g, '');
    if (!isDuplicate) {
      entries.push({ kind: 'phone', label: 'Tel.', number: cleanPhone });
    }
  }

  return entries;
}
