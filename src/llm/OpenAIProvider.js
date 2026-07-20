'use strict';

const OpenAI = require('openai');
const LLMProvider = require('./LLMProvider');
const config = require('../config/config');
const logger = require('../utils/logger');

class OpenAIProvider extends LLMProvider {
  constructor() {
    super('openai');
    this.client = new OpenAI({ apiKey: config.llm.openai.apiKey });
    this.model = config.llm.openai.model;
    this.maxTokens = config.llm.openai.maxTokens;
    this.temperature = config.llm.openai.temperature;
  }

  async generateCompletion(prompt, options = {}) {
    const model = options.model || this.model;
    const maxTokens = options.maxTokens || this.maxTokens;
    const temperature = options.temperature !== undefined ? options.temperature : this.temperature;

    logger.debug(`[OpenAIProvider] Calling model=${model}, tokens=${maxTokens}`);

    const response = await this.client.chat.completions.create({
      model,
      messages: [
        {
          role: 'system',
          content:
            'You are an expert test data engineer. You generate realistic, structured test data in JSON format. Always respond with valid JSON only, no markdown fences unless explicitly asked.',
        },
        { role: 'user', content: prompt },
      ],
      max_tokens: maxTokens,
      temperature,
    });

    const content = response.choices[0]?.message?.content || '';
    logger.debug(`[OpenAIProvider] Received ${content.length} chars`);
    return content;
  }
}

module.exports = OpenAIProvider;
