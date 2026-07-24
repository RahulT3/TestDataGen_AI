'use strict';

const express = require('express');
const router = express.Router();
const TestDataOrchestrator = require('../orchestrator/TestDataOrchestrator');
const {
  validateGenerateRequest,
  validateSchemaUpload,
  validateRequirementsAnalysis,
  validatePrivacyScan,
  validateProfiling,
} = require('../utils/validator');
const { readSchema, saveSchema } = require('../utils/fileHandler');
const { convert, FORMAT_METADATA, SUPPORTED_FORMATS } = require('../utils/formatConverter');
const config = require('../config/config');
const logger = require('../utils/logger');
const { v4: uuidv4 } = require('uuid');

// Shared orchestrator factory helper
const mkOrchestrator = (req) => new TestDataOrchestrator(req.query.provider || config.llm.provider);

// ── Health ─────────────────────────────────────────────────────────────────

router.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'TestDataGen AI',
    version: '1.0.0',
    agents: 11,
    provider: config.llm.provider,
    timestamp: new Date().toISOString(),
  });
});

// ── Full Multi-Agent Pipeline ─────────────────────────────────────────────

/**
 * POST /api/generate
 * Trigger the full 11-agent pipeline.
 * Supports all test types: ui | api | etl | database | integration | all
 */
router.post('/generate', async (req, res) => {
  const requestId = uuidv4();
  logger.info(`[API] POST /generate [${requestId}]`);

  const { error, value } = validateGenerateRequest(req.body);
  if (error) {
    return res.status(422).json({
      success: false,
      requestId,
      error: 'Validation failed',
      details: error.details.map((d) => ({ field: d.path.join('.'), message: d.message })),
    });
  }

  try {
    const result = await mkOrchestrator(req).run({ ...value, saveToFile: req.query.save === 'true' });
    res.json({ success: true, requestId, ...result });
  } catch (err) {
    logger.error(`[API] /generate error: ${err.message}`);
    res.status(500).json({ success: false, requestId, error: err.message });
  }
});

/**
 * POST /api/generate/quick
 * Lightweight single-type generation.
 */
router.post('/generate/quick', async (req, res) => {
  const requestId = uuidv4();
  const { testType = 'ui', domain = 'generic', recordCount = 10 } = req.body;
  try {
    const result = await mkOrchestrator(req).quickGenerate(testType, domain, recordCount);
    res.json({ success: true, requestId, ...result });
  } catch (err) {
    logger.error(`[API] /generate/quick error: ${err.message}`);
    res.status(500).json({ success: false, requestId, error: err.message });
  }
});

// ── Individual Agent Endpoints ─────────────────────────────────────────────

/**
 * POST /api/analyze/requirements
 * Run Agent 6 – Requirement Understanding in isolation.
 */
router.post('/analyze/requirements', async (req, res) => {
  const requestId = uuidv4();
  const { error, value } = validateRequirementsAnalysis(req.body);
  if (error) return res.status(422).json({ success: false, requestId, error: 'Validation failed', details: error.details.map(d => ({ field: d.path.join('.'), message: d.message })) });

  try {
    const Agent6 = require('../agents/Agent6_RequirementUnderstandingAgent');
    const { createLLMProvider } = require('../llm/LLMFactory');
    const agent = new Agent6(createLLMProvider(config.llm.provider));
    const result = await agent.analyze(value);
    res.json({ success: true, requestId, ...result });
  } catch (err) {
    res.status(500).json({ success: false, requestId, error: err.message });
  }
});

/**
 * POST /api/analyze/privacy
 * Run Agent 9 – Privacy & Compliance Scan in isolation.
 */
router.post('/analyze/privacy', async (req, res) => {
  const requestId = uuidv4();
  const { error, value } = validatePrivacyScan(req.body);
  if (error) return res.status(422).json({ success: false, requestId, error: 'Validation failed', details: error.details.map(d => ({ field: d.path.join('.'), message: d.message })) });

  try {
    const Agent9 = require('../agents/Agent9_PrivacyComplianceAgent');
    const { createLLMProvider } = require('../llm/LLMFactory');
    const agent = new Agent9(createLLMProvider(config.llm.provider));
    const result = await agent.scan({
      normalizedSchema: value.schema ? { tables: [] } : {},
      records: value.records || [],
      domain: value.domain,
      regulations: value.regulations,
    });
    res.json({ success: true, requestId, ...result });
  } catch (err) {
    res.status(500).json({ success: false, requestId, error: err.message });
  }
});

/**
 * POST /api/analyze/profile
 * Run Agent 8 – Data Profiling in isolation.
 */
router.post('/analyze/profile', async (req, res) => {
  const requestId = uuidv4();
  const { error, value } = validateProfiling(req.body);
  if (error) return res.status(422).json({ success: false, requestId, error: 'Validation failed', details: error.details.map(d => ({ field: d.path.join('.'), message: d.message })) });

  try {
    const Agent8 = require('../agents/Agent8_DataProfilingAgent');
    const { createLLMProvider } = require('../llm/LLMFactory');
    const agent = new Agent8(createLLMProvider(config.llm.provider));
    const result = await agent.profile({ sampleData: value.sampleData || [], domain: value.domain });
    res.json({ success: true, requestId, ...result });
  } catch (err) {
    res.status(500).json({ success: false, requestId, error: err.message });
  }
});

/**
 * GET /api/coverage/:runId
 * Placeholder – returns the coverage report from a prior run stored in memory.
 * In production this would look up a persistence store.
 */
