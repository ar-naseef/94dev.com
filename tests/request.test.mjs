// Checks the form handler in api/request.js. Run with: npm test
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import handler, { parseAudio } from "../api/request.js";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  delete process.env.SLACK_WEBHOOK_URL;
});

// Calls the handler the way Vercel does, and returns the status code it answered with.
async function send(body, method = "POST") {
  const res = { status: (code) => ((res.code = code), res), json: () => res };
  await handler({ method, body, headers: { host: "example.test" } }, res);
  return res.code;
}

// Replaces Slack with a fake that remembers what it was sent.
function fakeSlack(ok = true) {
  const sent = [];
  process.env.SLACK_WEBHOOK_URL = "https://slack.test/hook";
  globalThis.fetch = async (url, options) => (sent.push({ url, ...JSON.parse(options.body) }), { ok, status: ok ? 200 : 500 });
  return sent;
}

const good = { name: "A <b>", email: "a@b.co", message: "An app & a site", campaign: "website" };

test("a good request is posted to Slack, with special characters made safe", async () => {
  const sent = fakeSlack();
  assert.equal(await send(good), 200);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, "https://slack.test/hook");
  assert.match(sent[0].text, /A &lt;b&gt;/);
  assert.match(sent[0].text, /An app &amp; a site/);
});

test("a spam robot gets a normal answer and nothing is posted", async () => {
  const sent = fakeSlack();
  assert.equal(await send({ ...good, company_site: "spam" }), 200);
  assert.equal(sent.length, 0);
});

test("bad requests are refused", async () => {
  fakeSlack();
  assert.equal(await send(good, "GET"), 405);
  assert.equal(await send({ ...good, email: "not an email" }), 400);
  assert.equal(await send({ ...good, message: " " }), 400);
  assert.equal(await send({ ...good, audio: "x".repeat(4_000_001) }), 413);
});

test("the visitor gets an error when the request reached nobody", async () => {
  assert.equal(await send(good), 502); // nothing is set up
  fakeSlack(false);
  assert.equal(await send(good), 502); // Slack refused it
});

test("a voice note without a message is refused when it cannot be saved", async () => {
  fakeSlack();
  assert.equal(await send({ ...good, message: "", audio: "data:audio/webm;codecs=opus;base64,AAAA" }), 502);
});

test("the voice note text is read correctly", () => {
  const audio = parseAudio("data:audio/webm;codecs=opus;base64,AAAA");
  assert.deepEqual([audio.type, audio.ext, audio.bytes.length], ["audio/webm", "webm", 3]);
  assert.equal(parseAudio("data:audio/mp4;base64,AAAA").ext, "m4a");
  assert.equal(parseAudio("data:text/html;base64,AAAA"), null);
  assert.equal(parseAudio(undefined), null);
});
