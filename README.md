# TestDataGen AI
### Multi-Agent Intelligent Test Data Generation Platform
**UI · API · ETL · Database · Integration Testing**

> **200 automated tests green** · 11 AI agents · 8 output formats · 11 industry domains · GDPR / HIPAA / PCI-DSS compliance · works fully offline

---

## Quick Start

```bash
# 1. Enter the project folder
cd TestDataGen_AI

# 2. Install dependencies (already done if you cloned the repo)
npm install

# 3. Copy environment config (defaults work out-of-the-box)
cp .env.example .env

# 4. Start the API server
npm start
# Server running at → http://localhost:4000

# 5. Run all tests
npm run test:all
```

---

## The 11-Agent Pipeline

Every `POST /api/generate` request runs up to **11 specialized agents** in a structured 5-stage pipeline:

```
Stage 0 – Pre-Processing (parallel, only when inputs provided)
  Agent 6  Requirement Understanding  →  entities, scenario seeds
  Agent 8  Data Profiling             →  field stats, anomalies

Stage 1 – Schema Analysis
  Agent 1  Schema Analyzer            →  normalizedSchema

Stage 1.5 – Privacy & Rules (concurrent)
  Agent 9  Privacy & Compliance       →  PII report, masking strategy
  Agent 7  Business Rule Analysis     →  validation rules, scenario matrix

Stage 3 – Data Generation (all 4 in parallel)
  Agent 2  UI Data Generator          →  records, edge cases, XSS/SQLi payloads
  Agent 3  API Data Generator         →  CRUD, auth, contract, negative scenarios
  Agent 4  ETL & DB Generator         →  source/target ETL data, SQL INSERTs
  Agent 11 Integration Test Data      →  E2E workflows, Kafka events, rollbacks

Stage 4 – Quality & Coverage (concurrent)
  Agent 5  Data Validator             →  quality score 0–100, issue list
  Agent 10 Coverage Optimization      →  gap analysis, additional scenarios
```

---

## API Reference

### Health & Catalog

```
GET  /api/health          → service status, version, agent count
GET  /api/domains         → supported domains, testTypes, outputFormats, regulations
GET  /api/formats         → all 8 output formats with MIME type, extension, binary flag
GET  /api/agents          → all 11 agents with stage and role description
```

---

### Generate Test Data — `POST /api/generate`

Run the full 11-agent pipeline.

**Minimal request:**
```bash
curl -X POST http://localhost:4000/api/generate \
  -H "Content-Type: application/json" \
  -d '{ "testType": "all", "domain": "banking", "recordCount": 10 }'
```

**Full request body:**
```json
{
  "testType":           "all",
  "domain":             "banking",
  "recordCount":        25,
  "outputFormat":       "json",
  "requirements":       "As a customer I want to open a savings account. Balance >= 0. Age >= 18.",
  "regulations":        ["GDPR", "PCI_DSS"],
  "includeEdgeCases":   true,
  "includeNegativeData": true,
  "sampleData":         [{ "name": "Alice", "balance": 5000 }],
  "constraints": {
    "uniqueFields":  ["email", "accountNumber"],
    "nullableFields": ["middleName"],
    "ranges": { "balance": { "min": 0, "max": 10000000 } }
  }
}
```

| Field | Type | Required | Values / Notes |
|-------|------|:---:|---|
| `testType` | string | ✅ | `ui` `api` `etl` `database` `integration` `all` |
| `domain` | string | | `banking` `healthcare` `finance` `insurance` `retail` `ecommerce` `telecom` `manufacturing` `hr` `education` `generic` (default: `generic`) |
| `recordCount` | integer | | 1 – 10 000 (default: 10) |
| `outputFormat` | string | | `json` `csv` `tsv` `sql` `xml` `excel` `parquet` `avro` (default: `json`) |
| `requirements` | string | | Free-text user stories → feeds Agent 6 |
| `sampleData` | array | | Existing records → feeds Agent 8 profiling |
| `regulations` | array | | `GDPR` `HIPAA` `PCI_DSS` `CCPA` `SOX` |
| `includeEdgeCases` | boolean | | default: `true` |
| `includeNegativeData` | boolean | | default: `false` |
| `constraints` | object | | `uniqueFields`, `nullableFields`, `ranges`, `patterns`, `relations` |

