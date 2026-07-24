'use strict';

const Joi = require('joi');

const DOMAINS = ['banking', 'healthcare', 'finance', 'insurance', 'retail', 'ecommerce', 'telecom', 'manufacturing', 'hr', 'education', 'generic', 'eventhub', 'registration', 'eventhub_login', 'login'];
const TEST_TYPES = ['ui', 'api', 'etl', 'database', 'integration', 'all'];
const OUTPUT_FORMATS = ['json', 'csv', 'tsv', 'sql', 'xml', 'excel', 'parquet', 'avro'];
const REGULATIONS = ['GDPR', 'HIPAA', 'PCI_DSS', 'CCPA', 'SOX'];

/**
 * Validate a test data generation request payload.
 */
const generateRequestSchema = Joi.object({
  testType:           Joi.string().valid(...TEST_TYPES).required(),
  domain:             Joi.string().valid(...DOMAINS).default('generic'),
  recordCount:        Joi.number().integer().min(1).max(10000).default(10),
  outputFormat:       Joi.string().valid(...OUTPUT_FORMATS).default('json'),
  schema:             Joi.object().optional(),
  schemaType:         Joi.string().valid('json', 'sql', 'openapi').optional(),
  constraints: Joi.object({
    nullableFields:   Joi.array().items(Joi.string()).default([]),
    uniqueFields:     Joi.array().items(Joi.string()).default([]),
    ranges:           Joi.object().default({}),
    patterns:         Joi.object().default({}),
    relations:        Joi.array().items(Joi.object()).default([]),
  }).default({}),
  // Agent 6 – requirements text
  requirements:       Joi.string().max(10000).optional(),
  // Agent 8 – sample data for profiling
  sampleData:         Joi.array().items(Joi.object()).max(500).optional(),
  // Agent 9 – regulation override
  regulations:        Joi.array().items(Joi.string().valid(...REGULATIONS)).optional(),
  // Generation options
  locale:             Joi.string().default('en'),
  seed:               Joi.number().optional(),
  includeEdgeCases:   Joi.boolean().default(true),
  includeNegativeData: Joi.boolean().default(false),
}).required();

const schemaUploadSchema = Joi.object({
  name:    Joi.string().required(),
  type:    Joi.string().valid('json', 'sql', 'openapi').required(),
  content: Joi.alternatives().try(Joi.object(), Joi.string()).required(),
}).required();

const requirementsAnalysisSchema = Joi.object({
  requirements:  Joi.string().max(10000).required(),
  domain:        Joi.string().valid(...DOMAINS).default('generic'),
  testType:      Joi.string().valid(...TEST_TYPES).default('all'),
}).required();

const privacyScanSchema = Joi.object({
  domain:      Joi.string().valid(...DOMAINS).default('generic'),
  regulations: Joi.array().items(Joi.string().valid(...REGULATIONS)).optional(),
  schema:      Joi.object().optional(),
  records:     Joi.array().items(Joi.object()).max(1000).optional(),
}).required();

const profilingSchema = Joi.object({
  domain:     Joi.string().valid(...DOMAINS).default('generic'),
  sampleData: Joi.array().items(Joi.object()).max(500).optional(),
  schema:     Joi.object().optional(),
}).required();

function validateGenerateRequest(payload) {
  return generateRequestSchema.validate(payload, { abortEarly: false, allowUnknown: false });
}

function validateSchemaUpload(payload) {
  return schemaUploadSchema.validate(payload, { abortEarly: false });
}

function validateRequirementsAnalysis(payload) {
  return requirementsAnalysisSchema.validate(payload, { abortEarly: false });
}

function validatePrivacyScan(payload) {
  return privacyScanSchema.validate(payload, { abortEarly: false });
}

function validateProfiling(payload) {
  return profilingSchema.validate(payload, { abortEarly: false });
}

module.exports = {
  validateGenerateRequest,
  validateSchemaUpload,
  validateRequirementsAnalysis,
  validatePrivacyScan,
  validateProfiling,
};
