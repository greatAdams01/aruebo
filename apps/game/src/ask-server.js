const PATIENCE = 8000; // ms

/** Sends a request to the server, POST if it has a body, and answers with what comes back. A refusal is an error with its `status`. */
export const createAsk = fetch => async function ask(path, body, options) {
  const post = body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
  const response = await fetch(path, { ...post, ...options, signal: AbortSignal.timeout(PATIENCE) });
  if (!response.ok) throw Object.assign(new Error(`${path} answered ${response.status}`), { status: response.status });
  return response.json();
};
