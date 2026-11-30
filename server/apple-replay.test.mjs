import test from "node:test";
import assert from "node:assert/strict";
import { createAdapters, parseAppleReplay } from "./adapters.mjs";

const fixture = () => ({ data: [{ type: "music-summaries", id: "latest", attributes: { period: "year", year: 2025 }, views: {
  "top-songs": { data: [{ id: "summary-song", relationships: { song: { data: [{ type: "songs", id: "1", attributes: { name: "Test song", artistName: "Test artist", artwork: { url: "https://is1-ssl.mzstatic.com/image/{w}x{h}.jpg" } } }] } } }] },
} }] });

test("Replay retains Apple's actual year and ranking, without inventing plays or listening hours", () => {
  const [summary] = parseAppleReplay(fixture());
  assert.equal(summary.year, 2025);
  assert.equal(summary.period, "year");
  assert.equal(summary.songs.items[0].rank, 1);
  assert.equal(summary.songs.items[0].title, "Test song");
  assert.equal(summary.songs.items[0].artworkUrl, "https://is1-ssl.mzstatic.com/image/512x512.jpg");
  assert.ok(!("count" in summary.songs.items[0]));
  assert.ok(!("listenSeconds" in summary));
});

test("Replay distinguishes no eligible year from a malformed or monthly response", () => {
  assert.deepEqual(parseAppleReplay({ data: [] }), []);
  assert.throws(() => parseAppleReplay({}), { code: "APPLE_REPLAY_INVALID" });
  const data = fixture(); data.data[0].attributes.period = "month";
  assert.throws(() => parseAppleReplay(data), { code: "APPLE_REPLAY_INVALID" });
});

test("Replay marks incomplete details and pagination without silently calling them a full ranking", () => {
  const data = fixture(); data.data[0].views["top-songs"].data.push({ id: "no-details" });
  data.data[0].views["top-songs"].next = "/v1/me/music-summaries/latest/view/top-songs?offset=1";
  const [summary] = parseAppleReplay(data);
  assert.equal(summary.songs.returned, 2); assert.equal(summary.songs.items.length, 1); assert.equal(summary.songs.hasMore, true);
});

test("Replay uses official latest-year scope and sends user credentials only in headers", async () => {
  const token = `${Buffer.from(JSON.stringify({ alg: "ES256", kid: "FIXTURE" })).toString("base64url")}.${Buffer.from(JSON.stringify({ iss: "FIXTURE", exp: Math.floor(Date.now()/1000) + 86400 })).toString("base64url")}.fixture`;
  const adapters = createAdapters({ appleDeveloperToken: token }, async (url, options) => {
    assert.equal(url.pathname, "/v1/me/music-summaries");
    assert.equal(url.searchParams.get("filter[year]"), "latest");
    assert.equal(url.searchParams.get("views"), "top-songs,top-artists,top-albums");
    assert.equal(options.headers["Music-User-Token"], "fixture-user-token");
    assert.ok(!url.href.includes("fixture-user-token"));
    return Response.json(fixture());
  });
  const result = await adapters.appleReplay({ kind: "musickit", secret: "fixture-user-token" });
  assert.equal(result.summaries[0].year, 2025);
});
