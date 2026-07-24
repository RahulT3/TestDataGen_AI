'use strict';

const logger = require('../utils/logger');

/**
 * Agent 10 – Coverage Optimization Agent
 *
 * Responsibility: Measure test coverage across the generated data sets and
 * scenario matrix.  Identifies gaps (missing scenarios, under-tested fields,
 * unexercised business rules) and suggests additional datasets that will
 * maximise coverage before test execution.
 *
 * Outputs:
 *   - coverageMetrics{}   : % coverage by type (positive, negative, boundary, edge)
 *   - gapAnalysis[]       : uncovered rules / scenarios
 *   - additionalScenarios[]: newly recommended datasets
 *   - coverageScore       : 0–100 composite score
 *   - coverageMatrix[]    : rule × scenario coverage table
 */
class Agent10_CoverageOptimizationAgent {
  constructor(llmProvider) {
    this.llm = llmProvider;
    this.name = 'Agent10_CoverageOptimizationAgent';
  }

  /**
   * @param {object} input
   * @param {object}  input.businessRules         - Output from Agent 7
   * @param {object}  input.generatedData         - All data from Agents 2–4
   * @param {object}  input.validationReport      - Output from Agent 5
   * @param {string}  input.domain
   * @returns {Promise<object>}
   */
  async optimize(input) {
    const startTime = Date.now();
    logger.info(`[${this.name}] Running coverage optimisation`);

    const { businessRules = {}, generatedData = {}, validationReport = {}, domain = 'generic' } = input;

    try {
      const scenarioMatrix = businessRules.scenarioMatrix || [];
      const validationRules = businessRules.validationRules || [];

      const coverageMetrics = this._computeCoverageMetrics(scenarioMatrix, generatedData);
      const gapAnalysis = this._identifyGaps(validationRules, scenarioMatrix, generatedData);
      const additionalScenarios = this._generateAdditionalScenarios(gapAnalysis, domain);
      const coverageMatrix = this._buildCoverageMatrix(validationRules, scenarioMatrix, generatedData);
      const coverageScore = this._computeCoverageScore(coverageMetrics, gapAnalysis);

      const result = {
        domain,
        coverageScore,
        coverageMetrics,
        gapAnalysis,
        additionalScenarios,
        coverageMatrix,
        prioritizedActions: this._prioritizeActions(gapAnalysis),
        _agentMeta: { agent: this.name, durationMs: Date.now() - startTime },
      };

      logger.info(`[${this.name}] Coverage score: ${coverageScore}/100, gaps: ${gapAnalysis.length}`);
      return result;
    } catch (err) {
      logger.error(`[${this.name}] Error: ${err.message}`);
      throw err;
    }
  }

  // ──────────────────────────────────────────────────────────────────────────

