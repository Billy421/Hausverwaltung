-- Kontakte (Hausverwaltung, Handwerker, Dienstleister, Versorger, Eigentümer, etc.)

CREATE TABLE IF NOT EXISTS contacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category TEXT NOT NULL CHECK (
    category IN (
      'property_manager',
      'owner',
      'craftsman',
      'service_provider',
      'utility',
      'insurance',
      'authority',
      'other'
    )
  ),
  contact_type TEXT NOT NULL DEFAULT 'company' CHECK (contact_type IN ('company', 'person')),
  company_name TEXT,
  salutation TEXT,
  first_name TEXT,
  last_name TEXT,
  trade TEXT,
  email TEXT,
  phone TEXT,
  mobile TEXT,
  website TEXT,
  street TEXT,
  postal_code TEXT,
  city TEXT,
  iban TEXT,
  bic TEXT,
  customer_number TEXT,
  creditor_number TEXT,
  notes TEXT,
  is_favorite INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_contacts_category ON contacts(category);
CREATE INDEX IF NOT EXISTS idx_contacts_favorite ON contacts(is_favorite);