router.get('/coverage/:runId', (req, res) => {
  res.json({
    success: true,
    runId: req.params.runId,
    message: 'Coverage data is returned inline with the /api/generate response under the coverageReport key.',
  });
});

// ── Schema Management ──────────────────────────────────────────────────────

router.post('/schema', (req, res) => {
  const { error, value } = validateSchemaUpload(req.body);
  if (error) return res.status(422).json({ success: false, error: 'Validation failed', details: error.details.map(d => ({ field: d.path.join('.'), message: d.message })) });
  try {
    const filePath = saveSchema(value.name, value);
    res.status(201).json({ success: true, message: 'Schema saved', name: value.name, filePath });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/schema/:name', (req, res) => {
  try {
    const schema = readSchema(req.params.name);
    res.json({ success: true, schema });
  } catch (err) {
    res.status(404).json({ success: false, error: err.message });
  }
});

// ── Catalog Endpoints ──────────────────────────────────────────────────────

router.get('/domains', (req, res) => {
  res.json({
    success: true,
    domains: config.datagen.supportedDomains,
    testTypes: config.datagen.supportedTestTypes,
    outputFormats: config.datagen.supportedFormats,
    regulations: config.datagen.supportedRegulations,
    defaultRecordCount: config.datagen.defaultRecordCount,
    maxRecordCount: config.datagen.maxRecordCount,
  });
});

/**
 * GET /api/formats
 * Describe every supported output format with MIME type, file extension,
 * binary flag and a short description.
 */
router.get('/formats', (req, res) => {
  const formats = Object.entries(FORMAT_METADATA).map(([key, meta]) => ({
    format:      key,
    extension:   meta.ext,
    mimeType:    meta.mimeType,
    binary:      meta.binary,
    description: meta.description,
  }));
  res.json({ success: true, totalFormats: formats.length, formats });
});

/**
 * POST /api/convert
 * Accept a JSON body { data, format } and respond with the data serialised
 * in the requested format.  Binary formats (parquet, avro, excel) are
 * returned as file downloads; text formats are returned as plain text.
 *
 * Body:
 *   data    – array of objects (required)
 *   format  – one of the SUPPORTED_FORMATS (required)
 *   inline  – if true, Content-Disposition is inline (default false)
 */
router.post('/convert', async (req, res) => {
  const requestId = uuidv4();
  const { data, format, inline } = req.body || {};

  if (!data) {
    return res.status(422).json({ success: false, requestId, error: '"data" field is required' });
  }
  if (!format) {
    return res.status(422).json({ success: false, requestId, error: '"format" field is required' });
  }
  if (!SUPPORTED_FORMATS.includes(format)) {
    return res.status(422).json({
      success: false, requestId,
      error: `Unsupported format "${format}". Supported: ${SUPPORTED_FORMATS.join(', ')}`,
    });
  }

  try {
    const { content, binary, mimeType, ext } = await convert(data, format);
    const disposition = inline
      ? `inline; filename="testdata${ext}"`
      : `attachment; filename="testdata${ext}"`;

    // Append charset for text formats so browsers/Excel honour UTF-8 BOM
    const contentType = !binary && ['csv', 'tsv'].includes(format)
      ? `${mimeType}; charset=utf-8`
      : mimeType;

    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', disposition);
    res.setHeader('X-Request-Id', requestId);

    if (binary) {
      res.end(content);         // Buffer
    } else {
      res.send(content);        // string
    }
  } catch (err) {
    logger.error(`[API] /convert error: ${err.message}`);
    res.status(500).json({ success: false, requestId, error: err.message });
  }
});

/**
 * GET /api/agents
 * Describe all 11 agents.
 */
router.get('/agents', (req, res) => {
  res.json({
    success: true,
    totalAgents: 11,
    agents: [
      { id: 1, name: 'Schema Analyzer',                 stage: 1, role: 'Parse and normalize input schemas (JSON/SQL/OpenAPI) into a canonical representation' },
      { id: 2, name: 'UI Test Data Generator',          stage: 3, role: 'Generate form-ready test records with edge cases, boundary values, and negative scenarios' },
      { id: 3, name: 'API Test Data Generator',         stage: 3, role: 'Generate REST API request/response scenarios including auth, contract, and negative cases' },
      { id: 4, name: 'ETL & Database Data Generator',   stage: 3, role: 'Generate source data, transformation scenarios, SQL INSERT scripts, and referential-integrity-safe data sets' },
      { id: 5, name: 'Data Validator',                  stage: 4, role: 'Quality-score generated data; detect null, duplicate, format, and FK violations' },
      { id: 6, name: 'Requirement Understanding Agent', stage: 0, role: 'Parse user stories and acceptance criteria into structured entities, relationships, and test scenario seeds' },
      { id: 7, name: 'Business Rule Analysis Agent',    stage: 2, role: 'Extract validation rules; generate positive/negative/boundary scenario matrices' },
      { id: 8, name: 'Data Profiling Agent',            stage: 0, role: 'Analyse source datasets for distributions, nulls, duplicates, anomalies, and outliers' },
      { id: 9, name: 'Privacy & Compliance Agent',      stage: 1.5, role: 'Detect PII/PHI/PCI fields; apply masking/tokenization; produce GDPR/HIPAA/PCI-DSS compliance reports' },
      { id: 10, name: 'Coverage Optimization Agent',   stage: 4, role: 'Measure scenario coverage; identify gaps; suggest additional datasets to maximise test coverage' },
      { id: 11, name: 'Integration Test Data Agent',   stage: 3, role: 'Generate end-to-end workflow data, system interactions, message-queue events, and rollback scenarios' },
    ],
  });
});

module.exports = router;
