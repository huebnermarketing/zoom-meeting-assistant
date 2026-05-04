/**
 * TavilySearch — Web search fallback via Tavily AI Search API
 *
 * Used when:
 *   - The PDF vector store returns no relevant chunks (max rerank score < threshold)
 *   - OR no PDF/text knowledge is loaded
 *   - AND the user has enabled webSearchEnabled in settings
 *
 * Uses Tavily's REST API directly — no extra npm package needed.
 * Endpoint: POST https://api.tavily.com/search
 */

const TAVILY_API_URL = 'https://api.tavily.com/search';

// Minimum relevance score (out of 10 from reranker) for the PDF to be considered
// useful. Below this → web search kicks in.
export const WEB_SEARCH_SCORE_THRESHOLD = 4;

export interface TavilyResult {
  title: string;
  url: string;
  content: string;
  score: number;
}

export interface TavilySearchResponse {
  answer?: string;       // AI-generated answer from Tavily
  results: TavilyResult[];
  query: string;
}

export class TavilySearch {
  private apiKey: string;

  constructor(apiKey: string) {
    this.apiKey = apiKey;
  }

  /**
   * Search the web for a query.
   * Returns Tavily's answer + top results for the LLM to use as context.
   */
  async search(query: string): Promise<TavilySearchResponse> {
    console.log(`[Tavily] Searching web: "${query.slice(0, 100)}..."`);

    const body = {
      api_key: this.apiKey,
      query,
      search_depth: 'basic',     // 'basic' is faster; 'advanced' is more thorough
      include_answer: true,       // Get Tavily's pre-synthesized answer
      include_raw_content: false,
      max_results: 5,
    };

    const res = await fetch(TAVILY_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000), // 10s timeout
    });

    if (!res.ok) {
      const text = await res.text().catch(() => res.statusText);
      throw new Error(`Tavily API error ${res.status}: ${text}`);
    }

    const data = await res.json() as TavilySearchResponse;
    console.log(`[Tavily] Got ${data.results?.length ?? 0} results. Answer: ${data.answer ? 'yes' : 'no'}`);
    return data;
  }

  /**
   * Format Tavily results as a context string for the LLM.
   */
  static formatContext(response: TavilySearchResponse): string {
    const parts: string[] = [];

    if (response.answer) {
      parts.push(`[Web Summary]: ${response.answer}`);
    }

    const topResults = (response.results ?? []).slice(0, 3);
    for (const r of topResults) {
      parts.push(`[Source: ${r.title}]\n${r.content}`);
    }

    return parts.join('\n\n');
  }
}
