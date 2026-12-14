import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isJsonMediaType, parseJsonResponse } from '../../frontend/src/lib/apiConfig.ts';

async function testMediaTypeDetection() {
  assert.equal(isJsonMediaType('application/json'), true);
  assert.equal(isJsonMediaType('application/json; charset=utf-8'), true);
  assert.equal(isJsonMediaType('application/problem+json'), true);
  assert.equal(isJsonMediaType('application/problem+json; charset=utf-8'), true);
  assert.equal(isJsonMediaType('application/vnd.api+json'), true);
  assert.equal(isJsonMediaType('text/html; charset=utf-8'), false);
  assert.equal(isJsonMediaType('text/plain'), false);
  assert.equal(isJsonMediaType(''), false);
  console.log('  ✅ JSON media type detection (application/json + application/problem+json) PASS');
}

async function testValidJsonAndProblemJson() {
  const okRes = new Response(JSON.stringify({ success: true, user: { id: 'u1' } }), {
    status: 200,
    headers: { 'content-type': 'application/json; charset=utf-8' }
  });
  const parsedOk = await parseJsonResponse<{ success: boolean; user: { id: string } }>(okRes);
  assert.equal(parsedOk.ok, true);
  assert.equal(parsedOk.status, 200);
  assert.equal(parsedOk.isHtml, false);
  assert.equal(parsedOk.data?.user.id, 'u1');

  const problemRes = new Response(JSON.stringify({ title: 'Bad Request', detail: 'Email is invalid.' }), {
    status: 400,
    headers: { 'content-type': 'application/problem+json' }
  });
  const parsedProblem = await parseJsonResponse(problemRes);
  assert.equal(parsedProblem.ok, false);
  assert.equal(parsedProblem.status, 400);
  assert.equal(parsedProblem.error, 'Email is invalid.');
  console.log('  ✅ Valid JSON and RFC 7807 problem+json parsing PASS');
}

async function testHtmlFallbackDetection() {
  // Exact reproduction of Appwrite Sites returning index.html with HTTP 200 for /api/auth/login
  const html200 = new Response('<!doctype html><html lang="en-IN"><head><title>EasyToPrint</title></head></html>', {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8' }
  });
  const parsedHtml = await parseJsonResponse(html200);
  assert.equal(parsedHtml.ok, false, 'HTML 200 response must NEVER be treated as a successful JSON API call');
  assert.equal(parsedHtml.isHtml, true);
  assert.equal(parsedHtml.data, null);
  assert.ok(parsedHtml.error?.includes('HTML page instead of JSON'));

  const html502 = new Response('<html><body>502 Bad Gateway</body></html>', {
    status: 502,
    headers: { 'content-type': 'text/html' }
  });
  const parsed502 = await parseJsonResponse(html502);
  assert.equal(parsed502.ok, false);
  assert.equal(parsed502.isHtml, true);
  assert.equal(parsed502.status, 502);
  console.log('  ✅ HTML 200 SPA fallback & 502 HTML error page detection PASS');
}

async function testEmptyMalformedAndAuthResponses() {
  const noContent = new Response(null, { status: 204 });
  const parsed204 = await parseJsonResponse(noContent);
  assert.equal(parsed204.ok, true);
  assert.equal(parsed204.isEmpty, true);
  assert.equal(parsed204.data, null);

  const malformed = new Response('{not valid json', {
    status: 200,
    headers: { 'content-type': 'application/json' }
  });
  const parsedMalformed = await parseJsonResponse(malformed);
  assert.equal(parsedMalformed.ok, false);
  assert.ok(parsedMalformed.error?.includes('malformed JSON'));

  const unauthText = new Response('Unauthorized', {
    status: 401,
    headers: { 'content-type': 'text/plain' }
  });
  const parsed401 = await parseJsonResponse(unauthText);
  assert.equal(parsed401.ok, false);
  assert.equal(parsed401.status, 401);
  assert.ok(parsed401.error?.includes('Authentication required'));
  console.log('  ✅ Empty 204, malformed JSON, and 401 non-JSON handling PASS');
}

async function testBackendAndStoreSafeguards() {
  const backendDir = path.resolve(process.cwd());
  const serverSource = fs.readFileSync(path.join(backendDir, 'src/app.ts'), 'utf-8');
  const api404Idx = serverSource.indexOf("app.all('/api/*'");
  const spaFallbackIdx = serverSource.indexOf("app.get('*',");
  assert.ok(api404Idx > 0, 'backend/src/app.ts must define an explicit /api/* JSON 404 catch-all');
  assert.ok(spaFallbackIdx > api404Idx, 'backend/src/app.ts /api/* JSON 404 catch-all must be registered BEFORE SPA app.get("*")');

  const storeSource = fs.readFileSync(path.resolve(backendDir, '../frontend/src/lib/store.tsx'), 'utf-8');
  assert.equal(
    storeSource.includes('Server authentication response payload'),
    false,
    'store.tsx must not log sensitive authentication response payloads to console'
  );
  console.log('  ✅ Backend /api/* JSON guard ordering and auth log redaction PASS');
}

async function main() {
  console.log('Running EasyToPrint API Response Parser & Routing Guard Suite...\n');
  await testMediaTypeDetection();
  await testValidJsonAndProblemJson();
  await testHtmlFallbackDetection();
  await testEmptyMalformedAndAuthResponses();
  await testBackendAndStoreSafeguards();
  console.log('\n🎉 All API response parsing & routing guard checks passed!');
}

main().catch((err) => {
  console.error('❌ API response parser test failed:', err);
  process.exit(1);
});
