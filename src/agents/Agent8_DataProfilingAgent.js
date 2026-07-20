'use strict';

const { faker } = require('@faker-js/faker');
const logger = require('../utils/logger');

/**
 * Agent 8 – Data Profiling Agent
 *
 * Responsibility: Analyse a sample source dataset (or infer realistic statistics
 * for a given domain when no sample is provided) to understand data patterns,
 * distributions, null rates, duplicate rates, and anomalies.
 *
 * The profile is used by downstream agents to generate statistically
 * representative synthetic data.
 *
 * Outputs:
 *   - fieldProfiles[]  : per-field statistics and patterns
 *   - dataQualityScore : 0–100 quality rating of the sample data
 *   - anomalies[]      : detected outliers, format issues, referential breaks
 *   - distributions{}  : value distributions for categorical fields
 *   - recommendations[]: profiling-driven generation recommendations
 */
class Agent8_DataProfilingAgent {
  constructor(llmProvider) {
    this.llm = llmProvider;
    this.name = 'Agent8_DataProfilingAgent';
  }

  /**
   * @param {object}  input
   * @param {Array}   [input.sampleData]        - Rows from a source dataset
   * @param {object}  [input.normalizedSchema]  - Schema from Agent 1
   * @param {string}  input.domain
   * @returns {Promise<object>}
   */
  async profile(input) {
    const startTime = Date.now();
    logger.info(`[${this.name}] Starting data profiling`);

    const { sampleData = [], normalizedSchema = {}, domain = 'generic' } = input;

    try {
      // Run statistical profiling locally (no LLM needed for deterministic stats)
      const fieldProfiles = sampleData.length > 0
        ? this._profileFromSample(sampleData)
        : this._inferProfileFromSchema(normalizedSchema, domain);

      const anomalies = this._detectAnomalies(sampleData, normalizedSchema);
      const distributions = this._computeDistributions(sampleData);
      const dataQualityScore = this._computeQualityScore(fieldProfiles, anomalies);
      const recommendations = this._buildRecommendations(fieldProfiles, anomalies, domain);

      const result = {
        sampleSize: sampleData.length,
        domain,
        fieldProfiles,
        dataQualityScore,
        anomalies,
        distributions,
        recommendations,
        profilingTimestamp: new Date().toISOString(),
        _agentMeta: { agent: this.name, durationMs: Date.now() - startTime },
      };

      logger.info(`[${this.name}] Profiling complete – quality score: ${dataQualityScore}/100`);
      return result;
    } catch (err) {
      logger.error(`[${this.name}] Error: ${err.message}`);
      throw err;
    }
  }

  // ──────────────────────────────────────────────────────────────────────────
  // Core profiling logic
  // ──────────────────────────────────────────────────────────────────────────

  _profileFromSample(rows) {
    if (!rows || rows.length === 0) return [];
    const fields = Object.keys(rows[0]);
    return fields.map((field) => {
      const values = rows.map((r) => r[field]);
      const nonNull = values.filter((v) => v !== null && v !== undefined && v !== '');
      const nullCount = values.length - nonNull.length;
      const uniqueValues = new Set(nonNull.map(String));
      const numericValues = nonNull.map(Number).filter((v) => !isNaN(v));

      const profile = {
        field,
        totalCount: values.length,
        nullCount,
        nullRate: +(nullCount / values.length).toFixed(3),
        uniqueCount: uniqueValues.size,
        uniquenessRate: +(uniqueValues.size / values.length).toFixed(3),
        duplicateCount: values.length - uniqueValues.size,
        inferredType: this._inferType(nonNull),
      };

      if (numericValues.length > 0) {
        const sorted = [...numericValues].sort((a, b) => a - b);
        profile.min = sorted[0];
        profile.max = sorted[sorted.length - 1];
        profile.mean = +(numericValues.reduce((s, v) => s + v, 0) / numericValues.length).toFixed(2);
        profile.median = sorted[Math.floor(sorted.length / 2)];
        const variance = numericValues.reduce((s, v) => s + (v - profile.mean) ** 2, 0) / numericValues.length;
        profile.stdDev = +Math.sqrt(variance).toFixed(2);
      }

      if (profile.inferredType === 'string') {
        const lengths = nonNull.map((v) => String(v).length);
        profile.minLength = Math.min(...lengths);
        profile.maxLength = Math.max(...lengths);
        profile.avgLength = +(lengths.reduce((s, v) => s + v, 0) / lengths.length).toFixed(1);
        profile.topValues = [...uniqueValues].slice(0, 5);
      }

      return profile;
    });
  }

