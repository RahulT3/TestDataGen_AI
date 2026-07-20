# TestDataGen AI
### Multi-Agent Intelligent Test Data Generation Platform
**UI · API · ETL · Database Testing**

---

## Architecture

```
┌────────────────────────────────────────────────────────────────────┐
│                        REST API  (port 4000)                       │
└──────────────────────────┬─────────────────────────────────────────┘
                           │
               ┌───────────▼───────────┐
               │  TestDataOrchestrator │
               └───────────┬───────────┘
                           │
            ┌──────────────▼──────────────┐
            │  Agent 1: Schema Analyzer   │  ← Stage 1
            └──────────────┬──────────────┘
                           │ normalizedSchema
            ┌──────────────▼──────────────────────────────────┐
            │              Stage 2: Parallel Agents            │
            │  ┌──────────────────┐  ┌──────────────────────┐ │
            │  │ Agent 2: UI Data │  │ Agent 3: API Data    │ │
            │  └──────────────────┘  └──────────────────────┘ │
            │  ┌──────────────────────────────────────────┐    │
            │  │  Agent 4: ETL + Database Data            │    │
            │  └──────────────────────────────────────────┘    │
            └──────────────────────────────────────────────────┘
                           │ all generatedData
            ┌──────────────▼──────────────┐
            │  Agent 5: Data Validator    │  ← Stage 3
            └──────────────┬──────────────┘
                           │
                    ┌──────▼──────┐
                    │ Final Report│
                    │ JSON / CSV  │
                    │ SQL / XML   │
                    └─────────────┘
```

---

## Project Structure

```
TestDataGen_AI/
├── src/
│   ├── agents/
│   │   ├── Agent1_SchemaAnalyzer.js       ← Schema parsing & normalization
│   │   ├── Agent2_UIDataGenerator.js      ← Form / UI test data
│   │   ├── Agent3_APIDataGenerator.js     ← REST API test scenarios
│   │   ├── Agent4_ETLDatabaseGenerator.js ← ETL pipelines & DB seeding
│   │   └── Agent5_DataValidator.js        ← Quality validation & scoring
│   ├── orchestrator/
│   │   └── TestDataOrchestrator.js        ← Multi-agent coordinator
│   ├── llm/
│   │   ├── LLMProvider.js                 ← Base provider interface
│   │   ├── LLMFactory.js                  ← Provider factory
│   │   ├── OpenAIProvider.js              ← GPT-4o integration
│   │   └── MockProvider.js               ← Offline / CI provider
│   ├── api/
│   │   ├── server.js                      ← Express server
│   │   └── routes.js                      ← API route handlers
│   ├── utils/
│   │   ├── logger.js                      ← Winston logger
│   │   ├── validator.js                   ← Joi request validation
│   │   └── fileHandler.js                ← File I/O & format converters
│   └── config/
│       └── config.js                      ← Centralised configuration
├── tests/
│   ├── agents/
│   │   └── agents.spec.js                 ← Jest unit tests (all 5 agents)
│   ├── integration/
│   │   └── orchestrator.spec.js           ← Jest integration tests
│   └── playwright/
│       └── api.spec.js                    ← Playwright API e2e tests
├── data/
│   ├── schemas/                           ← Custom schema storage
│   ├── output/                            ← Generated data output
│   │   ├── ui/
│   │   ├── api/
│   │   ├── etl/
│   │   └── database/
│   └── samples/                           ← Sample input schemas
├── logs/                                  ← Application logs
├── reports/                               ← Test reports
├── .env.example                           ← Environment variable template
├── package.json
├── playwright.config.js
└── README.md
```

---

## Quick Start

```bash
# 1. Go to project folder
cd TestDataGen_AI

# 2. Install dependencies
npm install

# 3. Configure environment
cp .env.example .env
# Edit .env → set LLM_PROVIDER=mock (default) or openai with your key

# 4. Start the API server
npm start
# → http://localhost:4000

# 5. Run unit + integration tests
npm test

# 6. Run Playwright API tests
npm run test:playwright
```

---

## API Reference

