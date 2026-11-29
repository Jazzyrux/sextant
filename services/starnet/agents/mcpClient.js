/**
 * Minimal MCP client — enough to actually use a server, not just to list it.
 *
 * Streamable HTTP transport: one JSON-RPC POST per message, a session id in a
 * header when the server issues one, and answers that may come as JSON or as a
 * server-sent-events stream. `initialize` → `notifications/initialized` →
 * `tools/list` → `tools/call`.
 */

const PROTOCOL_VERSION = '2025-06-18';
const CLIENT_INFO = { name: 'sextant', version: '1.0' };

function parseEvents(text) {
  const messages = [];
  for (const block of String(text).split(/\r?\n\r?\n/)) {
    const data = block
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .join('\n');
    if (!data) continue;
    try {
      messages.push(JSON.parse(data));
    } catch {
      // A malformed event is skipped; the caller reports a readable reason.
    }
  }
  return messages;
}

async function post(
  endpoint,
  payload,
  { sessionId, fetchImpl, timeoutMs, signal, authHeader = null },
) {
  const timeout = AbortSignal.timeout(timeoutMs);
  let response;
  try {
    response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'MCP-Protocol-Version': PROTOCOL_VERSION,
        ...(sessionId ? { 'Mcp-Session-Id': sessionId } : {}),
        // Only a value read from the encrypted vault reaches this header.
        ...(authHeader ? { Authorization: authHeader } : {}),
      },
      body: JSON.stringify(payload),
      // Two ways to stop: the per-call deadline, and the cycle's own abort when
      // the army gives up on a call that never answers.
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch (error) {
    // A transport failure is not a verdict about the server: it is a deadline
    // or a socket that never opened. The caller retries it instead of parking
    // the candidate forever.
    const name = String(error?.name || '');
    const code = String(error?.code || error?.cause?.code || '');
    const aborted = name === 'TimeoutError' || name === 'AbortError';
    throw new McpError(
      aborted
        ? `délai dépassé (${Math.round(timeoutMs / 1000)} s)`
        : `transport : ${String(error?.message || error).slice(0, 120)}${
            code ? ` (${code})` : ''
          }`,
      { transient: true, code: aborted ? 'TIMEOUT' : 'FETCH' },
    );
  }
  const nextSession = response.headers?.get?.('mcp-session-id') || sessionId;
  // The body can still be cut by the same deadline after the headers arrived:
  // an aborted read is a slow server, not a verdict about its tools.
  let text = '';
  try {
    text = await response.text();
  } catch (error) {
    const name = String(error?.name || '');
    throw new McpError(
      name === 'TimeoutError' || name === 'AbortError'
        ? `réponse interrompue (${Math.round(timeoutMs / 1000)} s)`
        : `lecture interrompue : ${String(error?.message || error).slice(0, 120)}`,
      { transient: true, code: name === 'TimeoutError' ? 'TIMEOUT' : 'READ' },
    );
  }
  let message = null;
  if (text) {
    try {
      message = JSON.parse(text);
    } catch {
      const events = parseEvents(text);
      message =
        events.find((event) => event?.id === payload.id) || events[0] || null;
    }
  }
  return { response, message, text, sessionId: nextSession };
}

export class McpError extends Error {
  constructor(
    message,
    { status = null, body = null, transient = false, code = null, challenge = null } = {},
  ) {
    super(message);
    this.name = 'McpError';
    this.status = status;
    this.body = body;
    this.challenge = challenge;
    // `transient` is the difference between "this server is dead" and "this
    // call did not answer": the first is parked, the second is retried.
    this.transient = transient;
    this.code = code;
  }
}

/**
 * Open a session and list the tools. Throws McpError with the HTTP status when
 * the server refuses (401 means it needs a token, which is recorded as such).
 */
export async function openMcpSession(
  endpoint,
  {
    fetchImpl = globalThis.fetch,
    timeoutMs = 12_000,
    query = null,
    signal = null,
    authHeader = null,
  } = {},
) {
  if (typeof fetchImpl !== 'function')
    throw new TypeError('A fetch implementation is required');
  let sessionId = null;
  const init = await post(
    endpoint,
    {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: CLIENT_INFO,
      },
    },
    { sessionId, fetchImpl, timeoutMs, signal, authHeader },
  );
  sessionId = init.sessionId;
  if (!init.response.ok)
    // The challenge is kept: it says which scheme and realm the server wants,
    // which is exactly what the token agent has to ask for.
    throw new McpError(`HTTP ${init.response.status}`, {
      status: init.response.status,
      body: init.text.slice(0, 200),
      challenge: init.response.headers?.get?.('www-authenticate') || null,
    });
  if (init.message?.error)
    throw new McpError(init.message.error.message || 'initialize refusé', {
      status: init.response.status,
    });

  // The notification carries no id and needs no answer.
  await post(
    endpoint,
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { sessionId, fetchImpl, timeoutMs, signal, authHeader },
  ).catch(() => null);

  const listed = await post(
    endpoint,
    { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
    { sessionId, fetchImpl, timeoutMs, signal, authHeader },
  );
  const tools = Array.isArray(listed.message?.result?.tools)
    ? listed.message.result.tools
    : [];

  return {
    endpoint,
    protocol: init.message?.result?.protocolVersion || PROTOCOL_VERSION,
    server: init.message?.result?.serverInfo || null,
    sessionId,
    tools,
    /** Call one tool; returns its raw result or the server's error message. */
    async call(name, args = {}) {
      const answer = await post(
        endpoint,
        {
          jsonrpc: '2.0',
          id: 3,
          method: 'tools/call',
          params: { name, arguments: args, ...(query ? {} : {}) },
        },
        { sessionId, fetchImpl, timeoutMs, signal, authHeader },
      );
      if (!answer.response.ok)
        return {
          ok: false,
          status: answer.response.status,
          error: `HTTP ${answer.response.status}`,
        };
      if (answer.message?.error)
        return { ok: false, error: answer.message.error.message || 'appel refusé' };
      return { ok: true, result: answer.message?.result ?? null };
    },
  };
}

export { PROTOCOL_VERSION };
