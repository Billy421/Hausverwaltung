import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import { buildApp } from '../src/app.js';
import { openDatabase } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrations.js';
import { createContact, listContacts, updateContact } from '../src/services/contactService.js';
import {
  clearIgnoredGoogleContacts,
  completeGoogleOAuthCallback,
  disconnectGoogleContacts,
  getGoogleContactsStatus,
  listGoogleContactGroups,
  previewGoogleContactsSync,
  startGoogleOAuth,
  syncGoogleContacts,
  updateGoogleContactsConfig,
} from '../src/services/googleContactsService.js';
import { createTenant, getTenantDetail } from '../src/services/tenantService.js';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Google Kontakte Einweg-Sync', () => {
  let db: DatabaseSync;

  beforeEach(() => {
    db = openDatabase(':memory:');
    runMigrations(db);
  });

  afterEach(() => {
    db.close();
  });

  it('speichert und lädt Konfiguration ohne Client-Secret zu leaken und behält bestehendes Secret bei leerem Update', () => {
    const initial = getGoogleContactsStatus(db);
    expect(initial.clientId).toBe('');
    expect(initial.hasClientSecret).toBe(false);
    expect(initial.connected).toBe(false);
    expect(initial.defaultCategory).toBe('other');

    const saved = updateGoogleContactsConfig(db, {
      clientId: 'my-client-id.apps.googleusercontent.com',
      clientSecret: 'super-secret-value',
      defaultCategory: 'craftsman',
      autoSyncEnabled: true,
      autoSyncIntervalMinutes: 30,
    });

    expect(saved.clientId).toBe('my-client-id.apps.googleusercontent.com');
    expect(saved.hasClientSecret).toBe(true);
    expect(saved.defaultCategory).toBe('craftsman');
    expect(saved.autoSyncEnabled).toBe(true);
    expect(saved.autoSyncIntervalMinutes).toBe(30);
    expect(JSON.stringify(saved)).not.toContain('super-secret-value');

    // Leeres Secret darf das bestehende Secret nicht überschreiben
    const afterEmptySecret = updateGoogleContactsConfig(db, {
      clientSecret: '',
      autoSyncIntervalMinutes: 60,
    });
    expect(afterEmptySecret.hasClientSecret).toBe(true);
    expect(afterEmptySecret.autoSyncIntervalMinutes).toBe(60);
  });

  it('startet PKCE OAuth-Flow, tauscht Code gegen Tokens und speichert Account-E-Mail', async () => {
    updateGoogleContactsConfig(db, {
      clientId: 'test-client-id',
      clientSecret: 'test-secret',
    });

    const { authUrl } = startGoogleOAuth(db, 'http://localhost:3000');
    const parsed = new URL(authUrl);
    expect(parsed.origin).toBe('https://accounts.google.com');
    expect(parsed.searchParams.get('client_id')).toBe('test-client-id');
    expect(parsed.searchParams.get('code_challenge_method')).toBe('S256');
    expect(parsed.searchParams.get('access_type')).toBe('offline');
    expect(parsed.searchParams.get('scope')).toContain('contacts.readonly');

    const state = parsed.searchParams.get('state')!;
    expect(state).toBeTruthy();

    let tokenRequestBody = '';
    const fakeFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === 'https://oauth2.googleapis.com/token') {
        tokenRequestBody = String(init?.body ?? '');
        return jsonResponse({
          access_token: 'acc-123',
          refresh_token: 'ref-456',
          expires_in: 3600,
        });
      }
      if (url === 'https://www.googleapis.com/oauth2/v2/userinfo') {
        return jsonResponse({ email: 'verwalter@example.com' });
      }
      return jsonResponse({ error: 'unexpected url' }, 404);
    };

    const callbackResult = await completeGoogleOAuthCallback(
      db,
      { code: 'auth-code-789', state },
      fakeFetch
    );

    expect(callbackResult.accountEmail).toBe('verwalter@example.com');
    expect(tokenRequestBody).toContain('code=auth-code-789');
    expect(tokenRequestBody).toContain('code_verifier=');
    expect(tokenRequestBody).toContain('client_secret=test-secret');

    const status = getGoogleContactsStatus(db);
    expect(status.connected).toBe(true);
    expect(status.accountEmail).toBe('verwalter@example.com');
    expect(JSON.stringify(status)).not.toContain('acc-123');
    expect(JSON.stringify(status)).not.toContain('ref-456');

    // Einmal-State darf nicht erneut verwendet werden
    await expect(
      completeGoogleOAuthCallback(db, { code: 'auth-code-789', state }, fakeFetch)
    ).rejects.toThrow(/OAuth-State/i);

    disconnectGoogleContacts(db);
    const afterDisconnect = getGoogleContactsStatus(db);
    expect(afterDisconnect.connected).toBe(false);
    expect(afterDisconnect.accountEmail).toBeNull();
    expect(afterDisconnect.clientId).toBe('test-client-id');
  });

  async function connectAccount() {
    updateGoogleContactsConfig(db, {
      clientId: 'test-client-id',
      clientSecret: 'test-secret',
      groupResourceName: 'contactGroups/hv-label',
      groupName: 'Hausverwaltung',
      defaultCategory: 'other',
    });
    const { authUrl } = startGoogleOAuth(db, 'http://localhost:3000');
    const state = new URL(authUrl).searchParams.get('state')!;
    const authFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === 'https://oauth2.googleapis.com/token') {
        return jsonResponse({ access_token: 'acc-1', refresh_token: 'ref-1', expires_in: 3600 });
      }
      return jsonResponse({ email: 'verwalter@example.com' });
    };
    await completeGoogleOAuthCallback(db, { code: 'c1', state }, authFetch);
  }

  it('lädt nur Benutzer-Labels (USER_CONTACT_GROUP) alphabetisch sortiert', async () => {
    await connectAccount();

    const fakeFetch: typeof fetch = async (input) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());
      expect(url.pathname).toBe('/v1/contactGroups');
      return jsonResponse({
        contactGroups: [
          {
            resourceName: 'contactGroups/myContacts',
            name: 'myContacts',
            groupType: 'SYSTEM_CONTACT_GROUP',
            memberCount: 99,
          },
          {
            resourceName: 'contactGroups/g2',
            name: 'Zähler',
            groupType: 'USER_CONTACT_GROUP',
            memberCount: 3,
          },
          {
            resourceName: 'contactGroups/g1',
            name: 'Hausverwaltung',
            groupType: 'USER_CONTACT_GROUP',
            memberCount: 12,
          },
        ],
      });
    };

    const groups = await listGoogleContactGroups(db, fakeFetch);
    expect(groups.map((g) => g.name)).toEqual(['Hausverwaltung', 'Zähler']);
    expect(groups.map((g) => g.memberCount)).toEqual([12, 3]);
  });

  it('erkennt neue, geänderte, unveränderte und entfernte Kontakte und schützt lokale Felder beim Sync', async () => {
    await connectAccount();

    let connectionsPayload = {
      connections: [
        {
          resourceName: 'people/p1',
          etag: 'etag-1',
          organizations: [{ name: 'Maler Müller GmbH', title: 'Malerarbeiten' }],
          names: [{ givenName: 'Max', familyName: 'Müller' }],
          emailAddresses: [{ value: 'info@maler-mueller.de', metadata: { primary: true } }],
          phoneNumbers: [
            { value: '040 12345', type: 'work' },
            { value: '0170 99999', type: 'mobile' },
          ],
          addresses: [{ streetAddress: 'Hauptstr. 1', postalCode: '20095', city: 'Hamburg' }],
          memberships: [
            { contactGroupMembership: { contactGroupResourceName: 'contactGroups/hv-label' } },
          ],
        },
        {
          resourceName: 'people/p2',
          etag: 'etag-2',
          names: [{ givenName: 'Anna', familyName: 'Schmidt' }],
          emailAddresses: [{ value: 'anna@example.com' }],
          memberships: [
            { contactGroupMembership: { contactGroupResourceName: 'contactGroups/hv-label' } },
          ],
        },
        {
          // anderes Label -> muss ignoriert werden
          resourceName: 'people/p-other',
          etag: 'etag-x',
          names: [{ givenName: 'Privat', familyName: 'Kontakt' }],
          memberships: [
            { contactGroupMembership: { contactGroupResourceName: 'contactGroups/privat' } },
          ],
        },
        {
          // ohne Name/Firma -> muss übersprungen und gezählt werden
          resourceName: 'people/p-noname',
          etag: 'etag-n',
          emailAddresses: [{ value: 'noname@example.com' }],
          memberships: [
            { contactGroupMembership: { contactGroupResourceName: 'contactGroups/hv-label' } },
          ],
        },
      ],
    };

    const fakeFetch: typeof fetch = async (input) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());
      if (url.pathname === '/v1/people/me/connections') {
        return jsonResponse(connectionsPayload);
      }
      return jsonResponse({}, 404);
    };

    // 1. Preview zeigt 2 neue Kontakte + 1 übersprungenen Kontakt
    const preview1 = await previewGoogleContactsSync(db, fakeFetch);
    expect(preview1.newContacts.map((c) => c.resourceName).sort()).toEqual([
      'people/p1',
      'people/p2',
    ]);
    expect(preview1.updateCount).toBe(0);
    expect(preview1.unchangedCount).toBe(0);
    expect(preview1.skippedWithoutNameCount).toBe(1);

    // 2. Manueller Sync mit individuellen Kategorien
    const sync1 = await syncGoogleContacts(db, {
      source: 'manual',
      categoryOverrides: {
        'people/p1': 'craftsman',
        'people/p2': 'insurance',
      },
      fetchImpl: fakeFetch,
    });
    expect(sync1.createdCount).toBe(2);
    expect(sync1.updatedCount).toBe(0);
    expect(sync1.skippedWithoutNameCount).toBe(1);

    let contacts = listContacts(db);
    const p1 = contacts.find((c) => c.googleResourceName === 'people/p1')!;
    const p2 = contacts.find((c) => c.googleResourceName === 'people/p2')!;
    expect(p1.category).toBe('craftsman');
    expect(p1.trade).toBe('Malerarbeiten');
    expect(p1.phone).toBe('040 12345');
    expect(p1.mobile).toBe('0170 99999');
    expect(p1.googleNeedsCategory).toBe(false);
    expect(p2.category).toBe('insurance');

    // Lokale Felder an p1 pflegen -> dürfen beim nächsten Sync nicht überschrieben werden
    updateContact(db, p1.id, {
      trade: 'Maler & Lackierer (Stammbetrieb)',
      iban: 'DE89370400440532013000',
      bic: 'COBADEFFXXX',
      customerNumber: 'KD-4711',
      creditorNumber: 'KR-99',
      isFavorite: true,
    });

    // 3. Google ändert Telefonnummer bei p1, entfernt p2 aus dem Label, fügt p3 hinzu
    connectionsPayload = {
      connections: [
        {
          resourceName: 'people/p1',
          etag: 'etag-1-updated',
          organizations: [{ name: 'Maler Müller GmbH', title: 'Anderes Gewerk' }],
          names: [{ givenName: 'Max', familyName: 'Müller' }],
          emailAddresses: [{ value: 'neu@maler-mueller.de', metadata: { primary: true } }],
          phoneNumbers: [{ value: '040 54321', type: 'work' }],
          addresses: [{ streetAddress: 'Hauptstr. 1', postalCode: '20095', city: 'Hamburg' }],
          memberships: [
            { contactGroupMembership: { contactGroupResourceName: 'contactGroups/hv-label' } },
          ],
        },
        {
          resourceName: 'people/p3',
          etag: 'etag-3',
          names: [{ givenName: 'Bernd', familyName: 'Becker' }],
          memberships: [
            { contactGroupMembership: { contactGroupResourceName: 'contactGroups/hv-label' } },
          ],
        },
      ],
    };

    const preview2 = await previewGoogleContactsSync(db, fakeFetch);
    expect(preview2.newContacts.map((c) => c.resourceName)).toEqual(['people/p3']);
    expect(preview2.updateCount).toBe(1);
    expect(preview2.removedFromLabelCount).toBe(1);

    // 4. Automatischer Sync legt p3 mit Standard-Kategorie und googleNeedsCategory=true an
    const sync2 = await syncGoogleContacts(db, { source: 'auto', fetchImpl: fakeFetch });
    expect(sync2.createdCount).toBe(1);
    expect(sync2.updatedCount).toBe(1);
    expect(sync2.removedFromLabelCount).toBe(1);

    contacts = listContacts(db);
    expect(contacts).toHaveLength(3); // p2 wurde NICHT gelöscht!

    const p1After = contacts.find((c) => c.googleResourceName === 'people/p1')!;
    expect(p1After.email).toBe('neu@maler-mueller.de');
    expect(p1After.phone).toBe('040 54321');
    // Lokale Felder bleiben unangetastet:
    expect(p1After.category).toBe('craftsman');
    expect(p1After.trade).toBe('Maler & Lackierer (Stammbetrieb)');
    expect(p1After.iban).toBe('DE89370400440532013000');
    expect(p1After.bic).toBe('COBADEFFXXX');
    expect(p1After.customerNumber).toBe('KD-4711');
    expect(p1After.creditorNumber).toBe('KR-99');
    expect(p1After.isFavorite).toBe(true);

    const p3 = contacts.find((c) => c.googleResourceName === 'people/p3')!;
    expect(p3.category).toBe('other');
    expect(p3.googleNeedsCategory).toBe(true);

    // Kategorie zuweisen setzt googleNeedsCategory zurück
    const p3Updated = updateContact(db, p3.id, { category: 'utility' });
    expect(p3Updated.category).toBe('utility');
    expect(p3Updated.googleNeedsCategory).toBe(false);
  });

  it('erkennt Mieter, verknüpft sie ohne Kontakt-Duplikat, aktualisiert nur E-Mail/Telefon/Mobil und unterstützt Ignorieren', async () => {
    await connectAccount();

    const tenantEmailMatch = createTenant(db, {
      salutation: 'Frau',
      firstName: 'Lisa',
      lastName: 'Meier',
      email: 'lisa.meier@example.com',
      phone: '030 11111',
      mobile: '0171 11111',
      iban: 'DE89370400440532013000',
      bic: 'COBADEFFXXX',
      notes: 'Lokale Mieter-Notiz',
    });

    const tenantNameMatch = createTenant(db, {
      salutation: 'Herr',
      firstName: 'Tom',
      lastName: 'Weber',
      email: null,
      phone: null,
      mobile: null,
    });

    let connectionsPayload = {
      connections: [
        {
          resourceName: 'people/t-lisa',
          etag: 'e-t1',
          names: [{ honorificPrefix: 'Dr.', givenName: 'Elisabeth', familyName: 'Meier-Neu' }],
          emailAddresses: [{ value: 'LISA.MEIER@example.com', metadata: { primary: true } }],
          phoneNumbers: [{ value: '030 22222', type: 'home' }],
          memberships: [
            { contactGroupMembership: { contactGroupResourceName: 'contactGroups/hv-label' } },
          ],
        },
        {
          resourceName: 'people/t-tom',
          etag: 'e-t2',
          names: [{ givenName: 'Tom', familyName: 'Weber' }],
          emailAddresses: [{ value: 'tom.weber@example.com' }],
          phoneNumbers: [{ value: '0172 33333', type: 'mobile' }],
          memberships: [
            { contactGroupMembership: { contactGroupResourceName: 'contactGroups/hv-label' } },
          ],
        },
        {
          resourceName: 'people/ignore-me',
          etag: 'e-ign',
          names: [{ givenName: 'Privat', familyName: 'Freund' }],
          memberships: [
            { contactGroupMembership: { contactGroupResourceName: 'contactGroups/hv-label' } },
          ],
        },
      ],
    };

    const fakeFetch: typeof fetch = async (input) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());
      if (url.pathname === '/v1/people/me/connections') {
        return jsonResponse(connectionsPayload);
      }
      return jsonResponse({}, 404);
    };

    // 1. Preview erkennt beide Mieter (E-Mail-Match & Namens-Match)
    const preview1 = await previewGoogleContactsSync(db, fakeFetch);
    const lisaPreview = preview1.newContacts.find((c) => c.resourceName === 'people/t-lisa')!;
    const tomPreview = preview1.newContacts.find((c) => c.resourceName === 'people/t-tom')!;
    const ignPreview = preview1.newContacts.find((c) => c.resourceName === 'people/ignore-me')!;

    expect(lisaPreview.suggestedAction).toBe('link_tenant');
    expect(lisaPreview.suggestedTenantId).toBe(tenantEmailMatch.id);
    expect(tomPreview.suggestedAction).toBe('link_tenant');
    expect(tomPreview.suggestedTenantId).toBe(tenantNameMatch.id);
    expect(ignPreview.suggestedAction).toBe('contact');

    // 2. Auto-Sync legt erkannte Mieter NICHT als Kontakte an
    const autoBeforeLink = await syncGoogleContacts(db, { source: 'auto', fetchImpl: fakeFetch });
    expect(autoBeforeLink.createdCount).toBe(1); // nur ignore-me würde angelegt; in nächstem Schritt testen wir explizites Ignorieren
    expect(listContacts(db).map((c) => c.googleResourceName)).toEqual(['people/ignore-me']);

    // Kontakt ignore-me wieder entfernen, um ignoreResourceNames sauber zu testen
    db.prepare('DELETE FROM contacts').run();

    // 3. Manueller Sync: Lisa & Tom verknüpfen, ignore-me ignorieren
    const linkResult = await syncGoogleContacts(db, {
      source: 'manual',
      tenantLinks: {
        'people/t-lisa': tenantEmailMatch.id,
        'people/t-tom': tenantNameMatch.id,
      },
      ignoreResourceNames: ['people/ignore-me'],
      fetchImpl: fakeFetch,
    });
    expect(linkResult.linkedTenantsCount).toBe(2);
    expect(linkResult.updatedTenantsCount).toBe(2);
    expect(linkResult.ignoredCount).toBe(1);
    expect(linkResult.createdCount).toBe(0);
    expect(listContacts(db)).toHaveLength(0);

    // Nur email/phone/mobile aktualisiert; alle anderen Felder geschützt; leeres mobile bleibt erhalten
    const lisaAfter = getTenantDetail(db, tenantEmailMatch.id);
    expect(lisaAfter.firstName).toBe('Lisa');
    expect(lisaAfter.lastName).toBe('Meier');
    expect(lisaAfter.salutation).toBe('Frau');
    expect(lisaAfter.iban).toBe('DE89370400440532013000');
    expect(lisaAfter.bic).toBe('COBADEFFXXX');
    expect(lisaAfter.notes).toBe('Lokale Mieter-Notiz');
    expect(lisaAfter.email).toBe('LISA.MEIER@example.com');
    expect(lisaAfter.phone).toBe('030 22222');
    expect(lisaAfter.mobile).toBe('0171 11111'); // war in Google leer -> nicht gelöscht

    const tomAfter = getTenantDetail(db, tenantNameMatch.id);
    expect(tomAfter.email).toBe('tom.weber@example.com');
    expect(tomAfter.mobile).toBe('0172 33333');

    // Status zeigt verknüpfte Mieter und ignorierten Eintrag
    const status = getGoogleContactsStatus(db);
    expect(status.linkedTenantsCount).toBe(2);
    expect(status.ignoredCount).toBe(1);

    // 4. Google aktualisiert Lisas Mobilnummer -> Auto-Sync übernimmt Änderung automatisch
    connectionsPayload = {
      connections: [
        {
          resourceName: 'people/t-lisa',
          etag: 'e-t1-v2',
          names: [{ givenName: 'Elisabeth', familyName: 'Meier-Neu' }],
          emailAddresses: [{ value: 'lisa.neu@example.com', metadata: { primary: true } }],
          phoneNumbers: [{ value: '0175 99999', type: 'mobile' }],
          memberships: [
            { contactGroupMembership: { contactGroupResourceName: 'contactGroups/hv-label' } },
          ],
        },
        {
          resourceName: 'people/ignore-me',
          etag: 'e-ign',
          names: [{ givenName: 'Privat', familyName: 'Freund' }],
          memberships: [
            { contactGroupMembership: { contactGroupResourceName: 'contactGroups/hv-label' } },
          ],
        },
      ],
    };

    const preview2 = await previewGoogleContactsSync(db, fakeFetch);
    expect(preview2.tenantUpdateCount).toBe(1);
    expect(preview2.ignoredCount).toBe(1);
    expect(preview2.newContacts).toHaveLength(0);

    const sync2 = await syncGoogleContacts(db, { source: 'auto', fetchImpl: fakeFetch });
    expect(sync2.updatedTenantsCount).toBe(1);
    expect(sync2.ignoredCount).toBe(1);

    const lisaAfterAuto = getTenantDetail(db, tenantEmailMatch.id);
    expect(lisaAfterAuto.email).toBe('lisa.neu@example.com');
    expect(lisaAfterAuto.mobile).toBe('0175 99999');
    expect(lisaAfterAuto.phone).toBe('030 22222'); // war in v2 leer -> bleibt erhalten
    expect(lisaAfterAuto.firstName).toBe('Lisa');

    // 5. Ignorier-Liste zurücksetzen
    const cleared = clearIgnoredGoogleContacts(db);
    expect(cleared).toBe(1);
    expect(getGoogleContactsStatus(db).ignoredCount).toBe(0);
  });

  it('erkennt bestehende unverknüpfte Kontakte, verhindert Duplikate im Auto-Sync und verknüpft unter Erhalt lokaler Felder', async () => {
    await connectAccount();

    const existingMessdienst = createContact(db, {
      category: 'service_provider',
      contactType: 'company',
      companyName: 'Muster Messdienst GmbH',
      trade: 'Messdienstleister (Heizung & Wasser)',
      email: 'service@messdienst.example.com',
      phone: '+49301234560',
      creditorNumber: 'KR-70001',
      isFavorite: true,
    });

    const fakeFetch: typeof fetch = async (input) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());
      if (url.pathname === '/v1/people/me/connections') {
        return jsonResponse({
          connections: [
            {
              resourceName: 'people/messdienst-google',
              etag: 'e-messdienst',
              organizations: [{ name: 'Muster Messdienst GmbH' }],
              emailAddresses: [{ value: 'service@messdienst.example.com', metadata: { primary: true } }],
              phoneNumbers: [{ value: '030/123456-0', type: 'work' }],
              biographies: [{ value: 'Kundennummer: KD-123456' }],
              memberships: [
                { contactGroupMembership: { contactGroupResourceName: 'contactGroups/hv-label' } },
              ],
            },
          ],
        });
      }
      return jsonResponse({}, 404);
    };

    // 1. Preview erkennt bestehenden Kontakt automatisch
    const preview = await previewGoogleContactsSync(db, fakeFetch);
    expect(preview.newContacts).toHaveLength(1);
    expect(preview.newContacts[0].suggestedAction).toBe('link_contact');
    expect(preview.newContacts[0].suggestedContactId).toBe(existingMessdienst.id);
    expect(preview.availableContacts.some((c) => c.id === existingMessdienst.id && !c.alreadyLinked)).toBe(true);

    // 2. Auto-Sync legt KEIN Duplikat an
    const autoSync = await syncGoogleContacts(db, { source: 'auto', fetchImpl: fakeFetch });
    expect(autoSync.createdCount).toBe(0);
    expect(listContacts(db)).toHaveLength(1);

    // 3. Manueller Sync verknüpft den bestehenden Kontakt und schützt lokale Felder
    const linkResult = await syncGoogleContacts(db, {
      source: 'manual',
      contactLinks: { 'people/messdienst-google': existingMessdienst.id },
      fetchImpl: fakeFetch,
    });
    expect(linkResult.createdCount).toBe(0);
    expect(linkResult.linkedContactsCount).toBe(1);
    expect(linkResult.updatedCount).toBe(1);

    const contactsAfter = listContacts(db);
    expect(contactsAfter).toHaveLength(1);
    const merged = contactsAfter[0];
    expect(merged.id).toBe(existingMessdienst.id);
    expect(merged.googleResourceName).toBe('people/messdienst-google');
    expect(merged.phone).toBe('030/123456-0');
    expect(merged.notes).toBe('Kundennummer: KD-123456');
    // Lokale Felder bleiben unangetastet:
    expect(merged.category).toBe('service_provider');
    expect(merged.trade).toBe('Messdienstleister (Heizung & Wasser)');
    expect(merged.creditorNumber).toBe('KR-70001');
    expect(merged.isFavorite).toBe(true);
  });

  it('validates OAuth origin, checks state before error, and binds browser nonce cookie', async () => {
    updateGoogleContactsConfig(db, {
      clientId: 'sec-client-id',
      defaultCategory: 'other',
    });

    expect(() => startGoogleOAuth(db, 'https://evil.example')).toThrow(/Origin/i);
    expect(() => startGoogleOAuth(db, 'javascript:alert(1)')).toThrow(/Origin/i);

    // Invalid state must fail without reflecting raw params.error
    await expect(
      completeGoogleOAuthCallback(db, {
        state: 'invalid-state',
        error: 'spoofed_error_text',
      })
    ).rejects.toThrow(/OAuth-State/i);

    // Valid state with error=access_denied returns fixed German message
    const { authUrl } = startGoogleOAuth(db, 'http://localhost:3000', {
      browserNonce: 'nonce-abc',
    });
    const state = new URL(authUrl).searchParams.get('state')!;
    await expect(
      completeGoogleOAuthCallback(db, {
        state,
        error: 'access_denied',
        browserNonce: 'nonce-wrong',
      })
    ).rejects.toThrow(/OAuth-Sitzung/i);

    const { authUrl: authUrl2 } = startGoogleOAuth(db, 'http://localhost:3000', {
      browserNonce: 'nonce-xyz',
    });
    const state2 = new URL(authUrl2).searchParams.get('state')!;
    await expect(
      completeGoogleOAuthCallback(db, {
        state: state2,
        error: 'access_denied',
        browserNonce: 'nonce-xyz',
      })
    ).rejects.toThrow(/abgelehnt/i);

    // HTTP routes set & verify hv_google_oauth_nonce cookie
    const app = buildApp({ dbPath: ':memory:', serveStatic: false });
    try {
      const cfg = await app.inject({
        method: 'PUT',
        url: '/api/contacts/google/config',
        payload: { clientId: 'http-client-id' },
      });
      expect(cfg.statusCode).toBe(200);

      const startRes = await app.inject({
        method: 'POST',
        url: '/api/contacts/google/auth/start',
        payload: { origin: 'http://localhost:3000' },
      });
      expect(startRes.statusCode).toBe(200);
      const setCookie = String(startRes.headers['set-cookie']);
      expect(setCookie).toContain('hv_google_oauth_nonce=');
      const startedState = new URL(startRes.json().authUrl).searchParams.get('state')!;

      // Missing nonce cookie -> error redirect
      const cbMissingNonce = await app.inject({
        method: 'GET',
        url: `/api/contacts/google/auth/callback?state=${encodeURIComponent(startedState)}&error=injected_msg`,
      });
      expect(cbMissingNonce.statusCode).toBe(302);
      expect(cbMissingNonce.headers.location).toContain('/kontakte?googleAuth=error');
      expect(cbMissingNonce.headers.location).not.toContain('injected_msg');
    } finally {
      await app.close();
    }
  });

  it('serves Google Contacts HTTP routes cleanly without leaking clientSecret', async () => {
    const app = buildApp({ dbPath: ':memory:', serveStatic: false });
    try {
      const initial = await app.inject({ method: 'GET', url: '/api/contacts/google/status' });
      expect(initial.statusCode).toBe(200);
      expect(initial.json().connected).toBe(false);

      const saveRes = await app.inject({
        method: 'PUT',
        url: '/api/contacts/google/config',
        payload: {
          clientId: 'route-client-id',
          clientSecret: 'super-secret-do-not-leak',
          defaultCategory: 'craftsman',
          autoSyncEnabled: true,
          autoSyncIntervalMinutes: 30,
        },
      });
      expect(saveRes.statusCode).toBe(200);
      expect(saveRes.json().clientId).toBe('route-client-id');
      expect(saveRes.json().hasClientSecret).toBe(true);
      expect(JSON.stringify(saveRes.json())).not.toContain('super-secret-do-not-leak');

      const badSync = await app.inject({
        method: 'POST',
        url: '/api/contacts/google/sync',
        payload: { ignoreResourceNames: 'not-an-array' },
      });
      expect(badSync.statusCode).toBe(400);

      const ignoredRes = await app.inject({ method: 'DELETE', url: '/api/contacts/google/ignored' });
      expect(ignoredRes.statusCode).toBe(200);

      const discRes = await app.inject({ method: 'POST', url: '/api/contacts/google/disconnect' });
      expect(discRes.statusCode).toBe(200);
      expect(discRes.json().connected).toBe(false);
    } finally {
      await app.close();
    }
  });
});
