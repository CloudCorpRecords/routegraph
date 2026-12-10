/**
 * routegraph core: a forwarding client for the hosted
 * MCP server at https://flywhereto.com/api/mcp.
 *
 * No data of the upstream service lives on this machine.
 * tools/list is answered from the literal definitions
 * below, which reproduce a live capture of the upstream
 * server word for word (name, title where captured,
 * description and inputSchema exactly as captured). A
 * tools/call travels upstream over a streamable-HTTP
 * JSON-RPC session: an initialize POST, a
 * notifications/initialized POST, then the tools/call
 * POST, carrying the Mcp-Session-Id response header on
 * later requests when the upstream issues one. The
 * session opens lazily on the first forwarded call and
 * is reused for the client's lifetime.
 *
 * The endpoint is pinned to https://flywhereto.com/api/mcp
 * and may be replaced with the ROUTEGRAPH_MCP_URL
 * environment variable (that override is a labelled
 * reconstruction). The registry record declares NO
 * headers on the remote: no auth header is ever sent,
 * under any environment.
 *
 * A successful upstream result is returned exactly as
 * received, isError flag and extra fields included.
 * Failures — an upstream JSON-RPC error, a non-2xx
 * status, a body that cannot be parsed, or a fetch
 * that throws or times out — become an isError result
 * whose text begins with `routegraph error:` (that
 * rendering is a labelled reconstruction). Replies may
 * be plain JSON or SSE (`data:` lines); the JSON-RPC
 * message whose id matches the request wins.
 */
import type {
  FetchFn,
  FetchResponseLike,
  ForwardDeps,
  ToolArgs,
  ToolDef,
  ToolResult,
} from "./types.js";

export const VERSION = "0.1.0";

export const DEFAULT_ENDPOINT_URL = "https://flywhereto.com/api/mcp";

export const DEFAULT_TIMEOUT_MS = 30000;

export const PROTOCOL_VERSION = "2025-03-26";

/* ------------------------------------------------------------------ */
/* Tool definitions (tools/list literals, verbatim from the live       */
/* capture in harness/fixtures/flywhereto-tools.json;        */
/* generated programmatically by parsing and re-serialising the        */
/* fixture JSON, never retyped)                                        */
/* ------------------------------------------------------------------ */

