'use strict';

const TestDataOrchestrator = require('../../src/orchestrator/TestDataOrchestrator');

// Silence logger output
beforeAll(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'info').mockImplementation(() => {});
});

afterAll(() => {
  jest.restoreAllMocks();
});

describe('TestDataOrchestrator – full pipeline', () => {

  test('should run full pipeline for testType=all, domain=ecommerce', async () => {
    const orchestrator = new TestDataOrchestrator('mock');
    const result = await orchestrator.run({
      testType: 'all',
      domain: 'ecommerce',
      recordCount: 5,
      outputFormat: 'json',
      saveToFile: false,
    });

    expect(result.runId).toMatch(/^RUN_/);
    expect(result.schema).toBeDefined();
    expect(result.generatedData).toBeDefined();
    expect(result.validationReport).toBeDefined();
    expect(result.summary.agentsExecuted.length).toBeGreaterThan(0);
    expect(result.timestamp).toBeDefined();
  }, 30000);

  test('should run pipeline for testType=ui', async () => {
    const orchestrator = new TestDataOrchestrator('mock');
    const result = await orchestrator.run({
      testType: 'ui',
      domain: 'healthcare',
      recordCount: 3,
      outputFormat: 'json',
      saveToFile: false,
    });

    // UI data should be generated; api and etl are not requested
    expect(result.generatedData).toBeDefined();
    expect(result.generatedData.api).toBeUndefined();
    expect(result.generatedData.etl).toBeUndefined();
  }, 20000);

  test('should run pipeline for testType=api', async () => {
    const orchestrator = new TestDataOrchestrator('mock');
    const result = await orchestrator.run({
      testType: 'api',
      domain: 'finance',
      recordCount: 3,
      outputFormat: 'json',
      saveToFile: false,
    });

    expect(result.generatedData.api).toBeDefined();
    expect(Array.isArray(result.generatedData.api.scenarios)).toBe(true);
  }, 20000);

  test('should run pipeline for testType=database', async () => {
    const orchestrator = new TestDataOrchestrator('mock');
    const result = await orchestrator.run({
      testType: 'database',
      domain: 'finance',
      recordCount: 3,
      outputFormat: 'json',
      saveToFile: false,
    });

    expect(result.generatedData.etl).toBeDefined();
    expect(result.generatedData.etl.databaseData).toBeDefined();
  }, 20000);

  test('quickGenerate should return valid result', async () => {
    const orchestrator = new TestDataOrchestrator('mock');
    const result = await orchestrator.quickGenerate('ui', 'generic', 5);
    expect(result.runId).toMatch(/^RUN_/);
    expect(result.generatedData).toBeDefined();
  }, 20000);

  test('validation report should have score in 0-100 range', async () => {
    const orchestrator = new TestDataOrchestrator('mock');
    const result = await orchestrator.run({
      testType: 'all',
      domain: 'generic',
      recordCount: 3,
      outputFormat: 'json',
      saveToFile: false,
    });
    expect(result.validationReport.score).toBeGreaterThanOrEqual(0);
    expect(result.validationReport.score).toBeLessThanOrEqual(100);
  }, 30000);

  test('summary should count agents executed', async () => {
    const orchestrator = new TestDataOrchestrator('mock');
    const result = await orchestrator.run({
      testType: 'all',
      domain: 'ecommerce',
      recordCount: 3,
      saveToFile: false,
    });
    expect(result.summary.agentsExecuted.length).toBeGreaterThanOrEqual(2);
    expect(result.summary.durationMs).toBeGreaterThanOrEqual(0);
  }, 30000);
});
