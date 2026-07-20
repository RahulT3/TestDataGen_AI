'use strict';

/**
 * Base LLM Provider interface.
 * All concrete providers must extend this class.
 */
class LLMProvider {
  constructor(name) {
    this.name = name;
  }

  getProviderName() {
    return this.name;
  }

  /**
   * Generate a completion from the LLM.
   * @param {string} prompt
   * @param {object} options
   * @returns {Promise<string>}
   */
  // eslint-disable-next-line no-unused-vars
  async generateCompletion(prompt, options = {}) {
    throw new Error(`generateCompletion() not implemented in ${this.name}`);
  }

  /**
   * Parse a JSON response from LLM output, stripping markdown fences if present.
   * @param {string} response
   * @returns {object}
   */
  parseJSON(response) {
    let clean = response.trim();
    // Strip markdown code fences
    clean = clean.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
    try {
      return JSON.parse(clean);
    } catch {
      // Attempt to extract first JSON block
      const match = clean.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
      if (match) {
        return JSON.parse(match[0]);
      }
      throw new Error(`LLM response is not valid JSON: ${clean.slice(0, 200)}`);
    }
  }
}

module.exports = LLMProvider;
