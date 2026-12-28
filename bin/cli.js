#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { readConfig, resolveApiVersion } from "../src/config.js";
import { DEFAULT_META_GRAPH_API_VERSION, INSTALL_SOURCE, PACKAGE_NAME, PACKAGE_VERSION } from "../src/constants.js";
import { startHttpServer } from "../src/http.js";
import { redact } from "../src/redact.js";
import { createServer } from "../src/server.js";

// stdout belongs to the MCP protocol in stdio mode: everything human-readable goes to stderr.
const log = (/** @type {string} */ msg) => process.stderr.write(`[${PACKAGE_NAME}] ${msg}\n`);

const HELP = `${PACKAGE_NAME} ${PACKAGE_VERSION} (Meta Marketing API ${DEFAULT_META_GRAPH_API_VERSION} by default), read-only MCP server

Usage:
  npx -y --allow-remote=root <source>          Run over stdio (for Claude Desktop, Claude Code, Cursor...)
  npx -y --allow-remote=root <source> http     Run over Streamable HTTP (needs MCP_HTTP_BEARER_TOKEN)

  <source> is ${INSTALL_SOURCE}
  (no Git needed). On Windows, put cmd /c in front: cmd /c npx -y --allow-remote=root <source>

Environment:
  META_ACCESS_TOKEN   system user token (or long-lived user token) with ads_read   (required)
  META_APP_SECRET     app secret, to sign calls with appsecret_proof               (optional)
  META_GRAPH_API_VERSION   optional; default ${DEFAULT_META_GRAPH_API_VERSION}, e.g. v27.0 to opt in to a newer version
  MCP_HTTP_BEARER_TOKEN, MCP_HTTP_HOST (127.0.0.1), MCP_HTTP_PORT (3000)   HTTP mode only
`;

function describeVersion() {
  try {
    return resolveApiVersion(readConfig(process.env));
  } catch (err) {
    return `INVALID: ${err instanceof Error ? err.message : String(err)}`;
  }
}

async function main() {
  const command = process.argv[2] ?? "stdio";
  if (command === "--help" || command === "-h" || command === "help") {
    process.stdout.write(HELP);
    return;
  }
  if (command === "--version" || command === "-v") {
    process.stdout.write(`${PACKAGE_VERSION}\n`);
    return;
  }
  if (command === "stdio") {
    const server = createServer({ env: process.env });
    await server.connect(new StdioServerTransport());
    log(`ready on stdio (Meta Marketing API ${describeVersion()}, read-only)`);
    return;
  }
  if (command === "http") {
    const port = Number(process.env.MCP_HTTP_PORT ?? process.env.PORT ?? 3000);
    const host = process.env.MCP_HTTP_HOST ?? "127.0.0.1";
    const { url } = await startHttpServer({
      createMcpServer: () => createServer({ env: process.env }),
      bearerToken: process.env.MCP_HTTP_BEARER_TOKEN,
      host,
      port,
      log,
    });
    if (host !== "127.0.0.1" && host !== "localhost" && host !== "::1") {
      log("listening beyond localhost: put this behind HTTPS (a reverse proxy) before exposing it to the internet.");
    }
    log(`MCP endpoint: ${url} (send Authorization: Bearer <MCP_HTTP_BEARER_TOKEN>)`);
    return;
  }
  process.stderr.write(`Unknown command "${command}".\n\n${HELP}`);
  process.exitCode = 2;
}

main().catch((err) => {
  const message = err instanceof Error ? err.message : String(err);
  log(redact(message, [process.env.META_ACCESS_TOKEN, process.env.META_APP_SECRET, process.env.MCP_HTTP_BEARER_TOKEN]));
  process.exitCode = 1;
});
