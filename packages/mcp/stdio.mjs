#!/usr/bin/env node
import { createInterface } from 'node:readline';

// The ShipYard endpoint is stateless and returns one JSON response per request.
// Pass through negotiated MCP versions and IDs without duplicating the tool registry.
const endpoint = new URL(process.env.SHIPYARD_MCP_URL);
const token = process.env.SHIPYARD_MCP_TOKEN;
if (
  (endpoint.protocol !== 'https:' &&
    !(
      endpoint.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname)
    )) ||
  endpoint.username ||
  endpoint.password ||
  endpoint.search ||
  endpoint.hash ||
  !token
) {
  throw new Error('Set SHIPYARD_MCP_URL to an HTTPS endpoint and provide SHIPYARD_MCP_TOKEN.');
}
let version;
const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
for await (const line of input) {
  if (!line.trim()) continue;
  let message;
  try {
    message = JSON.parse(line);
    const response = await fetch(endpoint, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(180000),
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...(version ? { 'MCP-Protocol-Version': version } : {}),
      },
      body: line,
    });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    if (response.status === 202) continue;
    const reply = await response.json();
    if (message.method === 'initialize') version = reply.result?.protocolVersion;
    process.stdout.write(JSON.stringify(reply) + '\n');
  } catch {
    if (message && message.id === undefined) continue;
    process.stdout.write(
      JSON.stringify({
        jsonrpc: '2.0',
        id: message?.id ?? null,
        error: {
          code: message ? -32000 : -32700,
          message: message ? 'ShipYard request failed. Check endpoint and token.' : 'Invalid JSON',
        },
      }) + '\n',
    );
  }
}
