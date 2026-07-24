'use strict';

const Agent1_SchemaAnalyzer               = require('../../src/agents/Agent1_SchemaAnalyzer');
const Agent2_UIDataGenerator              = require('../../src/agents/Agent2_UIDataGenerator');
const Agent3_APIDataGenerator             = require('../../src/agents/Agent3_APIDataGenerator');
const Agent6_RequirementUnderstandingAgent = require('../../src/agents/Agent6_RequirementUnderstandingAgent');
const Agent7_BusinessRuleAnalysisAgent    = require('../../src/agents/Agent7_BusinessRuleAnalysisAgent');
const Agent9_PrivacyComplianceAgent       = require('../../src/agents/Agent9_PrivacyComplianceAgent');
const MockProvider                        = require('../../src/llm/MockProvider');

let mockProvider;

beforeAll(() => {
  mockProvider = new MockProvider();
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterAll(() => {
  jest.restoreAllMocks();
});

// ─────────────────────────────────────────────────────────────────────────────
// Agent 1 – Login schema
// ─────────────────────────────────────────────────────────────────────────────
describe('Agent1_SchemaAnalyzer – Login domain', () => {
  let agent;
  beforeEach(() => { agent = new Agent1_SchemaAnalyzer(mockProvider); });

  test('eventhub_login returns EventHubLogin schema', async () => {
    const result = await agent.analyze({ domain: 'eventhub_login', testType: 'ui' });
    expect(result.schemaName).toBe('EventHubLogin');
    expect(Array.isArray(result.tables)).toBe(true);
    expect(result.tables.some(t => t.name === 'login_sessions')).toBe(true);
  });

  test('login domain is an alias for eventhub_login schema', async () => {
    const r1 = await agent.analyze({ domain: 'eventhub_login', testType: 'ui' });
    const r2 = await agent.analyze({ domain: 'login',          testType: 'ui' });
    expect(r2.schemaName).toBe(r1.schemaName);
  });

  test('login schema has email, password, rememberMe, sessionId, token columns', async () => {
    const result = await agent.analyze({ domain: 'eventhub_login', testType: 'ui' });
    const cols = result.tables[0].columns.map(c => c.name);
    expect(cols).toContain('email');
    expect(cols).toContain('password');
    expect(cols).toContain('rememberMe');
    expect(cols).toContain('sessionId');
    expect(cols).toContain('token');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Agent 2 – Login UI data generation
// ─────────────────────────────────────────────────────────────────────────────
describe('Agent2_UIDataGenerator – Login domain (QA-AUTH-002)', () => {
  let agent;
  beforeEach(() => { agent = new Agent2_UIDataGenerator(mockProvider); });

  const baseInput = (domain, count = 5) => ({
    normalizedSchema: {},
    recordCount: count,
    domain,
    constraints: {},
    includeEdgeCases: true,
    includeNegativeData: true,
  });

  test('eventhub_login returns testType ui', async () => {
    const result = await agent.generate(baseInput('eventhub_login'));
    expect(result.testType).toBe('ui');
    expect(result.domain).toBe('eventhub_login');
  });

  test('returns happy-path records for AC1', async () => {
    const result = await agent.generate(baseInput('eventhub_login'));
    expect(Array.isArray(result.records)).toBe(true);
    expect(result.records.length).toBeGreaterThanOrEqual(5);
    const rec = result.records[0];
    expect(rec.testCaseId).toMatch(/^LGN-AC1-TC\d+$/);
    expect(rec.ac).toBe('AC1');
    expect(typeof rec.email).toBe('string');
    expect(rec.expectedStatus).toBe('success');
  });

  test('records include rememberMe field', async () => {
    const result = await agent.generate(baseInput('eventhub_login', 6));
    const rems = result.records.map(r => r.rememberMe);
    // Should have both true and false (alternating)
    expect(rems).toContain(true);
    expect(rems).toContain(false);
  });

  test('returns negativeData covering AC2–AC6', async () => {
    const result = await agent.generate(baseInput('eventhub_login'));
    expect(Array.isArray(result.negativeData)).toBe(true);
    expect(result.negativeData.length).toBeGreaterThan(5);
    const acs = new Set(result.negativeData.map(r => r.ac));
    expect(acs.has('AC2')).toBe(true);
    expect(acs.has('AC3')).toBe(true);
    expect(acs.has('AC4')).toBe(true);
  });

  test('negative data includes account lockout scenarios (AC4)', async () => {
    const result = await agent.generate(baseInput('eventhub_login'));
    const lockout = result.negativeData.filter(r => r.ac === 'AC4');
    expect(lockout.length).toBeGreaterThanOrEqual(2);
    expect(lockout.some(r => r.expectedStatus === 'account_locked')).toBe(true);
  });

  test('returns edgeCases', async () => {
    const result = await agent.generate(baseInput('eventhub_login'));
    expect(Array.isArray(result.edgeCases)).toBe(true);
    expect(result.edgeCases.length).toBeGreaterThan(0);
    expect(result.edgeCases.some(e => e.testCaseId.startsWith('EC-LGN-'))).toBe(true);
  });

  test('edgeCases include SQL injection test', async () => {
    const result = await agent.generate(baseInput('eventhub_login'));
    const sqlInj = result.edgeCases.find(e => e.testCaseId === 'EC-LGN-003');
    expect(sqlInj).toBeDefined();
    expect(sqlInj.description).toMatch(/SQL injection/i);
  });

  test('returns boundaryValues covering session timeout', async () => {
    const result = await agent.generate(baseInput('eventhub_login'));
    expect(Array.isArray(result.boundaryValues)).toBe(true);
    expect(result.boundaryValues.length).toBeGreaterThanOrEqual(8);
    const bvIds = result.boundaryValues.map(b => b.id);
    expect(bvIds).toContain('BV-LGN-007');
    expect(bvIds).toContain('BV-LGN-008');
  });

  test('login domain alias generates identical shape to eventhub_login', async () => {
    const r = await agent.generate(baseInput('login', 5));
    expect(r.testType).toBe('ui');
    expect(Array.isArray(r.records)).toBe(true);
    expect(Array.isArray(r.negativeData)).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Agent 3 – Login API data generation
// ─────────────────────────────────────────────────────────────────────────────
describe('Agent3_APIDataGenerator – Login domain (QA-AUTH-002)', () => {
  let agent;
  beforeEach(() => { agent = new Agent3_APIDataGenerator(mockProvider); });

  const baseInput = (domain, count = 5) => ({
    normalizedSchema: {},
    recordCount: count,
    domain,
    constraints: {},
  });

  test('eventhub_login returns testType api', async () => {
    const result = await agent.generate(baseInput('eventhub_login'));
    expect(result.testType).toBe('api');
    expect(result.domain).toBe('eventhub_login');
  });

  test('returns happy-path login scenarios for AC1', async () => {
    const result = await agent.generate(baseInput('eventhub_login'));
    expect(Array.isArray(result.scenarios)).toBe(true);
    expect(result.scenarios.length).toBeGreaterThanOrEqual(5);
    const s = result.scenarios[0];
    expect(s.scenarioId).toMatch(/^LGN_TC_\d+$/);
    expect(s.method).toBe('POST');
    expect(s.endpoint).toBe('/api/v1/auth/login');
    expect(s.expectedStatus).toBe(200);
    expect(s.expectedResponse.message).toBe('Login successful');
  });

  test('scenarios include sessionId in expected response', async () => {
    const result = await agent.generate(baseInput('eventhub_login'));
    expect(result.scenarios[0].expectedResponse.sessionId).toBeDefined();
    expect(result.scenarios[0].expectedResponse.token).toBeDefined();
  });

  test('returns negativeScenarios covering AC2–AC5 and security', async () => {
    const result = await agent.generate(baseInput('eventhub_login'));
    expect(Array.isArray(result.negativeScenarios)).toBe(true);
    expect(result.negativeScenarios.length).toBeGreaterThanOrEqual(10);
    const acs = new Set(result.negativeScenarios.map(s => s.ac));
    expect(acs.has('AC2')).toBe(true);
    expect(acs.has('AC3')).toBe(true);
    expect(acs.has('AC4')).toBe(true);
    expect(acs.has('AC5')).toBe(true);
  });

  test('negative scenarios include account lockout (423 status)', async () => {
    const result = await agent.generate(baseInput('eventhub_login'));
    const lockout = result.negativeScenarios.filter(s => s.expectedStatus === 423);
    expect(lockout.length).toBeGreaterThanOrEqual(2);
  });

  test('returns boundaryCases for lockout and session expiry', async () => {
    const result = await agent.generate(baseInput('eventhub_login'));
    expect(Array.isArray(result.boundaryCases)).toBe(true);
    expect(result.boundaryCases.length).toBeGreaterThanOrEqual(4);
    const ids = result.boundaryCases.map(b => b.scenarioId);
    expect(ids).toContain('LGN_BV_001');
    expect(ids).toContain('LGN_BV_003');
  });

  test('returns edgeCases including remember-me and logout', async () => {
    const result = await agent.generate(baseInput('eventhub_login'));
    expect(Array.isArray(result.edgeCases)).toBe(true);
    expect(result.edgeCases.some(e => e.scenarioId === 'LGN_EC_002')).toBe(true);
    expect(result.edgeCases.some(e => e.scenarioId === 'LGN_EC_004')).toBe(true);
  });

  test('returns contractTests for login endpoint', async () => {
    const result = await agent.generate(baseInput('eventhub_login'));
    expect(Array.isArray(result.contractTests)).toBe(true);
    expect(result.contractTests.length).toBeGreaterThan(0);
    expect(result.contractTests[0].resource).toBe('POST /api/v1/auth/login');
  });

  test('returns authScenarios', async () => {
    const result = await agent.generate(baseInput('eventhub_login'));
    expect(Array.isArray(result.authScenarios)).toBe(true);
    expect(result.authScenarios.length).toBeGreaterThan(0);
  });

  test('login domain alias generates identical shape', async () => {
    const r = await agent.generate(baseInput('login', 5));
    expect(r.testType).toBe('api');
    expect(r.scenarios[0].endpoint).toBe('/api/v1/auth/login');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Agent 6 – Login requirements
// ─────────────────────────────────────────────────────────────────────────────
describe('Agent6_RequirementUnderstandingAgent – Login domain', () => {
  let agent;
  beforeEach(() => { agent = new Agent6_RequirementUnderstandingAgent(mockProvider); });

  test('eventhub_login returns Login entity with 3 attributes', async () => {
    const result = await agent.analyze({ domain: 'eventhub_login', testType: 'ui' });
    expect(Array.isArray(result.entities)).toBe(true);
    const login = result.entities.find(e => e.name === 'Login');
    expect(login).toBeDefined();
    const attrNames = login.attributes.map(a => a.name);
    expect(attrNames).toContain('email');
    expect(attrNames).toContain('password');
    expect(attrNames).toContain('rememberMe');
  });

  test('eventhub_login returns 6 acceptance criteria', async () => {
    const result = await agent.analyze({ domain: 'eventhub_login', testType: 'api' });
    expect(Array.isArray(result.acceptanceCriteria)).toBe(true);
    expect(result.acceptanceCriteria.length).toBe(6);
    const ids = result.acceptanceCriteria.map(a => a.id);
    expect(ids).toContain('AC4'); // lockout
    expect(ids).toContain('AC5'); // session
    expect(ids).toContain('AC6'); // remember me
  });

  test('eventhub_login returns ≥10 test scenarios', async () => {
    const result = await agent.analyze({ domain: 'eventhub_login', testType: 'all' });
    expect(result.testScenarios.length).toBeGreaterThanOrEqual(10);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Agent 7 – Login business rules
// ─────────────────────────────────────────────────────────────────────────────
describe('Agent7_BusinessRuleAnalysisAgent – Login domain', () => {
  let agent;
  beforeEach(() => { agent = new Agent7_BusinessRuleAnalysisAgent(mockProvider); });

  test('eventhub_login returns 10 validation rules (BR_L01–BR_L10)', async () => {
    const result = await agent.analyze({ requirementAnalysis: {}, domain: 'eventhub_login' });
    expect(Array.isArray(result.validationRules)).toBe(true);
    expect(result.validationRules.length).toBe(10);
    const ids = result.validationRules.map(r => r.ruleId);
    expect(ids).toContain('BR_L01');
    expect(ids).toContain('BR_L06'); // lockout rule
    expect(ids).toContain('BR_L10'); // remember-me rule
  });

  test('eventhub_login returns ≥12 scenario matrix entries', async () => {
    const result = await agent.analyze({ requirementAnalysis: {}, domain: 'eventhub_login' });
    expect(result.scenarioMatrix.length).toBeGreaterThanOrEqual(12);
  });

  test('login domain alias returns same rule set', async () => {
    const r = await agent.analyze({ requirementAnalysis: {}, domain: 'login' });
    expect(r.validationRules.length).toBe(10);
    expect(r.validationRules[0].ruleId).toBe('BR_L01');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Agent 9 – Login PII scan
// ─────────────────────────────────────────────────────────────────────────────
describe('Agent9_PrivacyComplianceAgent – Login domain', () => {
  let agent;
  beforeEach(() => { agent = new Agent9_PrivacyComplianceAgent(mockProvider); });

  test('eventhub_login detects email as PII', async () => {
    const result = await agent.scan({ normalizedSchema: {}, domain: 'eventhub_login' });
    const fields = result.piiFields.map(f => f.field);
    expect(fields).toContain('email');
  });

  test('eventhub_login detects password as PII', async () => {
    const result = await agent.scan({ normalizedSchema: {}, domain: 'eventhub_login' });
    const fields = result.piiFields.map(f => f.field);
    expect(fields).toContain('password');
  });

  test('eventhub_login detects token as PII', async () => {
    const result = await agent.scan({ normalizedSchema: {}, domain: 'eventhub_login' });
    const fields = result.piiFields.map(f => f.field);
    expect(fields).toContain('token');
  });

  test('login domain alias scans same fields', async () => {
    const r = await agent.scan({ normalizedSchema: {}, domain: 'login' });
    expect(r.piiFieldsDetected).toBeGreaterThan(0);
  });
});
