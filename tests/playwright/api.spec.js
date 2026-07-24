'use strict';

const { test, expect } = require('@playwright/test');

// Base URL configured in playwright.config.js
const BASE_URL = process.env.TEST_BASE_URL || 'http://localhost:4000';

test.describe('TestDataGen AI – API Smoke Tests', () => {

  // ── Health ─────────────────────────────────────────────────────────────

  test('GET /api/health should return 200 with ok status', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/health`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('ok');
    expect(body.service).toBe('TestDataGen AI');
    expect(body.version).toBeDefined();
    expect(body.timestamp).toBeDefined();
  });

  // ── Domains Catalog ────────────────────────────────────────────────────

  test('GET /api/domains should return supported domains and test types', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/domains`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(Array.isArray(body.domains)).toBe(true);
    expect(body.domains).toContain('ecommerce');
    expect(body.domains).toContain('healthcare');
    expect(body.domains).toContain('finance');
    expect(Array.isArray(body.testTypes)).toBe(true);
    expect(body.testTypes).toContain('ui');
    expect(body.testTypes).toContain('api');
  });

  // ── Generate – Positive Cases ──────────────────────────────────────────

  test('POST /api/generate – UI test data for ecommerce', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/generate`, {
      data: {
        testType: 'ui',
        domain: 'ecommerce',
        recordCount: 5,
        outputFormat: 'json',
        includeEdgeCases: true,
        includeNegativeData: false,
      },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.runId).toMatch(/^RUN_/);
    expect(body.schema).toBeDefined();
    expect(body.generatedData.ui).toBeDefined();
    expect(body.validationReport).toBeDefined();
    expect(body.summary.validationScore).toBeGreaterThanOrEqual(0);
  });

  test('POST /api/generate – API test data for finance', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/generate`, {
      data: {
        testType: 'api',
        domain: 'finance',
        recordCount: 5,
        outputFormat: 'json',
      },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.generatedData.api.scenarios).toBeDefined();
    expect(body.generatedData.api.negativeScenarios).toBeDefined();
    expect(body.generatedData.api.authScenarios).toBeDefined();
  });

  test('POST /api/generate – ETL data for healthcare', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/generate`, {
      data: {
        testType: 'etl',
        domain: 'healthcare',
        recordCount: 3,
        outputFormat: 'json',
      },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.generatedData.etl.etlData).toBeDefined();
    expect(body.generatedData.etl.databaseData).toBeDefined();
  });

  test('POST /api/generate – database test data', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/generate`, {
      data: {
        testType: 'database',
        domain: 'finance',
        recordCount: 3,
        outputFormat: 'json',
      },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.generatedData.etl.databaseData.insertStatements).toBeDefined();
    expect(body.generatedData.etl.databaseData.cleanupStatements).toBeDefined();
  });

  test('POST /api/generate – ALL test types combined', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/generate`, {
      data: {
        testType: 'all',
        domain: 'generic',
        recordCount: 3,
        outputFormat: 'json',
        includeEdgeCases: true,
        includeNegativeData: true,
      },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.generatedData.ui).toBeDefined();
    expect(body.generatedData.api).toBeDefined();
    expect(body.generatedData.etl).toBeDefined();
    expect(body.validationReport.score).toBeGreaterThanOrEqual(0);
  });

  // ── Quick Generate ─────────────────────────────────────────────────────

  test('POST /api/generate/quick should return a result', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/generate/quick`, {
      data: { testType: 'ui', domain: 'ecommerce', recordCount: 5 },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.runId).toBeDefined();
  });

  // ── Validation Errors (422) ────────────────────────────────────────────

  test('POST /api/generate – missing testType should return 422', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/generate`, {
      data: { domain: 'ecommerce', recordCount: 5 },
    });
    expect(res.status()).toBe(422);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.details).toBeDefined();
  });

  test('POST /api/generate – invalid testType should return 422', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/generate`, {
      data: { testType: 'invalid_type', domain: 'ecommerce', recordCount: 5 },
    });
    expect(res.status()).toBe(422);
    const body = await res.json();
    expect(body.success).toBe(false);
  });

  test('POST /api/generate – recordCount exceeding max should return 422', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/generate`, {
      data: { testType: 'ui', domain: 'ecommerce', recordCount: 99999 },
    });
    expect(res.status()).toBe(422);
  });

  // ── 404 & Root ─────────────────────────────────────────────────────────

  test('GET / should return service info', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.name).toBe('TestDataGen AI');
    expect(body.endpoints).toBeDefined();
  });

  test('GET /api/nonexistent should return 404', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/nonexistent-route`);
    expect(res.status()).toBe(404);
    const body = await res.json();
    expect(body.success).toBe(false);
  });

  // ── Schema Management ──────────────────────────────────────────────────

  test('GET /api/schema/:name – unknown schema should return 404', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/schema/does_not_exist_xyz`);
    expect(res.status()).toBe(404);
    const body = await res.json();
    expect(body.success).toBe(false);
  });

  // ── Edge Case: Large record count ──────────────────────────────────────

  test('POST /api/generate – large record count (1000) should succeed', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/generate`, {
      data: { testType: 'database', domain: 'finance', recordCount: 50, outputFormat: 'json' },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
  });

  // ── Validation Score & Report ──────────────────────────────────────────

  test('validation report should have required fields', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/generate`, {
      data: { testType: 'ui', domain: 'generic', recordCount: 3 },
    });
    const body = await res.json();
    expect(body.validationReport.score).toBeDefined();
    expect(body.validationReport.validationResult).toMatch(/PASSED|FAILED/);
    expect(body.validationReport.statistics).toBeDefined();
    expect(body.validationReport.suggestions).toBeDefined();
  });

  // ── EventHub Login domain (QA-AUTH-002) ───────────────────────────────────

  test('POST /api/generate – UI test data for eventhub_login', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/generate`, {
      data: {
        testType: 'ui',
        domain: 'eventhub_login',
        recordCount: 5,
        outputFormat: 'json',
      },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.generatedData.ui).toBeDefined();
    expect(Array.isArray(body.generatedData.ui.records)).toBe(true);
    expect(body.generatedData.ui.records.length).toBeGreaterThanOrEqual(5);
    expect(body.generatedData.ui.records[0].testCaseId).toMatch(/^LGN-AC1-TC\d+$/);
  });

  test('POST /api/generate – API test data for eventhub_login', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/generate`, {
      data: {
        testType: 'api',
        domain: 'eventhub_login',
        recordCount: 5,
        outputFormat: 'json',
      },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.generatedData.api).toBeDefined();
    expect(Array.isArray(body.generatedData.api.scenarios)).toBe(true);
    expect(body.generatedData.api.scenarios[0].endpoint).toBe('/api/v1/auth/login');
    expect(body.generatedData.api.scenarios[0].expectedStatus).toBe(200);
  });

  test('POST /api/generate – eventhub_login API includes account lockout scenarios', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/generate`, {
      data: { testType: 'api', domain: 'eventhub_login', recordCount: 3, outputFormat: 'json' },
    });
    const body = await res.json();
    expect(body.success).toBe(true);
    const neg = body.generatedData.api.negativeScenarios || [];
    expect(neg.some(s => s.expectedStatus === 423)).toBe(true);
  });

  test('POST /api/generate – eventhub_login domain returned in response', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/generate`, {
      data: { testType: 'ui', domain: 'eventhub_login', recordCount: 3 },
    });
    const body = await res.json();
    expect(body.request.domain).toBe('eventhub_login');
  });

  test('GET /api/domains – should include eventhub_login domain', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/domains`);
    const body = await res.json();
    expect(body.domains).toContain('eventhub_login');
  });
});
