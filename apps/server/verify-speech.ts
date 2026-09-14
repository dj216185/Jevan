import assert from "node:assert/strict";
// Isolate the test from real credentials and never call the provider.
process.env.ELEVENLABS_API_KEY = "test-only-not-a-real-key";
const { speechRoutes } = await import("./src/routes/speech.js");
const originalFetch = globalThis.fetch;
const calls: { language_code: string; model_id: string; text: string }[] = [];
const request = (body: unknown): Promise<Response> => speechRoutes.request("/", { method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify(body) });
try {
  globalThis.fetch = async (_url, init) => {
    calls.push(JSON.parse(String(init?.body)));
    return new Response(new Uint8Array([73,68,51]), { headers:{"content-type":"audio/mpeg"} });
  };
  for (const language of ["en","hi","ta","te","ml"]) {
    const response = await request({ text:"Test narration", language });
    assert.equal(response.status,200);
    assert.equal(response.headers.get("content-type"),"audio/mpeg");
    assert.equal(calls.at(-1)?.language_code,language);
    assert.equal(calls.at(-1)?.model_id,"eleven_v3");
  }
  const before = calls.length;
  assert.equal((await request({text:"",language:"hi"})).status,400);
  assert.equal((await request({text:"x".repeat(5001),language:"ta"})).status,400);
  assert.equal((await request({text:"Hello",language:"xx"})).status,400);
  assert.equal(calls.length,before);
  globalThis.fetch = async () => { throw new Error("Simulated network timeout"); };
  assert.equal((await request({text:"Test",language:"ml"})).status,502);
  console.log("Speech: five language mappings, v3 model, audio response, validation and timeout passed using the mocked provider; no credits used.");
} finally { globalThis.fetch = originalFetch; }
