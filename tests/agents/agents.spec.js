'use strict';

const Agent1_SchemaAnalyzer = require('../../src/agents/Agent1_SchemaAnalyzer');
const Agent2_UIDataGenerator = require('../../src/agents/Agent2_UIDataGenerator');
const Agent3_APIDataGenerator = require('../../src/agents/Agent3_APIDataGenerator');
const Agent4_ETLDatabaseGenerator = require('../../src/agents/Agent4_ETLDatabaseGenerator');
const Agent5_DataValidator = require('../../src/agents/Agent5_DataValidator');
const MockProvider = require('../../src/llm/MockProvider');

let mockProvider;

beforeAll(() => {
  mockProvider = new MockProvider();
  // Silence logger output during tests
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'info').mockImplementation(() => {});
});

afterAll(() => {
  jest.restoreAllMocks();
});

// ─────────────────────────────────────────────────────────────────────────────
// Agent 1: Schema Analyzer
// ─────────────────────────────────────────────────────────────────────────────

describe('Agent1_SchemaAnalyzer', () => {
  let agent;

  beforeEach(() => {
    agent = new Agent1_SchemaAnalyzer(mockProvider);
  });

  test('should return a default schema when no rawSchema provided (ecommerce)', async () => {
    const result = await agent.analyze({ domain: 'ecommerce', testType: 'all' });
    expect(result).toBeDefined();
    expect(result.schemaName).toBeDefined();
    expect(Array.isArray(result.tables)).toBe(true);
    expect(result.tables.length).toBeGreaterThan(0);
    expect(result.domain).toBe('ecommerce');
  });

  test('should return a default schema for healthcare domain', async () => {
    const result = await agent.analyze({ domain: 'healthcare', testType: 'ui' });
    expect(result.domain).toBe('healthcare');
    expect(result.tables.some((t) => t.name === 'patients')).toBe(true);
  });

  test('should return a default schema for finance domain', async () => {
    const result = await agent.analyze({ domain: 'finance', testType: 'database' });
    expect(result.tables.some((t) => t.name === 'accounts')).toBe(true);
  });

  test('should handle unknown domain gracefully (generic fallback)', async () => {
    const result = await agent.analyze({ domain: 'unknown_domain', testType: 'all' });
    expect(result).toBeDefined();
    expect(Array.isArray(result.tables)).toBe(true);
  });

  test('should include _agentMeta in result', async () => {
    const result = await agent.analyze({ domain: 'generic', testType: 'api' });
    expect(result._agentMeta).toBeDefined();
    expect(result._agentMeta.agent).toBe('Agent1_SchemaAnalyzer');
  });

  test('each table should have name and columns array', async () => {
    const result = await agent.analyze({ domain: 'ecommerce', testType: 'all' });
    for (const table of result.tables) {
      expect(table.name).toBeTruthy();
      expect(Array.isArray(table.columns)).toBe(true);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Agent 2: UI Data Generator
// ─────────────────────────────────────────────────────────────────────────────

describe('Agent2_UIDataGenerator', () => {
  let agent;
  let mockSchema;

  beforeEach(() => {
    agent = new Agent2_UIDataGenerator(mockProvider);
    mockSchema = {
      schemaName: 'TestSchema',
      tables: [
        {
          name: 'users',
          columns: [
            { name: 'id', type: 'integer', nullable: false, primaryKey: true },
            { name: 'email', type: 'varchar(120)', nullable: false },
            { name: 'full_name', type: 'varchar(100)', nullable: false },
          ],
          foreignKeys: [],
        },
      ],
    };
  });

  test('should generate records array', async () => {
    const result = await agent.generate({ normalizedSchema: mockSchema, recordCount: 5, domain: 'ecommerce' });
    expect(result.testType).toBe('ui');
    expect(Array.isArray(result.records)).toBe(true);
    expect(result.records.length).toBeGreaterThan(0);
  });

  test('should include edge cases by default', async () => {
    const result = await agent.generate({ normalizedSchema: mockSchema, recordCount: 5, includeEdgeCases: true });
    expect(Array.isArray(result.edgeCases)).toBe(true);
    expect(result.edgeCases.length).toBeGreaterThan(0);
  });

  test('should not include negative data when disabled', async () => {
    const result = await agent.generate({ normalizedSchema: mockSchema, recordCount: 5, includeNegativeData: false });
    expect(Array.isArray(result.negativeData)).toBe(true);
    expect(result.negativeData.length).toBe(0);
  });

  test('should include negative data when enabled', async () => {
    const result = await agent.generate({ normalizedSchema: mockSchema, recordCount: 5, includeNegativeData: true });
    expect(result.negativeData.length).toBeGreaterThan(0);
  });

  test('should include boundary values', async () => {
    const result = await agent.generate({ normalizedSchema: mockSchema, recordCount: 5 });
    expect(Array.isArray(result.boundaryValues)).toBe(true);
    expect(result.boundaryValues.length).toBeGreaterThan(0);
  });

  test('edge cases should have scenario and data fields', async () => {
    const result = await agent.generate({ normalizedSchema: mockSchema, recordCount: 3, includeEdgeCases: true });
    for (const ec of result.edgeCases) {
      expect(ec.scenario).toBeDefined();
      expect(ec.data).toBeDefined();
    }
  });

  test('should include _agentMeta', async () => {
    const result = await agent.generate({ normalizedSchema: mockSchema, recordCount: 3 });
    expect(result._agentMeta.agent).toBe('Agent2_UIDataGenerator');
    expect(result._agentMeta.durationMs).toBeGreaterThanOrEqual(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Agent 3: API Data Generator
// ─────────────────────────────────────────────────────────────────────────────

describe('Agent3_APIDataGenerator', () => {
  let agent;
  let mockSchema;

  beforeEach(() => {
    agent = new Agent3_APIDataGenerator(mockProvider);
    mockSchema = {
      schemaName: 'TestSchema',
      tables: [
        {
          name: 'products',
          columns: [
            { name: 'id', type: 'integer', nullable: false, primaryKey: true },
            { name: 'name', type: 'varchar(200)', nullable: false },
            { name: 'price', type: 'decimal(10,2)', nullable: false },
          ],
          foreignKeys: [],
        },
      ],
    };
  });

  test('should return API scenarios array', async () => {
    const result = await agent.generate({ normalizedSchema: mockSchema, recordCount: 5, domain: 'ecommerce' });
    expect(result.testType).toBe('api');
    expect(Array.isArray(result.scenarios)).toBe(true);
    expect(result.scenarios.length).toBeGreaterThan(0);
  });

  test('each scenario should have required fields', async () => {
    const result = await agent.generate({ normalizedSchema: mockSchema, recordCount: 3 });
    for (const s of result.scenarios) {
      expect(s.scenarioId).toBeDefined();
      expect(s.method).toBeDefined();
      expect(s.endpoint).toBeDefined();
      expect(s.expectedStatus).toBeDefined();
    }
  });

  test('should include negative scenarios', async () => {
    const result = await agent.generate({ normalizedSchema: mockSchema, recordCount: 5 });
    expect(Array.isArray(result.negativeScenarios)).toBe(true);
    expect(result.negativeScenarios.length).toBeGreaterThan(0);
  });

  test('should include auth scenarios', async () => {
    const result = await agent.generate({ normalizedSchema: mockSchema, recordCount: 3 });
    expect(Array.isArray(result.authScenarios)).toBe(true);
    expect(result.authScenarios.some((a) => a.type === 'bearer_token')).toBe(true);
  });

  test('should include contract tests', async () => {
    const result = await agent.generate({ normalizedSchema: mockSchema, recordCount: 3 });
    expect(Array.isArray(result.contractTests)).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Agent 4: ETL & Database Generator
// ─────────────────────────────────────────────────────────────────────────────

describe('Agent4_ETLDatabaseGenerator', () => {
  let agent;
  let mockSchema;

  beforeEach(() => {
    agent = new Agent4_ETLDatabaseGenerator(mockProvider);
    mockSchema = {
      schemaName: 'FinanceSchema',
      tables: [
        {
          name: 'accounts',
          columns: [
            { name: 'account_id', type: 'varchar(20)', nullable: false, primaryKey: true },
            { name: 'account_holder', type: 'varchar(100)', nullable: false },
            { name: 'balance', type: 'decimal(15,2)', nullable: false },
          ],
          foreignKeys: [],
        },
      ],
      generationOrder: ['accounts'],
    };
  });

  test('should return ETL and database data', async () => {
    const result = await agent.generate({ normalizedSchema: mockSchema, recordCount: 5, domain: 'finance' });
    expect(result.testType).toBe('etl_database');
    expect(result.etlData).toBeDefined();
    expect(result.databaseData).toBeDefined();
  });

  test('should include transformation rules', async () => {
    const result = await agent.generate({ normalizedSchema: mockSchema, recordCount: 5 });
    expect(Array.isArray(result.etlData.transformationRules)).toBe(true);
    expect(result.etlData.transformationRules.length).toBeGreaterThan(0);
  });

  test('should include data quality checks', async () => {
    const result = await agent.generate({ normalizedSchema: mockSchema, recordCount: 5 });
    expect(Array.isArray(result.etlData.dataQualityChecks)).toBe(true);
    expect(result.etlData.dataQualityChecks.length).toBeGreaterThan(0);
  });

  test('should include INSERT statements', async () => {
    const result = await agent.generate({ normalizedSchema: mockSchema, recordCount: 3 });
    expect(Array.isArray(result.databaseData.insertStatements)).toBe(true);
    expect(result.databaseData.insertStatements.length).toBeGreaterThan(0);
    expect(result.databaseData.insertStatements[0]).toMatch(/^INSERT INTO/i);
  });

  test('should include cleanup statements', async () => {
    const result = await agent.generate({ normalizedSchema: mockSchema, recordCount: 3 });
    expect(Array.isArray(result.databaseData.cleanupStatements)).toBe(true);
  });

  test('should include transaction scripts', async () => {
    const result = await agent.generate({ normalizedSchema: mockSchema, recordCount: 3 });
    expect(Array.isArray(result.databaseData.transactionScripts)).toBe(true);
    const scriptNames = result.databaseData.transactionScripts.map((s) => s.name);
    expect(scriptNames).toContain('bulk_insert_transaction');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Agent 5: Data Validator
// ─────────────────────────────────────────────────────────────────────────────

describe('Agent5_DataValidator', () => {
  let agent;

  beforeEach(() => {
    agent = new Agent5_DataValidator(mockProvider);
  });

  const buildMockSchema = () => ({
    tables: [
      {
        name: 'users',
        columns: [
          { name: 'id', type: 'integer', nullable: false, unique: true, primaryKey: true },
          { name: 'email', type: 'varchar(120)', nullable: false, unique: true },
          { name: 'name', type: 'varchar(100)', nullable: false },
        ],
        foreignKeys: [],
      },
    ],
  });

  test('should return PASSED for valid data', async () => {
    const schema = buildMockSchema();
    const data = {
      records: [
        { id: 1, email: 'alice@test.com', name: 'Alice' },
        { id: 2, email: 'bob@test.com', name: 'Bob' },
      ],
    };
    const result = await agent.validate({ normalizedSchema: schema, generatedData: data });
    expect(result.validationResult).toBe('PASSED');
    expect(result.score).toBeGreaterThan(50);
  });

  test('should detect NULL violations', async () => {
    const schema = buildMockSchema();
    const data = { records: [{ id: 1, email: null, name: 'Alice' }] };
    const result = await agent.validate({ normalizedSchema: schema, generatedData: data });
    const criticalCodes = result.issues.critical.map((i) => i.code);
    expect(criticalCodes).toContain('V002');
  });

  test('should detect duplicate UNIQUE values', async () => {
    const schema = buildMockSchema();
    const data = {
      records: [
        { id: 1, email: 'same@test.com', name: 'Alice' },
        { id: 2, email: 'same@test.com', name: 'Bob' },
      ],
    };
    const result = await agent.validate({ normalizedSchema: schema, generatedData: data });
    const criticalCodes = result.issues.critical.map((i) => i.code);
    expect(criticalCodes).toContain('V003');
  });

  test('should detect invalid email formats', async () => {
    const schema = buildMockSchema();
    const data = { records: [{ id: 1, email: 'not-an-email', name: 'Alice' }] };
    const result = await agent.validate({ normalizedSchema: schema, generatedData: data });
    const errorCodes = result.issues.errors.map((e) => e.code);
    expect(errorCodes).toContain('Q001');
  });

  test('should return statistics', async () => {
    const schema = buildMockSchema();
    const data = { records: [{ id: 1, email: 'alice@test.com', name: 'Alice' }] };
    const result = await agent.validate({ normalizedSchema: schema, generatedData: data });
    expect(result.statistics.totalRecords).toBe(1);
    expect(result.statistics.fieldsAnalyzed).toBeGreaterThan(0);
  });

  test('should return coverage report', async () => {
    const schema = buildMockSchema();
    const data = { records: [{ id: 1, email: 'a@b.com', name: 'A' }] };
    const result = await agent.validate({ normalizedSchema: schema, generatedData: data });
    expect(result.coverageReport).toBeDefined();
    expect(result.coverageReport.columnCoverage).toBeDefined();
  });

  test('score should be 0-100', async () => {
    const schema = buildMockSchema();
    const data = { records: [{ id: 1, email: 'a@b.com', name: 'A' }] };
    const result = await agent.validate({ normalizedSchema: schema, generatedData: data });
    expect(result.score).toBeGreaterThanOrEqual(0);
    expect(result.score).toBeLessThanOrEqual(100);
  });
});
