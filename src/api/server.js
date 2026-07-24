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
['ui', 'api', 'etl', 'database', 'integration'].forEach((t) => {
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

// ── Static assets (UI templates) ───────────────────────────────────────────
const templatesDir = path.join(__dirname, '../templates');
app.use('/ui/static', express.static(templatesDir));

// ── UI Dashboard ───────────────────────────────────────────────────────────
app.get('/ui', (req, res) => {
  res.sendFile(path.join(templatesDir, 'index.html'));
});

// ── Routes ─────────────────────────────────────────────────────────────────
app.use('/api', routes);

// Root – redirect browsers to UI, JSON clients get service info
app.get('/', (req, res) => {
  const wantHtml = req.headers.accept && req.headers.accept.includes('text/html');
  if (wantHtml) return res.redirect('/ui');
  res.json({
    name: 'TestDataGen AI',
    description: 'Multi-Agent Intelligent Test Data Generation Platform',
    version: '2.0.0',
    ui: 'http://localhost:' + config.server.port + '/ui',
    endpoints: {
      ui:           'GET  /ui',
      health:       'GET  /api/health',
      generate:     'POST /api/generate',
      quickGenerate:'POST /api/generate/quick',
      convert:      'POST /api/convert',
      agents:       'GET  /api/agents',
      formats:      'GET  /api/formats',
      domains:      'GET  /api/domains',
      saveSchema:   'POST /api/schema',
      getSchema:    'GET  /api/schema/:name',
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
