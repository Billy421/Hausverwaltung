-- Phase 5: Instandhaltung (Reparatur-Tickets), Fristenkalender, Übergabeprotokolle & Schreiben

CREATE TABLE IF NOT EXISTS maintenance_tickets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  property_id INTEGER NOT NULL DEFAULT 1 REFERENCES properties(id) ON DELETE CASCADE,
  unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
  tenant_id INTEGER REFERENCES tenants(id) ON DELETE SET NULL,
  contact_id INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
  expense_id INTEGER REFERENCES expenses(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT,
  category TEXT NOT NULL DEFAULT 'repair' CHECK (
    category IN ('repair', 'maintenance', 'inspection', 'damage', 'modernization', 'other')
  ),
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (
    priority IN ('low', 'normal', 'high', 'urgent')
  ),
  status TEXT NOT NULL DEFAULT 'open' CHECK (
    status IN ('open', 'in_progress', 'waiting', 'completed', 'cancelled')
  ),
  reported_date TEXT NOT NULL,
  due_date TEXT,
  scheduled_date TEXT,
  completed_date TEXT,
  estimated_cost_cents INTEGER CHECK (estimated_cost_cents IS NULL OR estimated_cost_cents >= 0),
  actual_cost_cents INTEGER CHECK (actual_cost_cents IS NULL OR actual_cost_cents >= 0),
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_maintenance_tickets_status ON maintenance_tickets(status);
CREATE INDEX IF NOT EXISTS idx_maintenance_tickets_priority ON maintenance_tickets(priority);
CREATE INDEX IF NOT EXISTS idx_maintenance_tickets_unit ON maintenance_tickets(unit_id);
CREATE INDEX IF NOT EXISTS idx_maintenance_tickets_contact ON maintenance_tickets(contact_id);
CREATE INDEX IF NOT EXISTS idx_maintenance_tickets_due_date ON maintenance_tickets(due_date);

CREATE TABLE IF NOT EXISTS calendar_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  property_id INTEGER NOT NULL DEFAULT 1 REFERENCES properties(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  event_type TEXT NOT NULL DEFAULT 'deadline' CHECK (
    event_type IN (
      'deadline',
      'appointment',
      'inspection',
      'maintenance',
      'lease_notice',
      'rent_increase',
      'utility_deadline',
      'other'
    )
  ),
  event_date TEXT NOT NULL,
  event_time TEXT,
  reminder_days INTEGER NOT NULL DEFAULT 14 CHECK (reminder_days >= 0 AND reminder_days <= 365),
  recurrence TEXT NOT NULL DEFAULT 'none' CHECK (
    recurrence IN ('none', 'monthly', 'quarterly', 'yearly')
  ),
  status TEXT NOT NULL DEFAULT 'open' CHECK (
    status IN ('open', 'done', 'cancelled')
  ),
  completed_at TEXT,
  unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
  lease_id INTEGER REFERENCES leases(id) ON DELETE SET NULL,
  contact_id INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
  ticket_id INTEGER REFERENCES maintenance_tickets(id) ON DELETE SET NULL,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_calendar_events_date ON calendar_events(event_date);
CREATE INDEX IF NOT EXISTS idx_calendar_events_status ON calendar_events(status);
CREATE INDEX IF NOT EXISTS idx_calendar_events_type ON calendar_events(event_type);

CREATE TABLE IF NOT EXISTS handover_protocols (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  property_id INTEGER NOT NULL DEFAULT 1 REFERENCES properties(id) ON DELETE CASCADE,
  unit_id INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  lease_id INTEGER REFERENCES leases(id) ON DELETE SET NULL,
  protocol_type TEXT NOT NULL CHECK (protocol_type IN ('move_in', 'move_out', 'interim')),
  protocol_date TEXT NOT NULL,
  landlord_representative TEXT,
  tenant_names TEXT,
  witness_names TEXT,
  keys_json TEXT NOT NULL DEFAULT '[]',
  meters_json TEXT NOT NULL DEFAULT '[]',
  rooms_json TEXT NOT NULL DEFAULT '[]',
  general_notes TEXT,
  agreements TEXT,
  document_id INTEGER REFERENCES documents(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_handover_protocols_unit ON handover_protocols(unit_id);
CREATE INDEX IF NOT EXISTS idx_handover_protocols_lease ON handover_protocols(lease_id);
CREATE INDEX IF NOT EXISTS idx_handover_protocols_date ON handover_protocols(protocol_date);

CREATE TABLE IF NOT EXISTS letters (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  property_id INTEGER NOT NULL DEFAULT 1 REFERENCES properties(id) ON DELETE CASCADE,
  letter_type TEXT NOT NULL CHECK (
    letter_type IN (
      'rent_increase',
      'termination_confirmation',
      'landlord_certificate',
      'advance_adjustment',
      'appointment_notice',
      'warning',
      'general'
    )
  ),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'finalized', 'sent')),
  unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
  lease_id INTEGER REFERENCES leases(id) ON DELETE SET NULL,
  tenant_id INTEGER REFERENCES tenants(id) ON DELETE SET NULL,
  contact_id INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
  letter_date TEXT NOT NULL,
  recipient_name TEXT NOT NULL,
  recipient_address TEXT,
  subject TEXT NOT NULL,
  salutation TEXT NOT NULL,
  body TEXT NOT NULL,
  closing TEXT NOT NULL DEFAULT 'Mit freundlichen Grüßen',
  metadata_json TEXT,
  document_id INTEGER REFERENCES documents(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_letters_type ON letters(letter_type);
CREATE INDEX IF NOT EXISTS idx_letters_status ON letters(status);
CREATE INDEX IF NOT EXISTS idx_letters_lease ON letters(lease_id);
CREATE INDEX IF NOT EXISTS idx_letters_date ON letters(letter_date);
