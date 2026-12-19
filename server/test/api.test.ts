import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';

describe('Hausverwaltung API (Phase 1)', () => {
  let app: FastifyInstance;

  beforeEach(() => {
    app = buildApp({ dbPath: ':memory:', serveStatic: false });
  });

  afterEach(async () => {
    await app.close();
  });

  it('returns health status and default property', async () => {
    const health = await app.inject({ method: 'GET', url: '/api/health' });
    expect(health.statusCode).toBe(200);
    expect(health.json().status).toBe('ok');

    const prop = await app.inject({ method: 'GET', url: '/api/property' });
    expect(prop.statusCode).toBe(200);
    expect(prop.json().name).toBe('Mein Mietshaus');
  });

  it('updates property details', async () => {
    const res = await app.inject({
      method: 'PUT',
      url: '/api/property',
      payload: {
        name: 'Musterhaus 15',
        street: 'Hauptstraße 10',
        postalCode: '48143',
        city: 'Münster',
        yearBuilt: 1985,
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().name).toBe('Musterhaus 15');
    expect(res.json().city).toBe('Münster');
  });

  it('handles unit CRUD, duplicate code 409, and delete protection', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/units',
      payload: {
        code: 'WE 01',
        name: 'EG links',
        unitType: 'apartment',
        areaSqm: 65.5,
        rooms: 2.5,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const unit = createRes.json();
    expect(unit.status).toBe('vacant');

    const dupRes = await app.inject({
      method: 'POST',
      url: '/api/units',
      payload: { code: 'WE 01', name: 'Doppelt', unitType: 'apartment', areaSqm: 50 },
    });
    expect(dupRes.statusCode).toBe(409);

    const tenantRes = await app.inject({
      method: 'POST',
      url: '/api/tenants',
      payload: { firstName: 'Anna', lastName: 'Muster' },
    });
    expect(tenantRes.statusCode).toBe(201);
    const tenant = tenantRes.json();

    const leaseRes = await app.inject({
      method: 'POST',
      url: '/api/leases',
      payload: {
        unitId: unit.id,
        startDate: '2025-01-01',
        tenants: [{ tenantId: tenant.id, role: 'primary' }],
        initialRentSchedule: {
          coldRentCents: 65000,
          operatingCostAdvanceCents: 15000,
          heatingAdvanceCents: 10000,
        },
      },
    });
    expect(leaseRes.statusCode).toBe(201);

    // Deleting leased unit must fail with 409
    const delUnitRes = await app.inject({ method: 'DELETE', url: `/api/units/${unit.id}` });
    expect(delUnitRes.statusCode).toBe(409);

    // Deleting linked tenant must fail with 409
    const delTenantRes = await app.inject({ method: 'DELETE', url: `/api/tenants/${tenant.id}` });
    expect(delTenantRes.statusCode).toBe(409);
  });

  it('creates multi-tenant lease, prevents overlap, and tracks rent schedule history', async () => {
    const uRes = await app.inject({
      method: 'POST',
      url: '/api/units',
      payload: { code: 'WE 02', name: '1. OG', unitType: 'apartment', areaSqm: 72 },
    });
    const unitId = uRes.json().id;

    const t1 = (
      await app.inject({
        method: 'POST',
        url: '/api/tenants',
        payload: { firstName: 'Max', lastName: 'Meier' },
      })
    ).json();
    const t2 = (
      await app.inject({
        method: 'POST',
        url: '/api/tenants',
        payload: { firstName: 'Lisa', lastName: 'Meier' },
      })
    ).json();

    const leaseRes = await app.inject({
      method: 'POST',
      url: '/api/leases',
      payload: {
        unitId,
        startDate: '2023-01-01',
        depositCents: 210000,
        depositPaidCents: 100000,
        depositStatus: 'partial',
        personCount: 2,
        tenants: [
          { tenantId: t1.id, role: 'primary' },
          { tenantId: t2.id, role: 'co_tenant' },
        ],
        initialRentSchedule: {
          coldRentCents: 70000,
          operatingCostAdvanceCents: 16000,
          heatingAdvanceCents: 11000,
        },
      },
    });
    expect(leaseRes.statusCode).toBe(201);
    const lease = leaseRes.json();
    expect(lease.tenants).toHaveLength(2);
    expect(lease.currentRent.totalWarmRentCents).toBe(97000);

    // Unit status synced to rented
    const unitDetail = (await app.inject({ method: 'GET', url: `/api/units/${unitId}` })).json();
    expect(unitDetail.status).toBe('rented');

    // Overlapping active lease must be rejected
    const overlapRes = await app.inject({
      method: 'POST',
      url: '/api/leases',
      payload: {
        unitId,
        startDate: '2024-06-01',
        tenants: [{ tenantId: t1.id, role: 'primary' }],
        initialRentSchedule: { coldRentCents: 80000 },
      },
    });
    expect(overlapRes.statusCode).toBe(409);

    // Add rent adjustment
    const adjRes = await app.inject({
      method: 'POST',
      url: `/api/leases/${lease.id}/rent-schedules`,
      payload: {
        validFrom: '2025-01-01',
        coldRentCents: 76000,
        operatingCostAdvanceCents: 18000,
        heatingAdvanceCents: 12000,
        otherCostsCents: 0,
        reason: 'Mieterhöhung',
      },
    });
    expect(adjRes.statusCode).toBe(201);
    const updatedLease = adjRes.json();
    expect(updatedLease.rentSchedules).toHaveLength(2);
    expect(updatedLease.currentRent.coldRentCents).toBe(76000);
    expect(updatedLease.currentRent.totalWarmRentCents).toBe(106000);

    // Duplicate validFrom rejected
    const dupSched = await app.inject({
      method: 'POST',
      url: `/api/leases/${lease.id}/rent-schedules`,
      payload: {
        validFrom: '2025-01-01',
        coldRentCents: 78000,
      },
    });
    expect(dupSched.statusCode).toBe(409);

    // Dashboard summary reflects exact cents
    const dash = (await app.inject({ method: 'GET', url: '/api/dashboard' })).json();
    expect(dash.counts.rentedApartments).toBe(1);
    expect(dash.monthlyTarget.coldRentCents).toBe(76000);
    expect(dash.monthlyTarget.totalWarmRentCents).toBe(106000);
    expect(dash.deposits.openCount).toBe(1);
    expect(dash.deposits.openCents).toBe(110000);
  });

  it('seeds 15-unit demo data once and rejects second call with 409', async () => {
    const seed1 = await app.inject({ method: 'POST', url: '/api/system/seed-demo' });
    expect(seed1.statusCode).toBe(201);
    expect(seed1.json().createdUnits).toBe(18); // 15 apartments + 3 parking spaces

    const dash = (await app.inject({ method: 'GET', url: '/api/dashboard' })).json();
    expect(dash.counts.apartmentCount).toBe(15);
    expect(dash.counts.rentedApartments).toBe(14);
    expect(dash.counts.vacantApartments).toBe(1);

    const seed2 = await app.inject({ method: 'POST', url: '/api/system/seed-demo' });
    expect(seed2.statusCode).toBe(409);
  });

  it('handles contacts CRUD, validation, category and search filtering', async () => {
    const invalidRes = await app.inject({
      method: 'POST',
      url: '/api/contacts',
      payload: { category: 'craftsman', contactType: 'company' },
    });
    expect(invalidRes.statusCode).toBe(400);

    const c1 = await app.inject({
      method: 'POST',
      url: '/api/contacts',
      payload: {
        category: 'craftsman',
        contactType: 'company',
        companyName: 'Test Sanitär GmbH',
        trade: 'Sanitär & Heizung',
        phone: '030 123456',
        isFavorite: true,
      },
    });
    expect(c1.statusCode).toBe(201);
    const created1 = c1.json();
    expect(created1.displayName).toBe('Test Sanitär GmbH');
    expect(created1.isFavorite).toBe(true);

    const c2 = await app.inject({
      method: 'POST',
      url: '/api/contacts',
      payload: {
        category: 'property_manager',
        contactType: 'person',
        firstName: 'Erika',
        lastName: 'Muster',
        email: 'erika@verwaltung.test',
        isFavorite: false,
      },
    });
    expect(c2.statusCode).toBe(201);

    const byCat = await app.inject({ method: 'GET', url: '/api/contacts?category=craftsman' });
    expect(byCat.statusCode).toBe(200);
    expect(byCat.json()).toHaveLength(1);
    expect(byCat.json()[0].id).toBe(created1.id);

    const bySearch = await app.inject({ method: 'GET', url: '/api/contacts?search=Heizung' });
    expect(bySearch.statusCode).toBe(200);
    expect(bySearch.json()).toHaveLength(1);

    const byFav = await app.inject({ method: 'GET', url: '/api/contacts?favoritesOnly=true' });
    expect(byFav.statusCode).toBe(200);
    expect(byFav.json()).toHaveLength(1);

    const upd = await app.inject({
      method: 'PUT',
      url: `/api/contacts/${created1.id}`,
      payload: { isFavorite: false, city: 'Berlin' },
    });
    expect(upd.statusCode).toBe(200);
    expect(upd.json().isFavorite).toBe(false);
    expect(upd.json().city).toBe('Berlin');

    const del = await app.inject({ method: 'DELETE', url: `/api/contacts/${created1.id}` });
    expect(del.statusCode).toBe(204);
  });
});