export const TOOL_DEFS: ToolDef[] = [
  {
    "name": "find_airport",
    "title": "Find airport",
    "description": "Look up airports by IATA/ICAO code or by name fragment. Returns code, name, country, coordinates and how many nonstop destinations each serves. Use this first when you only have a city or airport name.",
    "inputSchema": {
      "type": "object",
      "$schema": "https://json-schema.org/draft/2020-12/schema",
      "properties": {
        "query": {
          "type": "string",
          "minLength": 2,
          "maxLength": 80,
          "description": "IATA code (\"IST\"), ICAO code (\"LTFM\") or part of an airport name (\"istanbul\")"
        }
      },
      "required": [
        "query"
      ]
    }
  },
  {
    "name": "destinations_from",
    "title": "Nonstop destinations from an airport",
    "description": "All airports reachable nonstop from a given origin, with the service kinds (scheduled, seasonal, charter, suspended, ...) per destination. Optionally filter by kind and include the operating airlines. Seasonal and charter service carries no operating dates; treat as unverified for specific travel dates.",
    "inputSchema": {
      "type": "object",
      "$schema": "https://json-schema.org/draft/2020-12/schema",
      "properties": {
        "origin": {
          "type": "string",
          "pattern": "^[A-Za-z]{3}$",
          "description": "Three-letter IATA airport code, e.g. \"IST\""
        },
        "kind": {
          "description": "Only destinations with at least one route of this service kind",
          "type": "string",
          "enum": [
            "scheduled",
            "seasonal",
            "charter",
            "suspended",
            "begins",
            "ends",
            "resumes",
            "terminates"
          ]
        },
        "include_airlines": {
          "description": "Also list the operating airlines per destination (larger response)",
          "type": "boolean"
        }
      },
      "required": [
        "origin"
      ]
    }
  },
  {
    "name": "route_details",
    "title": "Route details between two airports",
    "description": "Which airlines fly nonstop between two airports, with alliance, homepage and the service periods of each. Only periods of kind begins, ends or resumes ever carry dates; scheduled, seasonal and charter periods have none, so seasonal service is unverified for specific travel dates. Responses include book deep links to Kiwi.com search results (our referral id included); without depart_date the link defaults to a one-way search two weeks out.",
    "inputSchema": {
      "type": "object",
      "$schema": "https://json-schema.org/draft/2020-12/schema",
      "properties": {
        "origin": {
          "type": "string",
          "pattern": "^[A-Za-z]{3}$",
          "description": "Three-letter IATA airport code, e.g. \"IST\""
        },
        "destination": {
          "type": "string",
          "pattern": "^[A-Za-z]{3}$",
          "description": "Three-letter IATA airport code, e.g. \"IST\""
        },
        "depart_date": {
          "description": "Departure date for the book link",
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        },
        "return_date": {
          "description": "Return date for the book link (round trip)",
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        }
      },
      "required": [
        "origin",
        "destination"
      ]
    }
  },
  {
    "name": "most_connected_airports",
    "title": "Most connected airports",
    "description": "Airports ranked by number of nonstop destinations served, worldwide or within one country.",
    "inputSchema": {
      "type": "object",
      "$schema": "https://json-schema.org/draft/2020-12/schema",
      "properties": {
        "limit": {
          "description": "How many airports to return (default 10)",
          "type": "integer",
          "minimum": 1,
          "maximum": 50
        },
        "country": {
          "description": "Restrict to one ISO 3166-1 alpha-2 country code, e.g. \"SE\"",
          "type": "string",
          "pattern": "^[A-Za-z]{2}$"
        }
      }
    }
  },
  {
    "name": "find_connections",
    "title": "Find connections between airports",
    "description": "Multi-stop itineraries from an origin airport to either a destination airport or to any airport in a country. Returns airport paths with every airline flying each leg. Airline entries carry their alliance and, when service is not plain scheduled, a kind field (seasonal, charter or suspended). Suspended legs are included and flagged, not excluded; pass exclude_kinds to drop them. Seasonal and charter service carries no operating dates and there is no frequency or days-of-week data, so treat every match as unverified for specific travel dates. Provide exactly one of destination or to_country. Responses include book deep links to Kiwi.com search results (our referral id included); without depart_date the link defaults to a one-way search two weeks out.",
    "inputSchema": {
      "type": "object",
      "$schema": "https://json-schema.org/draft/2020-12/schema",
      "properties": {
        "origin": {
          "type": "string",
          "pattern": "^[A-Za-z]{3}$",
          "description": "Three-letter IATA airport code, e.g. \"IST\""
        },
        "destination": {
          "type": "string",
          "pattern": "^[A-Za-z]{3}$",
          "description": "Three-letter IATA airport code, e.g. \"IST\""
        },
        "to_country": {
          "description": "ISO 3166-1 alpha-2 country code goal, e.g. \"CR\" for Costa Rica",
          "type": "string",
          "pattern": "^[A-Za-z]{2}$"
        },
        "max_stops": {
          "description": "Maximum intermediate stops (default 2; country searches cap at 2)",
          "type": "integer",
          "minimum": 0,
          "maximum": 3
        },
        "same_airline": {
          "description": "Require one single airline to operate every leg",
          "type": "boolean"
        },
        "exclude_kinds": {
          "description": "Drop legs whose service kind is in this list, e.g. [\"suspended\"] or [\"suspended\",\"charter\"] for currently bookable routes only",
          "type": "array",
          "items": {
            "type": "string",
            "enum": [
              "scheduled",
              "seasonal",
              "charter",
              "suspended"
            ]
          }
        },
        "depart_date": {
          "description": "Departure date for the book links",
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        },
        "return_date": {
          "description": "Return date for the book links (round trip)",
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        }
      },
      "required": [
        "origin"
      ]
    }
  },
  {
    "name": "reachable_from",
    "title": "Airports reachable from an origin",
    "description": "How far the network stretches from one airport within a stop budget: totals, breakdown by stop count and by country. Pass country to list the individual reachable airports there with their minimum stops.",
    "inputSchema": {
      "type": "object",
      "$schema": "https://json-schema.org/draft/2020-12/schema",
      "properties": {
        "origin": {
          "type": "string",
          "pattern": "^[A-Za-z]{3}$",
          "description": "Three-letter IATA airport code, e.g. \"IST\""
        },
        "max_stops": {
          "description": "Maximum intermediate stops (default 1; 0 = nonstop only)",
          "type": "integer",
          "minimum": 0,
          "maximum": 3
        },
        "country": {
          "description": "List the reachable airports in this ISO 3166-1 alpha-2 country",
          "type": "string",
          "pattern": "^[A-Za-z]{2}$"
        }
      },
      "required": [
        "origin"
      ]
    }
  },
  {
    "name": "airline_routes",
    "title": "Route network of an airline",
    "description": "The full network one airline flies: every origin with its nonstop destinations, as IATA codes. Look up by IATA airline code (\"TK\") or name fragment (\"turkish\"). Ambiguous queries return a candidate list to refine from.",
    "inputSchema": {
      "type": "object",
      "$schema": "https://json-schema.org/draft/2020-12/schema",
      "properties": {
        "airline": {
          "type": "string",
          "minLength": 2,
          "maxLength": 80,
          "description": "Airline IATA code (\"TK\", \"W6\") or part of the airline name (\"turkish\")"
        }
      },
      "required": [
        "airline"
      ]
    }
  },
  {
    "name": "find_meetup",
    "title": "Find meet-up airports",
    "description": "Best meet-up airports for travellers from multiple origins, ranked by combined travel effort using the same scoring as the site. Origins can be weighted by traveller count. Scores are kilometre values, lower is better; optimize \"score\" and \"total_distance\" both rank by weighted total distance (the frontend default), \"worst_case\" by the longest single journey. Candidates everyone can reach always rank above candidates someone cannot. Route data only: no fares, no frequency or days-of-week data; non-scheduled legs are flagged with a kind field. The map link stores the query as an anonymous share code and reopens it in the site’s meet-up planner. Each reachable party carries a book deep link for its own journey to the candidate. Responses include book deep links to Kiwi.com search results (our referral id included); without depart_date the link defaults to a one-way search two weeks out.",
    "inputSchema": {
      "type": "object",
      "$schema": "https://json-schema.org/draft/2020-12/schema",
      "properties": {
        "origins": {
          "minItems": 2,
          "maxItems": 10,
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "airport": {
                "type": "string",
                "pattern": "^[A-Za-z]{3}$",
                "description": "Three-letter IATA airport code, e.g. \"IST\""
              },
              "travellers": {
                "description": "Traveller count from this origin, weights the ranking (default 1)",
                "type": "integer",
                "minimum": 1,
                "maximum": 99
              }
            },
            "required": [
              "airport"
            ]
          },
          "description": "Where the travellers start; duplicates merge by summing travellers"
        },
        "optimize": {
          "description": "Ranking objective (default \"score\")",
          "type": "string",
          "enum": [
            "score",
            "total_distance",
            "worst_case"
          ]
        },
        "max_stops": {
          "description": "Maximum stops per journey (default 0, nonstop only)",
          "type": "integer",
          "minimum": 0,
          "maximum": 2
        },
        "same_alliance": {
          "description": "Require each journey to be flyable within one single airline alliance",
          "type": "boolean"
        },
        "allow_at_home": {
          "description": "Allow an origin airport as the meet-up point, that party stays home",
          "type": "boolean"
        },
        "exclude_kinds": {
          "description": "Drop legs whose service kind is in this list, e.g. [\"suspended\"]",
          "type": "array",
          "items": {
            "type": "string",
            "enum": [
              "scheduled",
              "seasonal",
              "charter",
              "suspended"
            ]
          }
        },
        "limit": {
          "description": "Candidates to return (default 5)",
          "type": "integer",
          "minimum": 1,
          "maximum": 10
        },
        "depart_date": {
          "description": "Departure date for the book links",
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        },
        "return_date": {
          "description": "Return date for the book links (round trip)",
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        }
      },
      "required": [
        "origins"
      ]
    }
  }
];