  _computeCoverageMetrics(scenarioMatrix, generatedData) {
    const typeCounts = { positive: 0, negative: 0, boundary: 0, edge: 0 };
    const totalByType = { positive: 0, negative: 0, boundary: 0, edge: 0 };

    // Count planned scenarios by type
    for (const sc of scenarioMatrix) {
      if (typeCounts[sc.type] !== undefined) totalByType[sc.type]++;
    }

    // Count generated coverage
    const allRecords = this._flattenGeneratedData(generatedData);

    // UI data
    const edgeCasesCount = generatedData?.ui?.edgeCases?.length || 0;
    const negativeDataCount = generatedData?.ui?.negativeData?.length || 0;
    const uiRecords = generatedData?.ui?.records?.length || 0;

    // API data
    const apiScenarios  = generatedData?.api?.scenarios?.length || 0;
    const apiNegative   = generatedData?.api?.negativeScenarios?.length || 0;
    const apiBoundary   = generatedData?.api?.boundaryCases?.length || 0;
    const apiEdge       = generatedData?.api?.edgeCases?.length || 0;

    // ETL data – count each scenario category
    const etlData = generatedData?.etl?.etlData || {};
    const etlSource       = etlData.sourceData?.length || 0;
    const etlRejected     = etlData.rejectedRecords?.length || 0;
    const etlErrorTable   = etlData.etlErrorTable?.length || 0;
    const etlTransformed  = etlData.transformedData?.length || 0;
    // Count all named testScenario arrays (boundary, format-validation, etc.)
    let etlBoundary = 0;
    let etlNegative = 0;
    const testScenarios = etlData.testScenarios || {};
    for (const [key, arr] of Object.entries(testScenarios)) {
      if (!Array.isArray(arr)) continue;
      // Skip purely positive / reconciliation / meta arrays
      if (/ac1_valid|ac1_transformed|ac3b_reconciliation|etl_error_table|ac3c_transformation|ac6j_audit|ac6d_intl_city|ac7b_lookup_valid/i.test(key)) continue;
      // Boundary categories: boundary length values, age checks, leap-year edge, phone-edge, email-edge, audit columns
      if (/boundary|length|age|limit|leap|edge|timestamp|audit/i.test(key)) {
        etlBoundary += arr.length;
      } else {
        etlNegative += arr.length;
      }
    }

    typeCounts.positive  = uiRecords + apiScenarios + etlSource + etlTransformed;
    typeCounts.negative  = negativeDataCount + apiNegative + etlRejected + etlNegative + etlErrorTable;
    typeCounts.boundary  = (generatedData?.ui?.boundaryValues?.length || 0) + apiBoundary + etlBoundary;
    typeCounts.edge      = edgeCasesCount + apiEdge;

    const coverage = {};
    for (const type of Object.keys(typeCounts)) {
      const planned = totalByType[type] || 1; // avoid division by zero
      coverage[type] = {
        planned: totalByType[type],
        generated: typeCounts[type],
        coveragePercent: Math.min(100, Math.round((typeCounts[type] / Math.max(planned, 1)) * 100)),
      };
    }

    // Overall field coverage
    const schemaFields = this._countSchemaFields(generatedData);
    coverage.fieldCoverage = {
      totalFields: schemaFields,
      coveredFields: allRecords.length > 0 ? Object.keys(allRecords[0] || {}).length : 0,
      coveragePercent: schemaFields > 0 ? Math.min(100, Math.round((Object.keys(allRecords[0] || {}).length / schemaFields) * 100)) : 0,
    };

    return coverage;
  }

  _identifyGaps(validationRules, scenarioMatrix, generatedData) {
    const gaps = [];
    const coveredRuleIds = new Set(scenarioMatrix.map(s => s.rule).filter(Boolean));

    // Uncovered business rules
    for (const rule of validationRules) {
      if (!coveredRuleIds.has(rule.ruleId)) {
        gaps.push({
          gapId: `GAP_${gaps.length + 1}`.padStart(7, '0'),
          type: 'uncovered_rule',
          ruleId: rule.ruleId,
          entity: rule.entity,
          field: rule.field,
          ruleType: rule.ruleType,
          severity: rule.severity,
          description: `Business rule ${rule.ruleId} (${rule.ruleType} on ${rule.entity}.${rule.field}) has no corresponding test scenario`,
          suggestedAction: `Add ${rule.ruleType} test scenario for ${rule.entity}.${rule.field}`,
        });
      }
    }

    // Missing negative scenarios
    const negativeCount = scenarioMatrix.filter(s => s.type === 'negative').length;
    if (negativeCount === 0) {
      gaps.push({ gapId: 'GAP_NEG_001', type: 'missing_negative_scenarios', severity: 'high', description: 'No negative test scenarios defined', suggestedAction: 'Generate negative scenarios for each mandatory field and format rule' });
    }

    // Missing boundary scenarios
    const boundaryCount = scenarioMatrix.filter(s => s.type === 'boundary').length;
    if (boundaryCount < 2) {
      gaps.push({ gapId: 'GAP_BND_001', type: 'insufficient_boundary_scenarios', severity: 'medium', description: 'Insufficient boundary value coverage', suggestedAction: 'Add min, max, min-1, max+1 boundary scenarios for all numeric and date fields' });
    }

    // Missing integration scenarios
    if (!generatedData?.integration) {
      gaps.push({ gapId: 'GAP_INT_001', type: 'missing_integration_scenarios', severity: 'medium', description: 'No integration test data generated', suggestedAction: 'Run Integration Test Data Agent to cover end-to-end workflows' });
    }

    // Missing concurrency / load scenarios
    gaps.push({ gapId: 'GAP_PERF_001', type: 'missing_performance_scenarios', severity: 'low', description: 'No performance/load test data included', suggestedAction: 'Generate bulk datasets (10K+ records) for load testing' });

    return gaps;
  }