**Response shape:**
```json
{
  "success": true,
  "runId": "RUN_1717700000000",
  "schema": { "schemaName": "Banking", "tables": [ ... ] },
  "requirementAnalysis": { "entities": [ ... ], "testScenarios": [ ... ] },
  "privacyReport": { "piiFieldsDetected": 3, "riskLevel": "HIGH", "complianceReport": { } },
  "businessRules": { "validationRules": [ ... ], "scenarioMatrix": [ ... ] },
  "generatedData": {
    "ui":          { "records": [ ... ], "edgeCases": [ ... ], "negativeCases": [ ... ] },
    "api":         { "scenarios": [ ... ], "authScenarios": [ ... ], "contractTests": [ ... ] },
    "etl":         { "etlData": { "sourceData": [ ... ] }, "databaseData": { "insertStatements": [ ... ] } },
    "integration": { "workflows": [ ... ], "mockServices": [ ... ], "rollbackScenarios": [ ... ] }
  },
  "validationReport": { "validationResult": "PASSED", "score": 97, "statistics": { } },
  "coverageReport":   { "coverageScore": 88, "gaps": [ ... ], "additionalScenarios": [ ... ] },
  "summary": {
    "agentsExecuted": [ "Agent1_SchemaAnalyzer", "Agent2_...", "..." ],
    "agentCount": 11,
    "validationScore": 97,
    "coverageScore": 88,
    "piiFieldsDetected": 3,
    "durationMs": 280
  }
}
```

---

### Quick Generate — `POST /api/generate/quick`

Lightweight, single-type call without the Stage 0 pre-processing.

```bash
curl -X POST http://localhost:4000/api/generate/quick \
  -H "Content-Type: application/json" \
  -d '{ "testType": "ui", "domain": "healthcare", "recordCount": 5 }'
```

---

### Convert Data to Any Format — `POST /api/convert`

Accept any JSON array and get it back as CSV, Parquet, Avro, Excel, etc.

```bash
curl -X POST http://localhost:4000/api/convert \
  -H "Content-Type: application/json" \
  -d '{
    "format": "parquet",
    "data": [
      { "id": 1, "name": "Alice", "balance": 5000.00, "active": true },
      { "id": 2, "name": "Bob",   "balance": 1200.50, "active": false }
    ]
  }' \
  --output my_data.parquet
```

| Format | Extension | Binary | MIME Type |
|--------|-----------|:------:|-----------|
| `json` | `.json` | No | `application/json` |
| `csv` | `.csv` | No | `text/csv` |
| `tsv` | `.tsv` | No | `text/tab-separated-values` |
| `sql` | `.sql` | No | `application/sql` |
| `xml` | `.xml` | No | `application/xml` |
| `excel` | `.xlsx` | **Yes** | `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` |
| `parquet` | `.parquet` | **Yes** | `application/vnd.apache.parquet` |
| `avro` | `.avro` | **Yes** | `application/vnd.apache.avro` |

Add `"inline": true` to get `Content-Disposition: inline` instead of a file download.

---

### Analyze Endpoints (individual agents)

**Requirements Analysis — Agent 6:**
```bash
curl -X POST http://localhost:4000/api/analyze/requirements \
  -H "Content-Type: application/json" \
  -d '{
    "requirements": "As a customer I want to open a savings account. Balance must be >= 0. Age >= 18.",
    "domain": "banking"
  }'
```

**Privacy Scan — Agent 9:**
```bash
curl -X POST http://localhost:4000/api/analyze/privacy \
  -H "Content-Type: application/json" \
  -d '{
    "domain": "healthcare",
    "regulations": ["HIPAA"],
    "records": [
      { "patient_id": "P001", "ssn": "123-45-6789", "email": "john@hospital.org", "dob": "1985-03-15" }
    ]
  }'
```

**Data Profiling — Agent 8:**
```bash
curl -X POST http://localhost:4000/api/analyze/profile \
  -H "Content-Type: application/json" \
  -d '{
    "domain": "finance",
    "sampleData": [
      { "amount": 100.5, "currency": "USD", "status": "ACTIVE" },
      { "amount": null,  "currency": "EUR", "status": "CLOSED" }
    ]
  }'
```

**Coverage Report:**
```bash
GET http://localhost:4000/api/coverage/RUN_1717700000000
```

---

### Schema Management

**Save a custom schema:**
```bash
curl -X POST http://localhost:4000/api/schema \
  -H "Content-Type: application/json" \
  -d '{
    "name": "my_banking_schema",
    "type": "json",
    "content": {
      "schemaName": "BankingDB",
      "tables": [
        {
          "name": "accounts",
          "columns": [
            { "name": "account_id",  "type": "integer",     "nullable": false, "primaryKey": true },
            { "name": "customer_id", "type": "varchar(30)", "nullable": false },
            { "name": "balance",     "type": "decimal",     "nullable": false },
            { "name": "status",      "type": "varchar(20)", "nullable": false }
          ],
          "foreignKeys": []
        }
      ]
    }
  }'
```

**Retrieve a saved schema:**
```bash
GET http://localhost:4000/api/schema/my_banking_schema
```

---

## Save Output to File

Add `?save=true` to any generate call to write the output to `data/output/`:

```bash
curl -X POST "http://localhost:4000/api/generate?save=true" \
  -H "Content-Type: application/json" \
  -d '{ "testType": "database", "domain": "healthcare", "recordCount": 50, "outputFormat": "parquet" }'
```

Files are written to `data/output/<testType>/<domain>_<testType>_<timestamp>.<ext>`.

