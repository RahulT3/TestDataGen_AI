'use strict';

const fs   = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const logger = require('./logger');
const config = require('../config/config');
const { convert, FORMAT_METADATA } = require('./formatConverter');

/**
 * Ensure a directory exists; create it if it doesn't.
 */
function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

/**
 * Write generated data to file in the requested output format.
 * Delegates all format conversion to formatConverter.js.
 *
 * Supported formats: json, csv, tsv, sql, xml, excel, parquet, avro
 *
 * Returns the absolute file path of the saved artifact.
 */
async function saveGeneratedData(data, { testType, outputFormat = 'json', label }) {
  const fmt  = outputFormat.toLowerCase();
  const meta = FORMAT_METADATA[fmt] || FORMAT_METADATA.json;

  const dir  = path.resolve(config.paths.outputBase, testType);
  ensureDir(dir);

  const filename = `${label || testType}_${Date.now()}_${uuidv4().slice(0, 8)}${meta.ext}`;
  const filePath = path.join(dir, filename);

  const { content, binary } = await convert(data, fmt);

  if (binary) {
    fs.writeFileSync(filePath, content);          // Buffer → binary file
  } else {
    fs.writeFileSync(filePath, content, 'utf8');  // string → text file
  }

  logger.info(`Saved generated data [${fmt}] → ${filePath}`);
  return filePath;
}

/**
 * Read a JSON schema file from the schemas directory.
 */
function readSchema(schemaName) {
  const schemaPath = path.resolve(config.paths.schemas, `${schemaName}.json`);
  if (!fs.existsSync(schemaPath)) {
    throw new Error(`Schema not found: ${schemaName}`);
  }
  return JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
}

/**
 * Save a schema definition to the schemas directory.
 */
function saveSchema(schemaName, schemaDef) {
  const dir = path.resolve(config.paths.schemas);
  ensureDir(dir);
  const schemaPath = path.join(dir, `${schemaName}.json`);
  fs.writeFileSync(schemaPath, JSON.stringify(schemaDef, null, 2), 'utf8');
  logger.info(`Saved schema → ${schemaPath}`);
  return schemaPath;
}

// ── Legacy helpers (kept for backward-compat with existing tests) ─────────────

function jsonToCSV(data) {
  const { toCSV } = require('./formatConverter');
  return toCSV(data);
}

function jsonToXML(data) {
  const { toXML } = require('./formatConverter');
  return toXML(data);
}

module.exports = { ensureDir, saveGeneratedData, readSchema, saveSchema, jsonToCSV, jsonToXML };