  _generateAdditionalScenarios(gaps, domain) {
    const additional = [];
    let idx = 1;

    for (const gap of gaps) {
      if (gap.type === 'uncovered_rule') {
        additional.push({
          scenarioId: `ADD_${String(idx++).padStart(3, '0')}`,
          type: 'negative',
          basedOnGap: gap.gapId,
          ruleId: gap.ruleId,
          description: `Negative: violate ${gap.ruleType} rule on ${gap.entity}.${gap.field}`,
          recommendedData: this._suggestViolationData(gap.ruleType, gap.field),
          expectedStatus: 422,
          priority: gap.severity,
        });
      }
      if (gap.type === 'missing_negative_scenarios') {
        additional.push(
          { scenarioId: `ADD_${String(idx++).padStart(3, '0')}`, type: 'negative', basedOnGap: gap.gapId, description: 'Submit empty payload {}', recommendedData: {}, expectedStatus: 422, priority: 'high' },
          { scenarioId: `ADD_${String(idx++).padStart(3, '0')}`, type: 'negative', basedOnGap: gap.gapId, description: 'Submit payload with all nulls', recommendedData: null, expectedStatus: 422, priority: 'high' },
          { scenarioId: `ADD_${String(idx++).padStart(3, '0')}`, type: 'negative', basedOnGap: gap.gapId, description: 'Submit invalid data types for all numeric fields', recommendedData: { amount: 'not-a-number', count: 'abc' }, expectedStatus: 422, priority: 'medium' },
        );
      }
      if (gap.type === 'insufficient_boundary_scenarios') {
        const domainBoundaries = {
          banking: [
            { scenarioId: `ADD_${String(idx++).padStart(3, '0')}`, type: 'boundary', basedOnGap: gap.gapId, description: 'Transfer amount = 0.01 (minimum)', recommendedData: { amount: 0.01 }, expectedStatus: 200, priority: 'medium' },
            { scenarioId: `ADD_${String(idx++).padStart(3, '0')}`, type: 'boundary', basedOnGap: gap.gapId, description: 'Transfer amount = daily limit', recommendedData: { amount: 1000000 }, expectedStatus: 200, priority: 'medium' },
            { scenarioId: `ADD_${String(idx++).padStart(3, '0')}`, type: 'boundary', basedOnGap: gap.gapId, description: 'Transfer amount = daily limit + 0.01 (over limit)', recommendedData: { amount: 1000000.01 }, expectedStatus: 422, priority: 'high' },
          ],
          healthcare: [
            { scenarioId: `ADD_${String(idx++).padStart(3, '0')}`, type: 'boundary', basedOnGap: gap.gapId, description: 'Patient age = 0 (newborn)', recommendedData: { dateOfBirth: new Date().toISOString().split('T')[0] }, expectedStatus: 200, priority: 'medium' },
            { scenarioId: `ADD_${String(idx++).padStart(3, '0')}`, type: 'boundary', basedOnGap: gap.gapId, description: 'Patient age = 150 (impossible)', recommendedData: { dateOfBirth: '1875-01-01' }, expectedStatus: 422, priority: 'medium' },
          ],
        };
        additional.push(...(domainBoundaries[domain] || [
          { scenarioId: `ADD_${String(idx++).padStart(3, '0')}`, type: 'boundary', basedOnGap: gap.gapId, description: 'String field = empty string', recommendedData: { name: '' }, expectedStatus: 422, priority: 'medium' },
          { scenarioId: `ADD_${String(idx++).padStart(3, '0')}`, type: 'boundary', basedOnGap: gap.gapId, description: 'String field = 255 chars (max)', recommendedData: { name: 'A'.repeat(255) }, expectedStatus: 200, priority: 'medium' },
          { scenarioId: `ADD_${String(idx++).padStart(3, '0')}`, type: 'boundary', basedOnGap: gap.gapId, description: 'String field = 256 chars (over max)', recommendedData: { name: 'A'.repeat(256) }, expectedStatus: 422, priority: 'medium' },
        ]));
      }
    }

    return additional;
  }

