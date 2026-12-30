export function extractAccountId(token: string): string | undefined;
type Hit = {
  url: string;
  title: string;
  snippet?: string;
  content?: string;
  error?: string | null;
  fetched?: boolean;
  fetch_error?: string;
};
export type Result = {
  content: ({ type: "text"; text: string } | { type: "image" })[];
  isError?: boolean;
  structuredContent?: {
    queries?: { provider?: string; providers?: string[]; results: Hit[] }[];
    urls?: Hit[];
  };
  details: {
    responseId?: string;
    searchId?: string;
    fetchId?: string | null;
    totalResults?: number;
    artifact?: {
      provider?: string;
      sources: Hit[];
      passages: {
        source_url: string;
        text: string;
        origin?: string;
        extraction_span?: object;
      }[];
    };
  };
};
type Run = (
  args: Record<string, unknown>,
  signal: AbortSignal,
  options?: {
    instances?: import("./accounts.ts").Prepared[];
    deny?: (reason: "authorization" | "unsupported") => never;
    allowFetch?: boolean;
    check?: () => Promise<void>;
    verifyHeld?: () => void;
  },
) => Promise<Result>;
export function createNativeCore(): {
  clear(): void;
  enabledToolNames: readonly string[];
  webSearch: Run;
  fetchContent: Run;
  getSearchContent: Run;
  sourceCheck: Run;
};
