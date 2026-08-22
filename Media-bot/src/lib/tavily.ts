export interface TavilyResult {
  title: string;
  url: string;
  content: string;
  score: number;
  published_date?: string;
}

export interface TavilySearchResponse {
  answer: string | null;
  results: TavilyResult[];
}

export async function tavilySearch(
  query: string,
  opts: { maxResults?: number; searchDepth?: "basic" | "advanced"; topic?: "general" | "news"; days?: number } = {}
): Promise<TavilySearchResponse> {
  const apiKey = process.env.TAVILY_API_KEY;
  if (!apiKey) throw new Error("TAVILY_API_KEY is not set");

  const res = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      api_key: apiKey,
      query,
      topic: opts.topic ?? "news",
      search_depth: opts.searchDepth ?? "basic",
      include_answer: true,
      max_results: opts.maxResults ?? 5,
      ...(opts.days ? { days: opts.days } : {}),
    }),
  });

  if (!res.ok) {
    throw new Error(`Tavily search failed (${res.status}): ${await res.text()}`);
  }

  const data = (await res.json()) as {
    answer: string | null;
    results: TavilyResult[];
  };

  return { answer: data.answer, results: data.results };
}