### `GET /api/health`
Health check.
```json
{ "status": "ok", "service": "TestDataGen AI", "version": "1.0.0" }
```

### `GET /api/domains`
List supported domains, test types, and output formats.

### `POST /api/generate`
Run the full multi-agent pipeline.

**Request body:**
```json
{
  "testType": "all",
  "domain": "ecommerce",
  "recordCount": 50,
  "outputFormat": "json",
  "includeEdgeCases": true,
  "includeNegativeData": true,
  "constraints": {
    "uniqueFields": ["email"],
    "nullableFields": ["phone"]
  }
}
```

| Field | Type | Required | Values |
|-------|------|----------|--------|
| `testType` | string | ✅ | `ui` `api` `etl` `database` `all` |
| `domain` | string | | `ecommerce` `healthcare` `finance` `hr` `education` `generic` |
| `recordCount` | integer | | 1 – 10 000 (default: 10) |
| `outputFormat` | string | | `json` `csv` `sql` `xml` `excel` |
| `includeEdgeCases` | boolean | | default: true |
| `includeNegativeData` | boolean | | default: false |

**Response:**
```json
{
  "success": true,
  "runId": "RUN_1717700000000",
  "schema": { "schemaName": "Ecommerce", "tables": [...] },
  "generatedData": {
    "ui":  { "records": [...], "edgeCases": [...] },
    "api": { "scenarios": [...], "negativeScenarios": [...] },
    "etl": { "etlData": {...}, "databaseData": {...} }
  },
  "validationReport": {
    "validationResult": "PASSED",
    "score": 95,
    "statistics": { "totalRecords": 50, "nullCount": 0 }
  },
  "summary": {
    "totalRecordsGenerated": 50,
    "agentsExecuted": ["Agent1_SchemaAnalyzer", ...],
    "validationScore": 95,
    "durationMs": 312
  }
}
```

### `POST /api/generate/quick`
Lightweight single-type generation.
```json
{ "testType": "ui", "domain": "healthcare", "recordCount": 10 }
```

### `POST /api/schema`
Save a custom schema.
```json
{ "name": "my_schema", "type": "json", "content": { "tables": [...] } }
```

### `GET /api/schema/:name`
Retrieve a saved schema.

---

## Agent Details

| Agent | Purpose | Outputs |
|-------|---------|---------|
| **Agent 1** – Schema Analyzer | Parse & normalize any schema | Normalized schema object |
| **Agent 2** – UI Data Generator | Form/field test data | Records, edge cases, boundary values, negative data |
| **Agent 3** – API Data Generator | REST API test scenarios | Request/response pairs, auth scenarios, contract tests |
| **Agent 4** – ETL & DB Generator | Pipeline + database data | Source/target data, INSERT scripts, transformation rules, DQ checks |
| **Agent 5** – Data Validator | Quality scoring | Score 0–100, issues, coverage report, suggestions |

---

## LLM Providers

| Provider | When to use | Setup |
|----------|-------------|-------|
| `mock` (default) | CI, offline, development | No key needed |
| `openai` | Richer, more realistic data | `OPENAI_API_KEY=sk-…` in `.env` |

---

## Test Coverage

```bash
# Unit tests (all 5 agents)
npm run test:agents

# Integration tests (full pipeline)
npm run test:integration

# Playwright end-to-end API tests
npm run test:playwright

# Everything
npm run test:all
```

---

## Output Formats

| Format | Extension | Notes |
|--------|-----------|-------|
| JSON | `.json` | Pretty-printed, default |
| CSV | `.csv` | Flat table export |
| SQL | `.sql` | INSERT statements ready for DB seeding |
| XML | `.xml` | Basic tagged record output |
| Excel | `.xlsx` | Via ExcelJS (future) |

---

## Configuration

All settings are in `.env` (copy from `.env.example`):

```env
LLM_PROVIDER=mock          # mock | openai
OPENAI_API_KEY=sk-...
PORT=4000
DEFAULT_RECORD_COUNT=10
MAX_RECORD_COUNT=10000
```

---

Made with ❤️ — TestDataGen AI v1.0.0