  _buildCoverageMatrix(validationRules, scenarioMatrix, generatedData) {
    const matrix = validationRules.slice(0, 20).map(rule => { // cap at 20 rules for readability
      const scenarios = scenarioMatrix.filter(s => s.rule === rule.ruleId);
      return {
        ruleId: rule.ruleId,
        entity: rule.entity,
        field: rule.field,
        ruleType: rule.ruleType,
        severity: rule.severity,
        scenarioCount: scenarios.length,
        positiveCount: scenarios.filter(s => s.type === 'positive').length,
        negativeCount: scenarios.filter(s => s.type === 'negative').length,
        boundaryCount: scenarios.filter(s => s.type === 'boundary').length,
        covered: scenarios.length > 0,
      };
    });
    return matrix;
  }

  _computeCoverageScore(metrics, gaps) {
    let score = 100;
    const positivePercent = metrics.positive?.coveragePercent || 0;
    const negativePercent = metrics.negative?.coveragePercent || 0;
    const boundaryPercent = metrics.boundary?.coveragePercent || 0;

    // Weight: positive 30%, negative 40% (most impactful), boundary 20%, edge 10%
    score = (positivePercent * 0.3) + (negativePercent * 0.4) + (boundaryPercent * 0.2) + ((metrics.edge?.coveragePercent || 0) * 0.1);

    // Deduct for critical gaps
    const criticalGaps = gaps.filter(g => g.severity === 'critical' || g.severity === 'high').length;
    score -= criticalGaps * 5;

    return Math.max(0, Math.min(100, Math.round(score)));
  }

  _prioritizeActions(gaps) {
    const priorityOrder = { critical: 0, high: 1, medium: 2, low: 3 };
    return gaps
      .sort((a, b) => (priorityOrder[a.severity] || 3) - (priorityOrder[b.severity] || 3))
      .slice(0, 10)
      .map((g, i) => ({ rank: i + 1, gapId: g.gapId, action: g.suggestedAction, severity: g.severity }));
  }

  _suggestViolationData(ruleType, field) {
    const violations = {
      mandatory: { [field]: null },
      unique: { [field]: 'DUPLICATE_EXISTING_VALUE' },
      format: { [field]: 'INVALID###FORMAT' },
      range: { [field]: -999999 },
      length: { [field]: 'X'.repeat(1000) },
      enum: { [field]: 'INVALID_ENUM_VALUE' },
      referential: { [field]: 99999999 },
    };
    return violations[ruleType] || { [field]: null };
  }

  _flattenGeneratedData(generatedData) {
    const all = [];
    if (generatedData?.ui?.records) all.push(...generatedData.ui.records);
    if (generatedData?.api?.scenarios) all.push(...generatedData.api.scenarios);
    if (generatedData?.etl?.etlData?.sourceData) all.push(...generatedData.etl.etlData.sourceData);
    return all;
  }

  _countSchemaFields(generatedData) {
    const allRecords = this._flattenGeneratedData(generatedData);
    if (allRecords.length === 0) return 0;
    return Object.keys(allRecords[0] || {}).length;
  }
}

module.exports = Agent10_CoverageOptimizationAgent;