  _inferProfileFromSchema(schema, domain) {
    const tables = schema.tables || [];
    const profiles = [];
    for (const table of tables) {
      for (const col of (table.columns || [])) {
        profiles.push({
          field: `${table.name}.${col.name}`,
          totalCount: 0,
          nullCount: 0,
          nullRate: col.nullable ? 0.15 : 0,
          uniqueCount: 0,
          uniquenessRate: col.unique ? 1.0 : 0.9,
          duplicateCount: 0,
          inferredType: this._typeFromColumn(col.type),
          inferred: true,
          notes: `Inferred from schema – no sample data provided`,
          ...this._domainDefaults(col.name, domain),
        });
      }
    }
    return profiles.length > 0 ? profiles : this._genericFallbackProfiles(domain);
  }

  _typeFromColumn(colType = '') {
    const t = colType.toLowerCase();
    if (t.includes('int') || t.includes('decimal') || t.includes('float') || t.includes('numeric')) return 'number';
    if (t.includes('bool')) return 'boolean';
    if (t.includes('date') || t.includes('timestamp')) return 'date';
    return 'string';
  }

  _inferType(values) {
    if (values.length === 0) return 'unknown';
    const sample = values.slice(0, 20);
    if (sample.every((v) => !isNaN(Number(v)))) return 'number';
    if (sample.every((v) => typeof v === 'boolean' || v === 'true' || v === 'false')) return 'boolean';
    if (sample.every((v) => /\d{4}-\d{2}-\d{2}/.test(String(v)))) return 'date';
    if (sample.every((v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v)))) return 'email';
    if (sample.every((v) => /^\+?[\d\s\-()]{7,15}$/.test(String(v)))) return 'phone';
    return 'string';
  }

  _domainDefaults(fieldName, domain) {
    const name = fieldName.toLowerCase();
    const defaults = {};
    if (name.includes('email')) { defaults.pattern = 'email'; defaults.sampleValues = ['user@example.com', 'admin@corp.com']; }
    else if (name.includes('phone')) { defaults.pattern = 'phone'; }
    else if (name.includes('amount') || name.includes('price') || name.includes('balance')) {
      defaults.min = 0; defaults.max = domain === 'banking' ? 1000000 : 10000; defaults.mean = domain === 'banking' ? 25000 : 500;
    } else if (name.includes('status')) {
      const statusSets = { banking: ['ACTIVE', 'DORMANT', 'CLOSED'], healthcare: ['SCHEDULED', 'COMPLETED', 'CANCELLED'], ecommerce: ['pending', 'processing', 'shipped', 'delivered', 'cancelled'] };
      defaults.enumValues = statusSets[domain] || ['active', 'inactive'];
    }
    return defaults;
  }

  _genericFallbackProfiles(domain) {
    return [
      { field: 'id', totalCount: 100, nullCount: 0, nullRate: 0, uniqueCount: 100, uniquenessRate: 1.0, duplicateCount: 0, inferredType: 'string', notes: 'UUID primary key' },
      { field: 'name', totalCount: 100, nullCount: 2, nullRate: 0.02, uniqueCount: 98, uniquenessRate: 0.98, duplicateCount: 2, inferredType: 'string', minLength: 2, maxLength: 80, avgLength: 22 },
      { field: 'email', totalCount: 100, nullCount: 0, nullRate: 0, uniqueCount: 100, uniquenessRate: 1.0, duplicateCount: 0, inferredType: 'email', pattern: 'email' },
      { field: 'amount', totalCount: 100, nullCount: 5, nullRate: 0.05, uniqueCount: 95, uniquenessRate: 0.95, duplicateCount: 5, inferredType: 'number', min: 0.01, max: 9999.99, mean: 500, stdDev: 320 },
      { field: 'createdAt', totalCount: 100, nullCount: 0, nullRate: 0, uniqueCount: 100, uniquenessRate: 1.0, duplicateCount: 0, inferredType: 'date' },
      { field: 'status', totalCount: 100, nullCount: 0, nullRate: 0, uniqueCount: 3, uniquenessRate: 0.03, duplicateCount: 97, inferredType: 'string', enumValues: ['active', 'inactive', 'pending'], topValues: ['active', 'inactive', 'pending'] },
    ];
  }

  _detectAnomalies(rows, schema) {
    const anomalies = [];
    if (!rows || rows.length === 0) {
      anomalies.push({ type: 'no_sample_data', severity: 'info', message: 'No sample data provided – profile inferred from schema', recommendation: 'Provide a sample dataset for accurate profiling' });
      return anomalies;
    }

    const fields = Object.keys(rows[0] || {});
    for (const field of fields) {
      const values = rows.map((r) => r[field]);
      const nonNull = values.filter((v) => v !== null && v !== undefined && v !== '');
      const nullRate = (values.length - nonNull.length) / values.length;

      if (nullRate > 0.5) {
        anomalies.push({ type: 'high_null_rate', field, severity: 'warning', nullRate: +nullRate.toFixed(2), message: `Field "${field}" has ${Math.round(nullRate * 100)}% nulls`, recommendation: `Investigate if "${field}" is truly optional or data quality issue` });
      }

      const uniqueValues = new Set(nonNull.map(String));
      const dupRate = 1 - (uniqueValues.size / values.length);
      if (dupRate > 0.8 && values.length > 10) {
        anomalies.push({ type: 'high_duplicate_rate', field, severity: 'warning', duplicateRate: +dupRate.toFixed(2), message: `Field "${field}" has ${Math.round(dupRate * 100)}% duplicates`, recommendation: `Check if "${field}" should be a foreign key or enum` });
      }

      // Numeric outlier detection (simple IQR)
      const nums = nonNull.map(Number).filter((v) => !isNaN(v));
      if (nums.length > 10) {
        const sorted = [...nums].sort((a, b) => a - b);
        const q1 = sorted[Math.floor(sorted.length * 0.25)];
        const q3 = sorted[Math.floor(sorted.length * 0.75)];
        const iqr = q3 - q1;
        const outliers = nums.filter((v) => v < q1 - 1.5 * iqr || v > q3 + 1.5 * iqr);
        if (outliers.length > 0) {
          anomalies.push({ type: 'numeric_outliers', field, severity: 'info', outlierCount: outliers.length, outlierSamples: outliers.slice(0, 3), message: `${outliers.length} numeric outliers detected in "${field}"`, recommendation: 'Include outlier values in boundary test scenarios' });
        }
      }
    }

    return anomalies;
  }

  _computeDistributions(rows) {
    if (!rows || rows.length === 0) return {};
    const fields = Object.keys(rows[0] || {});
    const dist = {};
    for (const field of fields) {
      const values = rows.map((r) => r[field]).filter((v) => v !== null && v !== undefined);
      const freq = {};
      for (const v of values) freq[String(v)] = (freq[String(v)] || 0) + 1;
      const sorted = Object.entries(freq).sort((a, b) => b[1] - a[1]);
      if (sorted.length <= 20) { // Only store distribution for low-cardinality fields
        dist[field] = Object.fromEntries(sorted);
      }
    }
    return dist;
  }

  _computeQualityScore(fieldProfiles, anomalies) {
    let score = 100;
    for (const fp of fieldProfiles) {
      score -= fp.nullRate * 30;
      if (fp.uniquenessRate < 0.5 && fp.inferredType !== 'boolean') score -= 5;
    }
    for (const a of anomalies) {
      if (a.severity === 'warning') score -= 8;
      if (a.severity === 'error') score -= 15;
    }
    return Math.max(0, Math.min(100, Math.round(score)));
  }

  _buildRecommendations(fieldProfiles, anomalies, domain) {
    const recs = [];
    for (const fp of fieldProfiles) {
      if (fp.nullRate > 0.3) recs.push({ priority: 'high', field: fp.field, recommendation: `Generate ${Math.round(fp.nullRate * 100)}% null values for "${fp.field}" to match source distribution` });
      if (fp.enumValues) recs.push({ priority: 'medium', field: fp.field, recommendation: `Use enum distribution ${JSON.stringify(fp.enumValues)} for "${fp.field}" synthetic generation` });
      if (fp.min !== undefined) recs.push({ priority: 'medium', field: fp.field, recommendation: `Constrain "${fp.field}" to range [${fp.min}, ${fp.max}] with mean ${fp.mean} ± ${fp.stdDev}` });
    }
    recs.push({ priority: 'low', field: '*', recommendation: 'Run privacy scan on all fields before sharing data with test environments' });
    if (domain === 'banking' || domain === 'healthcare') {
      recs.push({ priority: 'critical', field: '*', recommendation: `Domain "${domain}" likely contains PII/PHI – ensure Privacy & Compliance Agent is applied before output` });
    }
    return recs;
  }
}

module.exports = Agent8_DataProfilingAgent;
