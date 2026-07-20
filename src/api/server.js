'use strict';

require('dotenv').config();

const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const path = require('path');

const routes = require('./routes');
const config = require('../config/config');
const logger = require('../utils/logger');
const { ensureDir } = require('../utils/fileHandler');

// ── Ensure output directories exist ───────────────────────────────────────
['ui', 'api', 'etl', 'database'].forEach((t) => {
  ensureDir(path.resolve(config.paths.outputBase, t));
});
ensureDir(path.resolve(config.paths.logs));
ensureDir(path.resolve(config.paths.reports));
ensureDir(path.resolve(config.paths.schemas));

// ── App setup ──────────────────────────────────────────────────────────────
const app = express();

app.use(cors({ origin: config.server.corsOrigins }));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// HTTP request logging
app.use(
  morgan('combined', {
    stream: { write: (msg) => logger.http(msg.trim()) },
    skip: (req) => req.url === '/api/health',
  })
);

// ── Routes ─────────────────────────────────────────────────────────────────
app.use('/api', routes);

// Root
app.get('/', (req, res) => {
  res.json({
    name: 'TestDataGen AI',
    description: 'Multi-Agent Intelligent Test Data Generation Platform',
    version: '1.0.0',
    endpoints: {
      health: 'GET /api/health',
      generate: 'POST /api/generate',
      quickGenerate: 'POST /api/generate/quick',
      saveSchema: 'POST /api/schema',
      getSchema: 'GET /api/schema/:name',
      domains: 'GET /api/domains',
    },
    docs: 'See README.md for full API documentation',
  });
});

// ── 404 handler ────────────────────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({ success: false, error: `Route not found: ${req.method} ${req.url}` });
});

// ── Global error handler ───────────────────────────────────────────────────
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, _next) => {
  logger.error(`[Server] Unhandled error: ${err.message}`, { stack: err.stack });
  res.status(500).json({ success: false, error: 'Internal server error', message: err.message });
});

// ── Start ──────────────────────────────────────────────────────────────────
if (require.main === module) {
  const port = config.server.port;
  app.listen(port, () => {
    logger.info(`TestDataGen AI server running on http://localhost:${port}`);
    logger.info(`LLM Provider: ${config.llm.provider}`);
    logger.info(`Environment: ${config.server.env}`);
  });
}

module.exports = app;
