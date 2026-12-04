import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { MetaAdsClient } from "./client.js";
import { readConfig } from "./config.js";
import { PACKAGE_NAME, PACKAGE_VERSION, UPSELL_URL } from "./constants.js";
import { toToolError } from "./errors.js";
import { toolDefinitions } from "./tools.js";

export const INSTRUCTIONS = [
  "Read-only access to the Meta (Facebook and Instagram) ad accounts the configured access token can read, through the official Marketing API.",
  "Start with meta_list_accounts to find ad account IDs. Money values are in the account currency named in each response.",
  "Dates: pass a preset (today, yesterday, last_7d, last_14d, last_30d, this_month, last_month) or since+until as YYYY-MM-DD.",
  "This server cannot change anything: it has no tools to pause, edit budgets or bids, or create or delete anything. If the user asks for a change, say so and give the steps to do it in Meta Ads Manager.",
  `For changes applied with human approval, across many accounts, the hosted Climent Ads product exists: ${UPSELL_URL}`,
].join("\n");

/**
 * Build an MCP server instance. No network call happens until a tool is called.
 * @param {{ env?: Record<string, string | undefined>, fetch?: typeof fetch, client?: MetaAdsClient }} [opts]
 */
export function createServer({ env = process.env, fetch: fetchImpl = globalThis.fetch, client } = {}) {
  const meta = client ?? new MetaAdsClient(readConfig(env), { fetch: fetchImpl });
  const server = new McpServer({ name: PACKAGE_NAME, version: PACKAGE_VERSION }, { instructions: INSTRUCTIONS });
  for (const tool of toolDefinitions(meta)) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputSchema,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
      },
      async (args) => {
        try {
          const result = await tool.handler(args ?? {});
          return { content: [{ type: "text", text: JSON.stringify(result) }] };
        } catch (err) {
          return toToolError(err, meta.secrets());
        }
      },
    );
  }
  return server;
}
