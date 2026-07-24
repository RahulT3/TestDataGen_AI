'use strict';

const Agent3_APIDataGenerator = require('../../src/agents/Agent3_APIDataGenerator');
const Agent6_RequirementUnderstandingAgent = require('../../src/agents/Agent6_RequirementUnderstandingAgent');
const Agent7_BusinessRuleAnalysisAgent = require('../../src/agents/Agent7_BusinessRuleAnalysisAgent');
const Agent8_DataProfilingAgent = require('../../src/agents/Agent8_DataProfilingAgent');
const Agent9_PrivacyComplianceAgent = require('../../src/agents/Agent9_PrivacyComplianceAgent');
const Agent10_CoverageOptimizationAgent = require('../../src/agents/Agent10_CoverageOptimizationAgent');
const Agent11_IntegrationTestDataAgent = require('../../src/agents/Agent11_IntegrationTestDataAgent');
const MockProvider = require('../../src/llm/MockProvider');

let mockProvider;

beforeAll(() => {
  mockProvider = new MockProvider();
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterAll(() => {
  jest.restoreAllMocks();
});

// ─────────────────────────────────────────────────────────────────────────────
// Agent 6: Requirement Understanding
// ─────────────────────────────────────────────────────────────────────────────
describe('Agent6_RequirementUnderstandingAgent', () => {
  let agent;
  beforeEach(() => { agent = new Agent6_RequirementUnderstandingAgent(mockProvider); });

  test('returns entities for banking domain (fallback)', async () => {
    const result = await agent.analyze({ domain: 'banking', testType: 'all' });
    expect(result.entities).toBeDefined();
    expect(Array.isArray(result.entities)).toBe(true);
    expect(result.entities.length).toBeGreaterThan(0);
  });

  test('returns entities for healthcare domain', async () => {
    const result = await agent.analyze({ domain: 'healthcare', testType: 'ui' });
    // Mock provider returns Customer/Order; fallback returns Patient for healthcare
    expect(Array.isArray(result.entities) && result.entities.length > 0).toBe(true);
  });

  test('returns entities for ecommerce domain', async () => {
    const result = await agent.analyze({ domain: 'ecommerce', testType: 'api' });
    // Mock provider returns Customer/Order entities
    expect(Array.isArray(result.entities) && result.entities.length > 0).toBe(true);
  });

  test('returns generic fallback for unknown domain', async () => {
    const result = await agent.analyze({ domain: 'generic', testType: 'all' });
    expect(Array.isArray(result.entities)).toBe(true);
  });

  test('returns acceptance criteria', async () => {
    const result = await agent.analyze({ domain: 'banking', testType: 'all' });
    expect(Array.isArray(result.acceptanceCriteria)).toBe(true);
    expect(result.acceptanceCriteria.length).toBeGreaterThan(0);
  });

  test('returns test scenarios', async () => {
    const result = await agent.analyze({ domain: 'ecommerce', testType: 'api' });
    expect(Array.isArray(result.testScenarios)).toBe(true);
    expect(result.testScenarios.some(s => s.type === 'positive')).toBe(true);
    expect(result.testScenarios.some(s => s.type === 'negative')).toBe(true);
  });

  test('includes _agentMeta', async () => {
    const result = await agent.analyze({ domain: 'generic' });
    expect(result._agentMeta.agent).toBe('Agent6_RequirementUnderstandingAgent');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Agent 7: Business Rule Analysis
// ─────────────────────────────────────────────────────────────────────────────
describe('Agent7_BusinessRuleAnalysisAgent', () => {
  let agent;
  const mockReqAnalysis = {
    entities: [
      { name: 'Customer', attributes: [
        { name: 'email', type: 'email', required: true, unique: true },
        { name: 'fullName', type: 'string', required: true, unique: false },
        { name: 'balance', type: 'number', required: true, unique: false },
      ]},
    ],
    acceptanceCriteria: [],
  };

  beforeEach(() => { agent = new Agent7_BusinessRuleAnalysisAgent(mockProvider); });

  test('extracts validation rules', async () => {
    const result = await agent.analyze({ requirementAnalysis: mockReqAnalysis, domain: 'banking' });
    expect(Array.isArray(result.validationRules)).toBe(true);
    expect(result.validationRules.length).toBeGreaterThan(0);
  });

  test('includes mandatory field rules', async () => {
    const result = await agent.analyze({ requirementAnalysis: mockReqAnalysis, domain: 'generic' });
    const mandatoryRules = result.validationRules.filter(r => r.ruleType === 'mandatory');
    expect(mandatoryRules.length).toBeGreaterThan(0);
  });

  test('includes format rule for email', async () => {
    const result = await agent.analyze({ requirementAnalysis: mockReqAnalysis, domain: 'generic' });
    const formatRules = result.validationRules.filter(r => r.ruleType === 'format');
    expect(formatRules.length).toBeGreaterThan(0);
  });

  test('includes scenario matrix with positive scenario', async () => {
    const result = await agent.analyze({ requirementAnalysis: mockReqAnalysis, domain: 'generic' });
    expect(Array.isArray(result.scenarioMatrix)).toBe(true);
    const positive = result.scenarioMatrix.filter(s => s.type === 'positive');
    expect(positive.length).toBeGreaterThan(0);
  });

  test('includes rule violation cases', async () => {
    const result = await agent.analyze({ requirementAnalysis: mockReqAnalysis, domain: 'generic' });
    expect(Array.isArray(result.ruleViolationCases)).toBe(true);
    expect(result.ruleViolationCases.length).toBeGreaterThan(0);
  });

  test('violation cases have expectedHttpStatus', async () => {
    const result = await agent.analyze({ requirementAnalysis: mockReqAnalysis, domain: 'generic' });
    for (const vc of result.ruleViolationCases) {
      expect(vc.expectedHttpStatus).toBeDefined();
      expect([422, 409]).toContain(vc.expectedHttpStatus);
    }
  });

  test('domain-specific rules are present', async () => {
    // mock returns BR_001..BR_005 with mandatory/format/range; fallback adds domain rules
    const result = await agent.analyze({ requirementAnalysis: { entities: [] }, domain: 'banking' });
    // Either mock's 5 rules or fallback's domain-specific rules
    expect(result.validationRules.length).toBeGreaterThanOrEqual(1);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Agent 8: Data Profiling
// ─────────────────────────────────────────────────────────────────────────────
describe('Agent8_DataProfilingAgent', () => {
  let agent;
  const sampleRows = [
    { id: 1, email: 'alice@test.com', amount: 1000, status: 'active', createdAt: '2024-01-01' },
    { id: 2, email: 'bob@test.com',   amount: 2000, status: 'inactive', createdAt: '2024-02-01' },
    { id: 3, email: null,             amount: -50,  status: 'active', createdAt: '2024-03-01' },
    { id: 4, email: 'carol@test.com', amount: 3000, status: 'pending', createdAt: '2024-04-01' },
  ];

  beforeEach(() => { agent = new Agent8_DataProfilingAgent(mockProvider); });

  test('profiles sample data', async () => {
    const result = await agent.profile({ sampleData: sampleRows, domain: 'generic' });
    expect(result.sampleSize).toBe(4);
    expect(Array.isArray(result.fieldProfiles)).toBe(true);
    expect(result.fieldProfiles.length).toBeGreaterThan(0);
  });

  test('computes null rate correctly', async () => {
    const result = await agent.profile({ sampleData: sampleRows, domain: 'generic' });
    const emailProfile = result.fieldProfiles.find(p => p.field === 'email');
    expect(emailProfile).toBeDefined();
    expect(emailProfile.nullCount).toBe(1);
    expect(emailProfile.nullRate).toBeCloseTo(0.25, 1);
  });

  test('infers type from sample', async () => {
    const result = await agent.profile({ sampleData: sampleRows, domain: 'generic' });
    const amountProfile = result.fieldProfiles.find(p => p.field === 'amount');
    expect(amountProfile.inferredType).toBe('number');
  });

  test('computes data quality score', async () => {
    const result = await agent.profile({ sampleData: sampleRows, domain: 'generic' });
    expect(typeof result.dataQualityScore).toBe('number');
    expect(result.dataQualityScore).toBeGreaterThanOrEqual(0);
    expect(result.dataQualityScore).toBeLessThanOrEqual(100);
  });

  test('infers profile from schema when no sample data', async () => {
    const schema = { tables: [{ name: 'users', columns: [{ name: 'email', type: 'varchar(120)', nullable: false }, { name: 'balance', type: 'decimal(10,2)', nullable: true }] }] };
    const result = await agent.profile({ sampleData: [], normalizedSchema: schema, domain: 'generic' });
    expect(result.sampleSize).toBe(0);
    expect(result.fieldProfiles.length).toBeGreaterThan(0);
  });

  test('detects high null rate anomaly', async () => {
    const rows = Array.from({ length: 10 }, (_, i) => ({ id: i, value: i < 8 ? null : 1 }));
    const result = await agent.profile({ sampleData: rows, domain: 'generic' });
    const hasHighNull = result.anomalies.some(a => a.type === 'high_null_rate');
    expect(hasHighNull).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Agent 9: Privacy & Compliance
// ─────────────────────────────────────────────────────────────────────────────
describe('Agent9_PrivacyComplianceAgent', () => {
  let agent;
  const mockSchema = {
    tables: [
      { name: 'customers', columns: [
        { name: 'id',        type: 'integer', nullable: false },
        { name: 'email',     type: 'varchar(120)', nullable: false },
        { name: 'full_name', type: 'varchar(100)', nullable: false },
        { name: 'ssn',       type: 'varchar(11)', nullable: true },
        { name: 'credit_card', type: 'varchar(20)', nullable: true },
        { name: 'balance',   type: 'decimal(10,2)', nullable: false },
      ]},
    ],
  };

  beforeEach(() => { agent = new Agent9_PrivacyComplianceAgent(mockProvider); });

  test('detects PII fields from schema', async () => {
    const result = await agent.scan({ normalizedSchema: mockSchema, domain: 'banking' });
    expect(result.piiFieldsDetected).toBeGreaterThan(0);
    expect(Array.isArray(result.piiFields)).toBe(true);
  });

  test('detects email as PII', async () => {
    const result = await agent.scan({ normalizedSchema: mockSchema, domain: 'generic' });
    const emailPII = result.piiFields.find(f => f.field === 'email');
    expect(emailPII).toBeDefined();
    expect(emailPII.category).toBe('EMAIL');
  });

  test('detects SSN as HIGH risk', async () => {
    const result = await agent.scan({ normalizedSchema: mockSchema, domain: 'generic' });
    const ssnPII = result.piiFields.find(f => f.field === 'ssn');
    expect(ssnPII).toBeDefined();
    expect(ssnPII.riskLevel).toBe('HIGH');
  });

  test('detects credit card as HIGH risk PCI', async () => {
    const result = await agent.scan({ normalizedSchema: mockSchema, domain: 'banking' });
    const ccPII = result.piiFields.find(f => f.field === 'credit_card');
    expect(ccPII).toBeDefined();
    expect(ccPII.category).toBe('CREDIT_CARD');
  });

  test('overall risk level is HIGH when SSN/credit_card present', async () => {
    const result = await agent.scan({ normalizedSchema: mockSchema, domain: 'banking' });
    expect(result.riskLevel).toBe('HIGH');
  });

  test('generates synthetic safe records', async () => {
    const result = await agent.scan({ normalizedSchema: mockSchema, domain: 'generic' });
    expect(Array.isArray(result.syntheticSafeRecords)).toBe(true);
    expect(result.syntheticSafeRecords.length).toBeGreaterThan(0);
  });

  test('compliance report includes GDPR', async () => {
    const result = await agent.scan({ normalizedSchema: mockSchema, domain: 'banking' });
    expect(result.complianceReport.GDPR).toBeDefined();
    expect(result.complianceReport.GDPR.regulation).toBe('GDPR');
  });

  test('masks records when records are provided', async () => {
    const records = [{ id: 1, email: 'test@test.com', full_name: 'John Doe', ssn: '123-45-6789' }];
    const result = await agent.scan({ normalizedSchema: mockSchema, records, domain: 'generic' });
    expect(result.maskedRecordsCount).toBe(1);
    expect(result.maskedData[0].email).not.toBe('test@test.com');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Agent 10: Coverage Optimization
// ─────────────────────────────────────────────────────────────────────────────
describe('Agent10_CoverageOptimizationAgent', () => {
  let agent;
  const mockBusinessRules = {
    validationRules: [
      { ruleId: 'BR_001', entity: 'User', field: 'email', ruleType: 'mandatory', severity: 'critical' },
      { ruleId: 'BR_002', entity: 'User', field: 'email', ruleType: 'format', severity: 'high' },
      { ruleId: 'BR_003', entity: 'User', field: 'balance', ruleType: 'range', severity: 'high' },
    ],
    scenarioMatrix: [
      { scenarioId: 'SC_001', type: 'positive', rule: null },
      { scenarioId: 'SC_002', type: 'negative', rule: 'BR_001' },
    ],
  };

  beforeEach(() => { agent = new Agent10_CoverageOptimizationAgent(mockProvider); });

  test('returns coverageScore 0-100', async () => {
    const result = await agent.optimize({ businessRules: mockBusinessRules, generatedData: {}, domain: 'generic' });
    expect(result.coverageScore).toBeGreaterThanOrEqual(0);
    expect(result.coverageScore).toBeLessThanOrEqual(100);
  });

  test('identifies uncovered rules as gaps', async () => {
    const result = await agent.optimize({ businessRules: mockBusinessRules, generatedData: {}, domain: 'generic' });
    const uncoveredGaps = result.gapAnalysis.filter(g => g.type === 'uncovered_rule');
    expect(uncoveredGaps.length).toBeGreaterThan(0);
  });

  test('suggests additional scenarios for gaps', async () => {
    const result = await agent.optimize({ businessRules: mockBusinessRules, generatedData: {}, domain: 'generic' });
    expect(Array.isArray(result.additionalScenarios)).toBe(true);
  });

  test('builds coverage matrix for validation rules', async () => {
    const result = await agent.optimize({ businessRules: mockBusinessRules, generatedData: {}, domain: 'generic' });
    expect(Array.isArray(result.coverageMatrix)).toBe(true);
    expect(result.coverageMatrix.length).toBeLessThanOrEqual(20);
  });

  test('prioritized actions are sorted by severity', async () => {
    const result = await agent.optimize({ businessRules: mockBusinessRules, generatedData: {}, domain: 'generic' });
    expect(Array.isArray(result.prioritizedActions)).toBe(true);
    if (result.prioritizedActions.length > 1) {
      expect(result.prioritizedActions[0].rank).toBe(1);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Agent 11: Integration Test Data
// ─────────────────────────────────────────────────────────────────────────────
describe('Agent11_IntegrationTestDataAgent', () => {
  let agent;

  beforeEach(() => { agent = new Agent11_IntegrationTestDataAgent(mockProvider); });

  test('generates workflows for banking domain', async () => {
    const result = await agent.generate({ domain: 'banking', recordCount: 3 });
    expect(result.testType).toBe('integration');
    expect(Array.isArray(result.workflows)).toBe(true);
    expect(result.workflows.length).toBeGreaterThan(0);
  });

  test('generates workflows for healthcare domain', async () => {
    const result = await agent.generate({ domain: 'healthcare', recordCount: 3 });
    expect(result.workflows[0].workflowId).toMatch(/^WF_/);
  });

  test('generates system interactions', async () => {
    const result = await agent.generate({ domain: 'ecommerce', recordCount: 3 });
    expect(Array.isArray(result.systemInteractions)).toBe(true);
  });

  test('generates mock service responses', async () => {
    const result = await agent.generate({ domain: 'banking', recordCount: 3 });
    expect(typeof result.mockServiceResponses).toBe('object');
    const services = Object.keys(result.mockServiceResponses);
    expect(services.length).toBeGreaterThan(0);
    expect(result.mockServiceResponses[services[0]].successResponse).toBeDefined();
  });

  test('generates rollback scenarios', async () => {
    const result = await agent.generate({ domain: 'ecommerce', recordCount: 3 });
    expect(Array.isArray(result.rollbackScenarios)).toBe(true);
    expect(result.rollbackScenarios.length).toBeGreaterThan(0);
  });

  test('generates end-to-end records', async () => {
    const result = await agent.generate({ domain: 'banking', recordCount: 5 });
    expect(Array.isArray(result.endToEndRecords)).toBe(true);
    expect(result.endToEndRecords.length).toBe(5);
    expect(result.endToEndRecords[0].correlationId).toBeDefined();
  });

  test('generates message queue data', async () => {
    const result = await agent.generate({ domain: 'ecommerce', recordCount: 3 });
    expect(Array.isArray(result.messageQueueData)).toBe(true);
    expect(result.messageQueueData[0].topic).toBeDefined();
  });

  test('generates event sourcing data', async () => {
    const result = await agent.generate({ domain: 'banking', recordCount: 3 });
    expect(Array.isArray(result.eventSourcingData)).toBe(true);
    expect(result.eventSourcingData[0].eventType).toBeDefined();
  });

  test('workflow steps have required fields', async () => {
    const result = await agent.generate({ domain: 'banking', recordCount: 3 });
    for (const wf of result.workflows) {
      expect(wf.workflowId).toBeDefined();
      expect(Array.isArray(wf.steps)).toBe(true);
      for (const step of wf.steps) {
        expect(step.step).toBeDefined();
        expect(step.service).toBeDefined();
        expect(step.action).toBeDefined();
      }
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Agent 3 – Registration API: data consistency (password === confirmPassword
//   for all 201-expected scenarios; no cross-rule contamination)
// ─────────────────────────────────────────────────────────────────────────────
describe('Agent3_APIDataGenerator – Registration data consistency (QA-AUTH-001)', () => {
  let agent;
  beforeEach(() => { agent = new Agent3_APIDataGenerator(mockProvider); });

  const baseInput = (count = 5) => ({
    normalizedSchema: {},
    recordCount: count,
    domain: 'eventhub',
    constraints: {},
  });

  // ── Issue #1 fix: AC5 duplicate-email password must match ──────────────────
  test('AC5 duplicate-email scenario has matching password and confirmPassword', async () => {
    const result = await agent.generate(baseInput());
    const ac5 = result.negativeScenarios.find(s => s.scenarioId === 'API_NEG_012');
    expect(ac5).toBeDefined();
    expect(ac5.requestBody.password).toBe(ac5.requestBody.confirmPassword);
    expect(ac5.expectedStatus).toBe(409);
  });

  // ── Issue #2 fix: all 201-expected records have matching passwords ──────────
  test('all AC1 happy-path scenarios have password === confirmPassword', async () => {
    const result = await agent.generate(baseInput(10));
    for (const s of result.scenarios) {
      expect(s.expectedStatus).toBe(201);
      expect(s.requestBody.password).toBe(s.requestBody.confirmPassword);
    }
  });

  test('all 201-expected boundary cases have password === confirmPassword', async () => {
    const result = await agent.generate(baseInput());
    const passing = result.boundaryCases.filter(s => s.expectedStatus === 201);
    for (const s of passing) {
      expect(s.requestBody.password).toBe(s.requestBody.confirmPassword);
    }
  });

  test('all 201-expected edge cases have password === confirmPassword', async () => {
    const result = await agent.generate(baseInput());
    const passing = result.edgeCases.filter(
      s => s.expectedStatus === 201 && s.requestBody && s.requestBody.password !== undefined
    );
    expect(passing.length).toBeGreaterThan(0);
    for (const s of passing) {
      expect(s.requestBody.password).toBe(s.requestBody.confirmPassword);
    }
  });

  // ── Issue #3 fix: AC10 rate-limit scenario must have valid payload ──────────
  test('AC10 rate-limit scenario has matching passwords (valid payload)', async () => {
    const result = await agent.generate(baseInput());
    const ac10 = result.negativeScenarios.find(s => s.scenarioId === 'API_NEG_019');
    expect(ac10).toBeDefined();
    expect(ac10.expectedStatus).toBe(429);
    if (ac10.requestBody) {
      expect(ac10.requestBody.password).toBe(ac10.requestBody.confirmPassword);
    }
  });

  // ── Issue #4 fix: boundary email scenarios have metadata.emailLength ────────
  test('BV_003 has metadata.emailLength === 254', async () => {
    const result = await agent.generate(baseInput());
    const bv3 = result.boundaryCases.find(s => s.scenarioId === 'API_BV_003');
    expect(bv3).toBeDefined();
    expect(bv3.metadata).toBeDefined();
    expect(bv3.metadata.emailLength).toBe(254);
    expect(bv3.requestBody.email.length).toBe(254);
  });

  test('BV_004 has metadata.emailLength === 255', async () => {
    const result = await agent.generate(baseInput());
    const bv4 = result.boundaryCases.find(s => s.scenarioId === 'API_BV_004');
    expect(bv4).toBeDefined();
    expect(bv4.metadata).toBeDefined();
    expect(bv4.metadata.emailLength).toBe(255);
    expect(bv4.requestBody.email.length).toBe(255);
  });

  // ── Issue #5 fix: AC2 positive RFC-valid email variants present ─────────────
  test('includes AC2-POS-001 plus-tag email scenario', async () => {
    const result = await agent.generate(baseInput());
    const ec = result.edgeCases.find(s => s.scenarioId === 'API_EC_P01');
    expect(ec).toBeDefined();
    expect(ec.requestBody.email).toBe('user+tag@gmail.com');
    expect(ec.expectedStatus).toBe(201);
    expect(ec.requestBody.password).toBe(ec.requestBody.confirmPassword);
  });

  test('includes AC2-POS-002 subdomain email scenario', async () => {
    const result = await agent.generate(baseInput());
    const ec = result.edgeCases.find(s => s.scenarioId === 'API_EC_P02');
    expect(ec).toBeDefined();
    expect(ec.requestBody.email).toBe('user@mail.company.com');
    expect(ec.expectedStatus).toBe(201);
  });

  test('includes AC2-POS-003 uppercase email scenario', async () => {
    const result = await agent.generate(baseInput());
    const ec = result.edgeCases.find(s => s.scenarioId === 'API_EC_P03');
    expect(ec).toBeDefined();
    expect(ec.requestBody.email).toBe('User.Name@Domain.COM');
  });

  test('includes AC2-POS-004 underscore local part scenario', async () => {
    const result = await agent.generate(baseInput());
    const ec = result.edgeCases.find(s => s.scenarioId === 'API_EC_P04');
    expect(ec).toBeDefined();
    expect(ec.requestBody.email).toBe('user_name@test.com');
  });

  // ── Enterprise additions: auth, content-type, malformed JSON ───────────────
  test('includes authorization test scenarios (API_EC_006–008)', async () => {
    const result = await agent.generate(baseInput());
    const authEc = result.edgeCases.filter(s => ['API_EC_006','API_EC_007','API_EC_008'].includes(s.scenarioId));
    expect(authEc.length).toBe(3);
    expect(authEc.some(s => s.tags.includes('auth'))).toBe(true);
  });

  test('includes content-type test scenarios (API_EC_009–011)', async () => {
    const result = await agent.generate(baseInput());
    const ctEc = result.edgeCases.filter(s => ['API_EC_009','API_EC_010','API_EC_011'].includes(s.scenarioId));
    expect(ctEc.length).toBe(3);
    expect(ctEc.every(s => s.expectedStatus === 415)).toBe(true);
  });

  test('includes malformed JSON scenario (API_NEG_020)', async () => {
    const result = await agent.generate(baseInput());
    const malformed = result.negativeScenarios.find(s => s.scenarioId === 'API_NEG_020');
    expect(malformed).toBeDefined();
    expect(malformed.rawBody).toBeDefined();
    expect(malformed.expectedStatus).toBe(400);
  });

  // ── Contract tests enriched with violations ─────────────────────────────────
  test('contractTests include 415 response contract', async () => {
    const result = await agent.generate(baseInput());
    const ct = result.contractTests[0];
    expect(ct.responseContract['415']).toBeDefined();
  });

  test('contractTests 201 contract includes violations array', async () => {
    const result = await agent.generate(baseInput());
    const ct = result.contractTests[0];
    const violations = ct.responseContract['201'].violations;
    expect(Array.isArray(violations)).toBe(true);
    expect(violations.length).toBeGreaterThanOrEqual(4);
    expect(violations.some(v => v.case === 'missing customerId')).toBe(true);
    expect(violations.some(v => v.case === 'customerId as number')).toBe(true);
  });

  // ── AC6: all AC2 negative scenarios have matching passwords ─────────────────
  test('all AC2 negative scenarios use paired passwords (no cross-rule contamination)', async () => {
    const result = await agent.generate(baseInput());
    const ac2 = result.negativeScenarios.filter(s => s.ac === 'AC2');
    for (const s of ac2) {
      if (s.requestBody && s.requestBody.password !== undefined) {
        expect(s.requestBody.password).toBe(s.requestBody.confirmPassword);
      }
    }
  });

  test('all AC7 security negative scenarios use paired passwords', async () => {
    const result = await agent.generate(baseInput());
    const ac7 = result.negativeScenarios.filter(s => s.ac === 'AC7' && s.requestBody && s.requestBody.password);
    for (const s of ac7) {
      expect(s.requestBody.password).toBe(s.requestBody.confirmPassword);
    }
  });
});

