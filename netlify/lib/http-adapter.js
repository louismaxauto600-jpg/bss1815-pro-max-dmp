"use strict";

/* Runs a {httpMethod, headers, body} handler behind a modern Netlify Function. */
exports.serve = handle => async request => {
  const headers = Object.fromEntries(request.headers);
  headers.host ||= new URL(request.url).host;
  const result = await handle({
    httpMethod: request.method,
    headers,
    body: ["GET", "HEAD"].includes(request.method) ? "" : await request.text()
  });
  return new Response(result.statusCode === 204 ? null : result.body, {
    status: result.statusCode,
    headers: result.headers
  });
};