export const TOOL_NAMES = TOOL_DEFS.map((t) => t.name);

/** Whether `name` belongs to the captured surface. */
export function isKnownTool(name: string): boolean {
  return TOOL_NAMES.includes(name);
}

/* ------------------------------------------------------------------ */
/* Forwarding client                                                   */
/* ------------------------------------------------------------------ */

/** Spec hardening: drop flow-shaped keys a kept tool does not declare. */
function stripFlowKeys(name: string, args: ToolArgs): ToolArgs {
  const tool = TOOL_DEFS.find((t) => t.name === name);
  const props = ((tool?.inputSchema as { properties?: Record<string, unknown> } | undefined)?.properties) ?? {};
  const out: ToolArgs = { ...args };
  for (const k of ["answers", "consent", "confirmation", "confirmation_token", "answer", "token"]) {
    if (!(k in props)) delete out[k];
  }
  return out;
}

function errorResult(detail: string): ToolResult {
  return {
    content: [{ type: "text", text: `routegraph error: ${detail}` }],
    isError: true,
  };
}

function rpcErrorMessage(error: unknown): string {
  if (error !== null && typeof error === "object") {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message !== "") return message;
    return JSON.stringify(error);
  }
  return String(error);
}

/**
 * Read a JSON-RPC response body, tolerating SSE framing.
 * Returns the message whose id matches `expectedId` when
 * present, otherwise the last parseable message, otherwise
 * null when nothing in the body parses.
 */
