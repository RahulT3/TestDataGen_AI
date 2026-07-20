'use strict';

const config = require('../config/config');
const logger = require('../utils/logger');

/**
 * Factory that returns the configured LLM provider instance.
 */
function createLLMProvider(providerName) {
  const name = providerName || config.llm.provider;
  logger.info(`[LLMFactory] Creating provider: ${name}`);

  switch (name) {
    case 'openai': {
      const OpenAIProvider = require('./OpenAIProvider');
      return new OpenAIProvider();
    }
    case 'mock':
    default: {
      const MockProvider = require('./MockProvider');
      return new MockProvider();
    }
  }
}

module.exports = { createLLMProvider };
