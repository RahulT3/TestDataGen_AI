'use strict';

const Agent1_SchemaAnalyzer = require('../agents/Agent1_SchemaAnalyzer');
const Agent2_UIDataGenerator = require('../agents/Agent2_UIDataGenerator');
const Agent3_APIDataGenerator = require('../agents/Agent3_APIDataGenerator');
const Agent4_ETLDatabaseGenerator = require('../agents/Agent4_ETLDatabaseGenerator');
const Agent5_DataValidator = require('../agents/Agent5_DataValidator');
const Agent6_RequirementUnderstandingAgent = require('../agents/Agent6_RequirementUnderstandingAgent');
const Agent7_BusinessRuleAnalysisAgent = require('../agents/Agent7_BusinessRuleAnalysisAgent');
const Agent8_DataProfilingAgent = require('../agents/Agent8_DataProfilingAgent');
const Agent9_PrivacyComplianceAgent = require('../agents/Agent9_PrivacyComplianceAgent');
const Agent10_CoverageOptimizationAgent = require('../agents/Agent10_CoverageOptimizationAgent');
const Agent11_IntegrationTestDataAgent = require('../agents/Agent11_IntegrationTestDataAgent');
const { createLLMProvider } = require('../llm/LLMFactory');
const { saveGeneratedData } = require('../utils/fileHandler');
const logger = require('../utils/logger');

/**
 * TestDataOrchestrator – 10-Agent Multi-Agent Pipeline
 *
 * ┌──────────────────────────────────────────────────────────────────────────┐
 * │  Stage 0: Pre-Processing (optional, run when requirements/data provided) │
 * │   Agent 6  – Requirement Understanding                                    │
 * │   Agent 8  – Data Profiling                                               │
 * │   Agent 9  – Privacy & Compliance Scan                                    │
 * ├──────────────────────────────────────────────────────────────────────────┤
 * │  Stage 1: Schema Analysis                                                 │
 * │   Agent 1  – Schema Analyzer → normalizedSchema                          │
 * ├──────────────────────────────────────────────────────────────────────────┤
 * │  Stage 2: Business Rule Extraction                                        │
 * │   Agent 7  – Business Rule Analysis → scenarioMatrix                     │
 * ├──────────────────────────────────────────────────────────────────────────┤
 * │  Stage 3: Parallel Data Generation                                        │
 * │   Agent 2  – UI Data Generator                                            │
 * │   Agent 3  – API Data Generator                                           │
 * │   Agent 4  – ETL & Database Data Generator                                │
 * │   Agent 11 – Integration Test Data Generator                              │
 * ├──────────────────────────────────────────────────────────────────────────┤
 * │  Stage 4: Quality & Coverage                                              │
 * │   Agent 5  – Data Validator                                               │
 * │   Agent 10 – Coverage Optimization                                        │
 * └──────────────────────────────────────────────────────────────────────────┘
 */
class TestDataOrchestrator {
  constructor(providerName) {
    const llm = createLLMProvider(providerName);
    logger.info(`[Orchestrator] Initialized with LLM provider: ${llm.getProviderName()}`);

    this.agent1  = new Agent1_SchemaAnalyzer(llm);
    this.agent2  = new Agent2_UIDataGenerator(llm);
    this.agent3  = new Agent3_APIDataGenerator(llm);
    this.agent4  = new Agent4_ETLDatabaseGenerator(llm);
    this.agent5  = new Agent5_DataValidator(llm);
    this.agent6  = new Agent6_RequirementUnderstandingAgent(llm);
    this.agent7  = new Agent7_BusinessRuleAnalysisAgent(llm);
    this.agent8  = new Agent8_DataProfilingAgent(llm);
    this.agent9  = new Agent9_PrivacyComplianceAgent(llm);
    this.agent10 = new Agent10_CoverageOptimizationAgent(llm);
    this.agent11 = new Agent11_IntegrationTestDataAgent(llm);
  }