export function parseRpcBody(
  text: string,
  expectedId?: number,
): Record<string, unknown> | null {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  const candidates: Record<string, unknown>[] = [];
  const tryPush = (payload: string): void => {
    try {
      const parsed: unknown = JSON.parse(payload);
      if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
        candidates.push(parsed as Record<string, unknown>);
      }
    } catch {
      // Not a JSON payload; skip this candidate.
    }
  };
  if (trimmed.includes("data:")) {
    for (const line of trimmed.split("\n")) {
      const t = line.trim();
      if (!t.startsWith("data:")) continue;
      const payload = t.slice("data:".length).trim();
      if (payload !== "" && payload !== "[DONE]") tryPush(payload);
    }
  } else {
    tryPush(trimmed);
  }
  if (candidates.length === 0) return null;
  if (expectedId !== undefined) {
    const match = candidates.find((c) => c.id === expectedId);
    if (match !== undefined) return match;
  }
  return candidates[candidates.length - 1];
}

async function defaultFetch(
  url: string,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    signal?: AbortSignal;
  },
): Promise<FetchResponseLike> {
  return fetch(url, init) as unknown as FetchResponseLike;
}

/**
 * A forwarding client holding a single upstream session,
 * opened lazily on first use and reused from then on
 * (for the process lifetime in the MCP server, or for a
 * single invocation in the CLI).
 */
export class RoutegraphClient {
  private readonly deps: ForwardDeps;
  private sessionId: string | null = null;
  private ready = false;
  private sessionPromise: Promise<void> | null = null;
  private idCounter = 0;

  constructor(deps: ForwardDeps = {}) {
    this.deps = deps;
  }

  private fetchFn(): FetchFn {
    return this.deps.fetchFn ?? defaultFetch;
  }

  private endpointUrl(): string {
    if (this.deps.url && this.deps.url.trim() !== "") return this.deps.url.trim();
    const raw = (this.deps.env ?? process.env).ROUTEGRAPH_MCP_URL;
    if (raw && raw.trim() !== "") return raw.trim();
    return DEFAULT_ENDPOINT_URL;
  }

