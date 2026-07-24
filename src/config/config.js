'use strict';

require('dotenv').config();

const config = {
  // LLM Provider
  llm: {
    provider: process.env.LLM_PROVIDER || 'mock',
    openai: {
      apiKey: process.env.OPENAI_API_KEY || '',
      model: process.env.OPENAI_MODEL || 'gpt-4o',
      maxTokens: parseInt(process.env.OPENAI_MAX_TOKENS || '4096', 10),
      temperature: parseFloat(process.env.OPENAI_TEMPERATURE || '0.7'),
    },
    mock: {
      enabled: process.env.LLM_PROVIDER === 'mock' || !process.env.OPENAI_API_KEY,
    },
  },

  // API Server
  server: {
    port: parseInt(process.env.PORT || '4000', 10),
    env: process.env.NODE_ENV || 'development',
    corsOrigins: process.env.CORS_ORIGINS ? process.env.CORS_ORIGINS.split(',') : ['*'],
  },

  // Data Generation Settings
  datagen: {
    defaultRecordCount: parseInt(process.env.DEFAULT_RECORD_COUNT || '10', 10),
    maxRecordCount: parseInt(process.env.MAX_RECORD_COUNT || '10000', 10),
    supportedFormats: ['json', 'csv', 'tsv', 'sql', 'xml', 'excel', 'parquet', 'avro'],
    // Expanded domain list to cover all problem-statement sectors
    supportedDomains: [
      'banking',
      'healthcare',
      'finance',
      'insurance',
      'retail',
      'ecommerce',
      'telecom',
      'manufacturing',
      'hr',
      'education',
      'generic',
      'eventhub',
      'registration',
      'eventhub_login',
      'login',
    ],
    // All test types including integration
    supportedTestTypes: ['ui', 'api', 'etl', 'database', 'integration', 'all'],
    // Regulation options for Privacy Agent
    supportedRegulations: ['GDPR', 'HIPAA', 'PCI_DSS', 'CCPA', 'SOX'],
  },

  // File paths
  paths: {
    outputBase: process.env.OUTPUT_DIR || './data/output',
    schemas: process.env.SCHEMA_DIR || './data/schemas',
    samples: process.env.SAMPLES_DIR || './data/samples',
    logs: process.env.LOG_DIR || './logs',
    reports: process.env.REPORTS_DIR || './reports',
  },

  // Logging
  logging: {
    level: process.env.LOG_LEVEL || 'info',
    console: process.env.LOG_CONSOLE !== 'false',
    file: process.env.LOG_FILE !== 'false',
  },

  // Database (optional – for direct DB seeding)
  database: {
    postgres: {
      host: process.env.PG_HOST || 'localhost',
      port: parseInt(process.env.PG_PORT || '5432', 10),
      database: process.env.PG_DATABASE || 'testdb',
      user: process.env.PG_USER || 'postgres',
      password: process.env.PG_PASSWORD || '',
    },
    mysql: {
      host: process.env.MYSQL_HOST || 'localhost',
      port: parseInt(process.env.MYSQL_PORT || '3306', 10),
      database: process.env.MYSQL_DATABASE || 'testdb',
      user: process.env.MYSQL_USER || 'root',
      password: process.env.MYSQL_PASSWORD || '',
    },
  },
};

module.exports = config;