---

## Running Tests

```bash
# Jest unit tests (agents 1–11) + integration tests
npm test

# Jest unit tests only
npm run test:agents

# Integration pipeline tests only
npm run test:integration

# Format converter unit tests only
npm run test:utils

# Playwright API end-to-end tests
npm run test:playwright

# Everything (Jest + Playwright)
npm run test:all
```

Current results: **144 Jest tests** + **56 Playwright tests** = **200 total, all green**.

---

## LLM Providers

| Provider | When to use | How to activate |
|----------|-------------|-----------------|
| `mock` (default) | CI, offline, development — no API key needed | `LLM_PROVIDER=mock` in `.env` |
| `openai` | Richer, domain-aware AI generation | `LLM_PROVIDER=openai` + `OPENAI_API_KEY=sk-…` |

The MockProvider returns realistic, domain-specific responses for all 11 agents — the platform works 100% offline.

---

## Configuration (`.env`)

```env
# LLM
LLM_PROVIDER=mock          # mock | openai
OPENAI_API_KEY=sk-...      # only needed when LLM_PROVIDER=openai
OPENAI_MODEL=gpt-4o

# Server
PORT=4000
NODE_ENV=development

# Data generation limits
DEFAULT_RECORD_COUNT=10
MAX_RECORD_COUNT=10000

# Paths
OUTPUT_DIR=./data/output
SCHEMA_DIR=./data/schemas
```

---

## Project Structure

```
TestDataGen_AI/
├── src/
│   ├── agents/
│   │   ├── Agent1_SchemaAnalyzer.js               ← Stage 1: parse & normalize schemas
│   │   ├── Agent2_UIDataGenerator.js              ← Stage 3: UI records, edge, boundary, security
│   │   ├── Agent3_APIDataGenerator.js             ← Stage 3: REST CRUD, auth, contract tests
│   │   ├── Agent4_ETLDatabaseGenerator.js         ← Stage 3: ETL source/target, SQL INSERTs
│   │   ├── Agent5_DataValidator.js                ← Stage 4: quality score, issue report
│   │   ├── Agent6_RequirementUnderstandingAgent.js ← Stage 0: user stories → entities
│   │   ├── Agent7_BusinessRuleAnalysisAgent.js    ← Stage 1.5: rules, scenario matrix
│   │   ├── Agent8_DataProfilingAgent.js           ← Stage 0: stats, nulls, outliers
│   │   ├── Agent9_PrivacyComplianceAgent.js       ← Stage 1.5: PII/PHI, GDPR/HIPAA/PCI
│   │   ├── Agent10_CoverageOptimizationAgent.js   ← Stage 4: gap analysis, recommendations
│   │   └── Agent11_IntegrationTestDataAgent.js    ← Stage 3: E2E workflows, Kafka, sagas
│   ├── orchestrator/
│   │   └── TestDataOrchestrator.js                ← 5-stage multi-agent coordinator
│   ├── llm/
│   │   ├── LLMProvider.js                         ← Base class with parseJSON()
│   │   ├── LLMFactory.js                          ← Provider factory (mock | openai)
│   │   ├── OpenAIProvider.js                      ← GPT-4o integration
│   │   └── MockProvider.js                        ← Offline / CI provider
│   ├── api/
│   │   ├── server.js                              ← Express server (port 4000)
│   │   └── routes.js                              ← All route handlers
│   └── utils/
│       ├── formatConverter.js                     ← 8-format converter (json/csv/tsv/sql/xml/excel/parquet/avro)
│       ├── fileHandler.js                         ← File I/O, delegates to formatConverter
│       ├── validator.js                           ← Joi request validation schemas
│       ├── logger.js                              ← Winston logger
│       └── config/config.js                      ← Centralised configuration
├── tests/
│   ├── agents/
│   │   ├── agents.spec.js                         ← 38 Jest tests: Agents 1–5
│   │   └── agents_new.spec.js                     ← 42 Jest tests: Agents 6–11
│   ├── integration/
│   │   └── orchestrator.spec.js                   ← 7 Jest tests: full pipeline
│   ├── utils/
│   │   └── formatConverter.spec.js                ← 64 Jest tests: all 8 formats
│   └── playwright/
│       ├── api.spec.js                            ← 16 Playwright smoke tests
│       ├── api_advanced.spec.js                   ← 18 Playwright tests: new endpoints
│       └── api_formats.spec.js                    ← 22 Playwright tests: formats + /api/convert
├── data/
│   ├── schemas/                                   ← Saved custom schemas
│   ├── samples/
│   │   ├── ecommerce_schema.json
│   │   └── healthcare_schema.json
│   └── output/                                    ← Generated data artifacts
├── ARCHITECTURE.md                                ← Full hackathon docs (sections A–R)
├── .env.example
├── package.json
└── playwright.config.js
```

---

Made with IBM Bob — TestDataGen AI v2.0.0