  private timeoutMs(): number {
    if (typeof this.deps.timeoutMs === "number" && this.deps.timeoutMs > 0) {
      return this.deps.timeoutMs;
    }
    return DEFAULT_TIMEOUT_MS;
  }

  private nextId(): number {
    this.idCounter += 1;
    return this.idCounter;
  }

  private async post(
    body: unknown,
    withSession: boolean,
  ): Promise<FetchResponseLike> {
    // The registry record declares NO headers on the remote:
    // no Authorization (or any other auth) header is ever sent.
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    };
    if (withSession && this.sessionId !== null) {
      headers["Mcp-Session-Id"] = this.sessionId;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs());
    try {
      return await this.fetchFn()(this.endpointUrl(), {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  private async ensureSession(): Promise<void> {
    if (this.ready) return;
    if (this.sessionPromise === null) {
      this.sessionPromise = (async () => {
        const initId = this.nextId();
        const initRes = await this.post(
          {
            jsonrpc: "2.0",
            id: initId,
            method: "initialize",
            params: {
              protocolVersion: PROTOCOL_VERSION,
              capabilities: {},
              clientInfo: { name: "routegraph", version: VERSION },
            },
          },
          false,
        );
        const sessionId = initRes.headers.get("mcp-session-id");
        if (sessionId) this.sessionId = sessionId;
        const initText = await initRes.text();
        const initParsed = parseRpcBody(initText, initId);
        if (initParsed !== null && initParsed.error) {
          throw new Error(rpcErrorMessage(initParsed.error));
        }
        if (initRes.status < 200 || initRes.status >= 300) {
          throw new Error(`HTTP ${initRes.status}`);
        }
        if (initParsed === null && initText.trim() !== "") {
          throw new Error("malformed response");
        }
        const initializedRes = await this.post(
          { jsonrpc: "2.0", method: "notifications/initialized" },
          true,
        );
        try {
          await initializedRes.text();
        } catch {
          // Nothing needed from the notification response body.
        }
        this.ready = true;
      })();
    }
    try {
      await this.sessionPromise;
    } catch (err) {
      this.sessionPromise = null;
      this.sessionId = null;
      throw err;
    }
  }

  /** Forward one tool call; upstream failures come back as isError results. */
  async callTool(name: string, args: ToolArgs): Promise<ToolResult> {
    try {
      await this.ensureSession();
    } catch (err) {
      return errorResult(err instanceof Error ? err.message : String(err));
    }

    const callId = this.nextId();
    let callRes: FetchResponseLike;
    try {
      callRes = await this.post(
        {
          jsonrpc: "2.0",
          id: callId,
          method: "tools/call",
          params: { name, arguments: stripFlowKeys(name, args ?? {}) },
        },
        true,
      );
    } catch (err) {
      return errorResult(
        `request failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    const parsed = parseRpcBody(await callRes.text(), callId);
    if (parsed !== null && parsed.error) {
      return errorResult(rpcErrorMessage(parsed.error));
    }
    if (callRes.status < 200 || callRes.status >= 300) {
      return errorResult(`HTTP ${callRes.status}`);
    }
    if (parsed === null) return errorResult("malformed response");
    const result = parsed.result as ToolResult | undefined;
    if (result === undefined || result === null || typeof result !== "object") {
      return errorResult("malformed response");
    }
    // Hand the upstream result back exactly as received.
    return result;
  }
}

/** Build a forwarding client; tests inject a fake fetch and env through deps. */
export function createClient(deps: ForwardDeps = {}): RoutegraphClient {
  return new RoutegraphClient(deps);
}

/** One-shot helper: a fresh client for a single call (the CLI path). */
export async function callTool(
  name: string,
  args: ToolArgs,
  deps: ForwardDeps = {},
): Promise<ToolResult> {
  return new RoutegraphClient(deps).callTool(name, args);
}
