import { NextRequest } from "next/server";
import { apiJson, withAssistant } from "@/lib/api/v1";
import type { ApiPrincipal } from "@/lib/apiTokens";
import { callTool, TOOLS } from "@/lib/assistant/tools";
import { APP_VERSION } from "@/lib/version";

/**
 * Pickl as an MCP server, for conversation agents: Home Assistant's Assist
 * (with any model behind it), Claude Desktop, and anything else that speaks
 * the Model Context Protocol.
 *
 * Streamable HTTP, stateless: every POST carries one JSON-RPC message and
 * gets one JSON answer. No session id, no server-to-client stream (GET is
 * 405, which the spec allows), so it survives restarts and needs nothing
 * kept between requests. Tools only — no prompts or resources — since that
 * is all Home Assistant's client uses.
 *
 * Hand-written rather than built on the SDK: the stateless subset is a few
 * dozen lines, and the SDK's server transport expects Node's req/res rather
 * than a Web Request.
 *
 * Auth is an "assistant" API token, as a Bearer header or as `?key=` in the
 * URL for clients that cannot add headers. It can read, suggest meals, and add
 * things to the shopping list; it cannot change the plan (see
 * src/lib/suggestions.ts and src/lib/assistant/shoppingTool.ts).
 */

const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const DEFAULT_PROTOCOL = "2025-06-18";

const INSTRUCTIONS =
  "Pickl is this household's recipe box and meal planner. Use find_recipes to look up recipes " +
  "(pass what's on hand as `ingredients`), get_meal_plan to see what is planned and what is empty, " +
  "and suggest_meals to propose recipes for days. Suggestions wait in Pickl for a person to " +
  "accept them; tell the user that rather than saying the meals are planned. Use recipe ids from " +
  "find_recipes when suggesting. Use add_to_shopping_list when someone says they need or are out of " +
  "something; that goes on the list straight away.";

type JsonRpcId = string | number | null;
interface JsonRpcMessage {
  jsonrpc?: unknown;
  id?: JsonRpcId;
  method?: unknown;
  params?: unknown;
}

function result(id: JsonRpcId, value: unknown) {
  return { jsonrpc: "2.0", id, result: value };
}

function failure(id: JsonRpcId, code: number, message: string) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

/** One message in, one response out — or null for a notification, which gets none. */
function handle(principal: ApiPrincipal, msg: JsonRpcMessage) {
  const isRequest = msg && typeof msg === "object" && "id" in msg && msg.id !== undefined;
  const id: JsonRpcId = isRequest ? (msg.id as JsonRpcId) : null;
  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    return failure(id, -32600, "Invalid request");
  }
  // Notifications (initialized, cancelled, …) need nothing from a stateless server.
  if (!isRequest) return null;

  const params = (msg.params && typeof msg.params === "object" ? msg.params : {}) as Record<string, unknown>;

  switch (msg.method) {
    case "initialize": {
      const asked = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
      return result(id, {
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : DEFAULT_PROTOCOL,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "pickl", title: "Pickl", version: APP_VERSION },
        instructions: INSTRUCTIONS,
      });
    }
    case "ping":
      return result(id, {});
    case "tools/list":
      return result(id, { tools: TOOLS });
    case "tools/call": {
      const name = typeof params.name === "string" ? params.name : "";
      if (!TOOLS.some((t) => t.name === name)) return failure(id, -32602, `Unknown tool: ${name}`);
      const out = callTool(principal, name, params.arguments);
      return result(id, {
        content: [{ type: "text", text: out.text }],
        isError: Boolean(out.isError),
      });
    }
    default:
      return failure(id, -32601, `Method not found: ${msg.method}`);
  }
}

export async function POST(req: NextRequest) {
  return withAssistant(req, async (principal) => {
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return apiJson(failure(null, -32700, "Parse error"), 400);
    }

    // Batches were dropped from the protocol in 2025-06-18, but older clients
    // may still send one; answering costs nothing.
    if (Array.isArray(body)) {
      if (body.length === 0) return apiJson(failure(null, -32600, "Invalid request"), 400);
      const replies = body.map((m) => handle(principal, m as JsonRpcMessage)).filter(Boolean);
      return replies.length ? apiJson(replies) : new Response(null, { status: 202 });
    }

    const reply = handle(principal, body as JsonRpcMessage);
    return reply ? apiJson(reply) : new Response(null, { status: 202 });
  });
}

/** No server-initiated stream: a stateless server has nothing to push. */
export function GET() {
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}

export function DELETE() {
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}
