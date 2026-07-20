'use strict';

const { test, expect } = require('@playwright/test');

const BASE_URL = process.env.TEST_BASE_URL || 'http://localhost:4000';

test.describe('TestDataGen AI – Advanced API Tests (New Endpoints)', () => {

  // ── GET /api/agents ────────────────────────────────────────────────────

  test('GET /api/agents should return all 11 agents', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/agents`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.totalAgents).toBe(11);
    expect(Array.isArray(body.agents)).toBe(true);
    expect(body.agents).toHaveLength(11);
  });

  test('GET /api/agents – each agent has required fields', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/agents`);
    const body = await res.json();
    for (const agent of body.agents) {
      expect(agent.id).toBeDefined();
      expect(agent.name).toBeDefined();
      expect(agent.stage).toBeDefined();
      expect(agent.role).toBeDefined();
    }
  });

  test('GET /api/agents – should include all stage labels', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/agents`);
    const body = await res.json();
    const stages = body.agents.map((a) => a.stage);
    expect(stages).toContain(0);    // Requirement + Profiling
    expect(stages).toContain(1);    // Schema Analyzer
    expect(stages).toContain(1.5);  // Privacy
    expect(stages).toContain(3);    // Generators
    expect(stages).toContain(4);    // Validator + Coverage
  });

  // ── POST /api/analyze/requirements ────────────────────────────────────

  test('POST /api/analyze/requirements – valid requirements text', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/analyze/requirements`, {
      data: {
        requirements: 'As a customer I want to open a savings account so that I can save money. The account number must be unique. Balance must be >= 0.',
        domain: 'banking',
      },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.requestId).toBeDefined();
  });

  test('POST /api/analyze/requirements – healthcare domain', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/analyze/requirements`, {
      data: {
        requirements: 'As a doctor I want to view patient records. Patient ID must be unique. Date of birth must be in the past.',
        domain: 'healthcare',
      },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
  });

  test('POST /api/analyze/requirements – ecommerce domain', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/analyze/requirements`, {
      data: {
        requirements: 'As a shopper I want to add items to a cart and checkout. Product price must be > 0.',
        domain: 'ecommerce',
      },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
  });

  test('POST /api/analyze/requirements – missing requirements should return 422', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/analyze/requirements`, {
      data: { domain: 'banking' },
    });
    expect(res.status()).toBe(422);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.error).toBe('Validation failed');
  });

  // ── POST /api/analyze/privacy ─────────────────────────────────────────

  test('POST /api/analyze/privacy – detects PII fields in records', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/analyze/privacy`, {
      data: {
        domain: 'banking',
        records: [
          { ssn: '123-45-6789', email: 'john.doe@bank.com', name: 'John Doe', balance: 5000 },
          { ssn: '987-65-4321', email: 'jane.smith@bank.com', name: 'Jane Smith', balance: 12000 },
        ],
        regulations: ['GDPR', 'PCI_DSS'],
      },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.requestId).toBeDefined();
  });

  test('POST /api/analyze/privacy – healthcare HIPAA records', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/analyze/privacy`, {
      data: {
        domain: 'healthcare',
        records: [
          { patientId: 'P001', dob: '1985-03-15', diagnosis: 'Hypertension', phone: '555-0101' },
        ],
        regulations: ['HIPAA'],
      },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
  });

  test('POST /api/analyze/privacy – empty records array is valid', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/analyze/privacy`, {
      data: {
        domain: 'generic',
        records: [],
      },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
  });

  test('POST /api/analyze/privacy – missing domain defaults to generic (200)', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/analyze/privacy`, {
      data: { records: [{ name: 'Alice' }] },
    });
    // domain has .default('generic') in validator so missing domain is acceptable
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
  });

  // ── POST /api/analyze/profile ─────────────────────────────────────────

  test('POST /api/analyze/profile – profiles a sample dataset', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/analyze/profile`, {
      data: {
        sampleData: [
          { id: 1, name: 'Alice', age: 30, salary: 75000 },
          { id: 2, name: 'Bob',   age: 25, salary: 55000 },
          { id: 3, name: null,   age: 40, salary: 95000 },
          { id: 4, name: 'Carol', age: 35, salary: 85000 },
        ],
        domain: 'generic',
      },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.requestId).toBeDefined();
  });

  test('POST /api/analyze/profile – numeric fields are profiled', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/analyze/profile`, {
      data: {
        sampleData: [
          { amount: 100.5, currency: 'USD', status: 'ACTIVE' },
          { amount: 200.0, currency: 'EUR', status: 'ACTIVE' },
          { amount: 50.25, currency: 'USD', status: 'CLOSED' },
        ],
        domain: 'finance',
      },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
  });

  test('POST /api/analyze/profile – empty sampleData array is valid', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/analyze/profile`, {
      data: {
        sampleData: [],
        domain: 'generic',
      },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
  });

  test('POST /api/analyze/profile – missing domain defaults to generic (200)', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/analyze/profile`, {
      data: { sampleData: [{ id: 1 }] },
    });
    // domain has .default('generic') in validator so missing domain is acceptable
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
  });

  // ── GET /api/coverage/:runId ──────────────────────────────────────────

  test('GET /api/coverage/:runId – returns coverage info for any runId', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/coverage/RUN_12345`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.runId).toBe('RUN_12345');
    expect(body.message).toBeDefined();
  });

  // ── GET /api/health – agents count check ─────────────────────────────

  test('GET /api/health – should report 11 agents', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/health`);
    const body = await res.json();
    expect(body.agents).toBe(11);
  });

  // ── GET /api/domains – regulations check ────────────────────────────

  test('GET /api/domains – should include supported regulations', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/domains`);
    const body = await res.json();
    expect(Array.isArray(body.regulations)).toBe(true);
    expect(body.regulations).toContain('GDPR');
    expect(body.regulations).toContain('HIPAA');
    expect(body.regulations).toContain('PCI_DSS');
  });

});