  /**
   * Run the full multi-agent generation pipeline.
   *
   * @param {object} request
   * @param {string}  request.testType          - 'ui'|'api'|'etl'|'database'|'integration'|'all'
   * @param {string}  request.domain            - 'banking'|'healthcare'|'finance'|'ecommerce'|'insurance'|'telecom'|'manufacturing'|'hr'|'retail'|'generic'
   * @param {number}  request.recordCount
   * @param {string}  request.outputFormat      - 'json'|'csv'|'sql'|'excel'|'xml'
   * @param {object}  [request.schema]          - Raw schema for Agent 1
   * @param {string}  [request.schemaType]      - 'json'|'sql'|'openapi'
   * @param {object}  [request.constraints]
   * @param {string}  [request.requirements]    - Free-text user stories for Agent 6
   * @param {Array}   [request.sampleData]      - Sample rows for Agent 8 profiling
   * @param {string[]} [request.regulations]    - Override privacy regulations list
   * @param {boolean} [request.includeEdgeCases]
   * @param {boolean} [request.includeNegativeData]
   * @param {boolean} [request.saveToFile]
   * @returns {Promise<object>} result
   */
  async run(request) {
    const runId = `RUN_${Date.now()}`;
    const startTime = Date.now();
    const agentsRun = [];

    // Server-side domain inference: if caller sent domain="generic" but the
    // requirements text contains registration/EventHub keywords, promote the
    // domain so Agent2 generates the correct 3-field registration data.
    const REGISTRATION_RE = /eventhub|create[\s-]?account|confirm[\s-]?password|registration|sign[\s-]?up/i;
    const LOGIN_RE = /\b(log[\s-]?in|sign[\s-]?in|login|QA-AUTH-002|remember[\s-]?me|account[\s-]?lock|session[\s-]?expire|forgot[\s-]?password)\b/i;

    if (request.domain === 'generic' && request.requirements) {
      if (LOGIN_RE.test(request.requirements)) {
        request = { ...request, domain: 'eventhub_login' };
        logger.info(`[Orchestrator] Domain auto-promoted to 'eventhub_login' based on requirements text`);
      } else if (REGISTRATION_RE.test(request.requirements)) {
        request = { ...request, domain: 'eventhub' };
        logger.info(`[Orchestrator] Domain auto-promoted to 'eventhub' based on requirements text`);
      }
    }

    logger.info(`[Orchestrator] ═══ Pipeline START [${runId}] ═══ testType=${request.testType} domain=${request.domain} records=${request.recordCount}`);

    // ── Stage 0: Pre-Processing (parallel, independent) ───────────────────
    let requirementAnalysis = {};
    let profileReport = {};
    let privacyReport = {};

    const preProcessTasks = [];

    if (request.requirements) {
      preProcessTasks.push(
        this.agent6.analyze({ requirements: request.requirements, domain: request.domain, testType: request.testType })
          .then(r => { requirementAnalysis = r; agentsRun.push('Agent6_RequirementUnderstanding'); })
          .catch(err => logger.warn(`[Orchestrator] Agent 6 skipped: ${err.message}`))
      );
    }

    if (request.sampleData?.length) {
      preProcessTasks.push(
        this.agent8.profile({ sampleData: request.sampleData, domain: request.domain })
          .then(r => { profileReport = r; agentsRun.push('Agent8_DataProfiling'); })
          .catch(err => logger.warn(`[Orchestrator] Agent 8 skipped: ${err.message}`))
      );
    }

    if (preProcessTasks.length) {
      await Promise.allSettled(preProcessTasks);
      logger.info(`[Orchestrator] Stage 0 complete: pre-processing done`);
    }

    // ── Stage 1: Schema Analysis ───────────────────────────────────────────
    const normalizedSchema = await this.agent1.analyze({
      schemaType: request.schemaType || 'json',
      rawSchema: request.schema || null,
      domain: request.domain,
      testType: request.testType,
    });
    agentsRun.push('Agent1_SchemaAnalyzer');
    logger.info(`[Orchestrator] Stage 1 complete: schema="${normalizedSchema.schemaName}" tables=${normalizedSchema.tables?.length || 0}`);

    // ── Privacy scan (parallel with Stage 2) ──────────────────────────────
    const privacyScanPromise = this.agent9.scan({
      normalizedSchema,
      requirementAnalysis,
      domain: request.domain,
      regulations: request.regulations,
    }).then(r => {
      privacyReport = r;
      agentsRun.push('Agent9_PrivacyCompliance');
      logger.info(`[Orchestrator] Privacy scan: ${r.piiFieldsDetected} PII fields, risk=${r.riskLevel}`);
    }).catch(err => logger.warn(`[Orchestrator] Agent 9 skipped: ${err.message}`));

    // ── Stage 2: Business Rule Analysis ───────────────────────────────────
    let businessRules = {};
    try {
      businessRules = await this.agent7.analyze({ requirementAnalysis, domain: request.domain });
      agentsRun.push('Agent7_BusinessRuleAnalysis');
      logger.info(`[Orchestrator] Stage 2 complete: rules=${businessRules.validationRules?.length || 0} scenarios=${businessRules.scenarioMatrix?.length || 0}`);
    } catch (err) {
      logger.warn(`[Orchestrator] Agent 7 skipped: ${err.message}`);
    }

    // Wait for privacy scan
    await privacyScanPromise;

    // ── Stage 3: Parallel Data Generation ─────────────────────────────────
    const genInput = {
      normalizedSchema,
      requirementAnalysis,
      businessRules,
      recordCount: request.recordCount,
      domain: request.domain,
      constraints: request.constraints || {},
      includeEdgeCases: request.includeEdgeCases !== false,
      includeNegativeData: request.includeNegativeData === true,
    };

    const testType = request.testType || 'all';
    const genTasks = {};

    if (testType === 'ui' || testType === 'all')          genTasks.ui          = this.agent2.generate(genInput);
    if (testType === 'api' || testType === 'all')         genTasks.api         = this.agent3.generate(genInput);
    if (['etl', 'database', 'all'].includes(testType))    genTasks.etl         = this.agent4.generate(genInput);
    if (['integration', 'all'].includes(testType))        genTasks.integration = this.agent11.generate(genInput);

    const genSettled = await Promise.allSettled(
      Object.entries(genTasks).map(([k, p]) => p.then(v => [k, v]))
    );

    const generatedData = {};
    for (const s of genSettled) {
      if (s.status === 'fulfilled') {
        const [key, value] = s.value;
        generatedData[key] = value;
        agentsRun.push(`Agent${key === 'ui' ? 2 : key === 'api' ? 3 : key === 'integration' ? 11 : 4}_${key.charAt(0).toUpperCase() + key.slice(1)}DataGenerator`);
        logger.info(`[Orchestrator] Stage 3 – ${key} generation complete`);
      } else {
        logger.error(`[Orchestrator] Stage 3 – ${s.reason?.message}`);
      }
    }

    // ── Stage 4: Quality & Coverage (parallel) ────────────────────────────
    const primaryData = generatedData.ui || generatedData.api || generatedData.etl || {};

    const [validationResult, coverageReport] = await Promise.all([
      this.agent5.validate({ normalizedSchema, generatedData: primaryData, domain: request.domain })
        .then(r => { agentsRun.push('Agent5_DataValidator'); return r; })
        .catch(err => { logger.warn(`[Orchestrator] Agent 5 skipped: ${err.message}`); return {}; }),

      this.agent10.optimize({ businessRules, generatedData, validationReport: {}, domain: request.domain })
        .then(r => { agentsRun.push('Agent10_CoverageOptimization'); return r; })
        .catch(err => { logger.warn(`[Orchestrator] Agent 10 skipped: ${err.message}`); return {}; }),
    ]);

    logger.info(`[Orchestrator] Stage 4 complete: validation=${validationResult.score}/100, coverage=${coverageReport.coverageScore || 0}/100`);

    // ── Assemble final result ──────────────────────────────────────────────
    const result = {
      runId,
      request: { testType, domain: request.domain, recordCount: request.recordCount, outputFormat: request.outputFormat },
      // Pre-processing outputs
      requirementAnalysis,
      dataProfile: profileReport,
      privacyReport,
      // Core outputs
      schema: normalizedSchema,
      businessRules,
      generatedData,
      // Quality outputs
      validationReport: validationResult,
      coverageReport,
      // Summary
      summary: {
        agentsExecuted: agentsRun,
        agentCount: agentsRun.length,
        totalRecordsGenerated: Object.values(generatedData).reduce((s, d) => s + (d.recordCount || d.records?.length || d.workflows?.length || 0), 0),
        validationScore: validationResult.score || 0,
        coverageScore: coverageReport.coverageScore || 0,
        piiFieldsDetected: privacyReport.piiFieldsDetected || 0,
        privacyRiskLevel: privacyReport.riskLevel || 'UNKNOWN',
        businessRulesExtracted: businessRules.validationRules?.length || 0,
        durationMs: Date.now() - startTime,
      },
      timestamp: new Date().toISOString(),
    };

    // Optional file save
    if (request.saveToFile) {
      const savedPaths = {};
      for (const [key, data] of Object.entries(generatedData)) {
        try {
          savedPaths[key] = await saveGeneratedData(data.records || data, {
            testType: key,
            outputFormat: request.outputFormat || 'json',
            label: `${request.domain}_${key}`,
          });
        } catch (e) {
          logger.warn(`[Orchestrator] Could not save ${key}: ${e.message}`);
        }
      }
      result.savedFiles = savedPaths;
    }

    logger.info(`[Orchestrator] ═══ Pipeline COMPLETE [${runId}] in ${Date.now() - startTime}ms agents=${agentsRun.length} ═══`);
    return result;
  }

  /**
   * Quick single-type generation without pre-processing stages.
   */
  async quickGenerate(testType, domain, recordCount) {
    return this.run({ testType, domain, recordCount, outputFormat: 'json', saveToFile: false });
  }
}

module.exports = TestDataOrchestrator;
