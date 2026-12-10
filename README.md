# routegraph

Nonstop flight route dataset: airports, destinations, routes, connections and meetups. routegraph is a local forwarding client for the hosted MCP service at flywhereto.com: it answers `tools/list` on your own machine from the captured tool definitions and forwards every call to the service, returning the answers exactly as they come back.

## The tools

- **`find_airport`** — Look up airports by IATA/ICAO code or by name fragment. Required: `query`.
- **`destinations_from`** — All airports reachable nonstop from a given origin, with the service kinds (scheduled, seasonal, charter, suspended, ...) per destination. Required: `origin`.
- **`route_details`** — Which airlines fly nonstop between two airports, with alliance, homepage and the service periods of each. Required: `origin`, `destination`.
- **`most_connected_airports`** — Airports ranked by number of nonstop destinations served, worldwide or within one country.
- **`find_connections`** — Multi-stop itineraries from an origin airport to either a destination airport or to any airport in a country. Required: `origin`.
- **`reachable_from`** — How far the network stretches from one airport within a stop budget: totals, breakdown by stop count and by country. Required: `origin`.
- **`airline_routes`** — The full network one airline flies: every origin with its nonstop destinations, as IATA codes. Required: `airline`.
- **`find_meetup`** — Best meet-up airports for travellers from multiple origins, ranked by combined travel effort using the same scoring as the site. Required: `origins`.

## Install and run

As an MCP server via npm:

```bash
npx -y @reneturcios/routegraph mcp
```

MCP client configuration:

```json
{
  "mcpServers": {
    "routegraph": {
      "command": "npx",
      "args": ["-y", "@reneturcios/routegraph", "mcp"]
    }
  }
}
```

As a container:

```bash
docker run -i ghcr.io/cloudcorprecords/routegraph
docker run --rm ghcr.io/cloudcorprecords/routegraph find_airport '<json-args>'
```

## CLI

One binary serves both the command line and the MCP server. Each tool is a subcommand taking a single JSON string with that tool's arguments:

```bash
routegraph find_airport '{"query":"test query"}'
routegraph destinations_from '{"origin":"test origin"}'
routegraph --version
```

Exit codes: `0` when the forwarded call succeeds, `1` when the upstream result is an error, and `2` for usage problems such as an unknown subcommand or a malformed JSON argument.

## Configuration

- `ROUTEGRAPH_MCP_URL` — Overrides the upstream endpoint. The default is the pinned hosted endpoint, `https://flywhereto.com/api/mcp`. (The override variable is a reconstruction added by this rebuild.)

The upstream registry record declares no headers on its remote, so routegraph sends no authentication header of any kind — the calls are keyless.

Upstream failures — a JSON-RPC error from the service, a non-2xx response, an unreadable body, or a request that fails outright — are reported to the caller as an error result whose text starts with `routegraph error:`.

## How forwarding works

The first forwarded call opens a session: an `initialize` request (protocol version `2025-03-26`), followed by a `notifications/initialized` notification, then the `tools/call` itself. If the service answers the initialize request with an `Mcp-Session-Id` header, that value is carried on every later request, and the open session is reused for the rest of the process. Replies are accepted either as plain JSON or as server-sent events. Successful results pass through verbatim, including any `isError` flag and any extra fields the service includes. The kept captured surface is 8 tools.

## Development

```bash
npm install
npm run build   # tsc -> dist/ (dist/cli.js is the bin)
npm test        # tsx --test test/*.test.ts — stubbed upstream, no network
npm run dev     # run the CLI from source
```

The test suite checks the served tool list against the captured fixture, exercises the session handshake and its reuse, asserts that no `Authorization` header is sent under any environment, and verifies that arguments go upstream untouched and results come back untouched.

## License

MIT — see `LICENSE`. Copyright (c) 2026 Rene Turcios.
