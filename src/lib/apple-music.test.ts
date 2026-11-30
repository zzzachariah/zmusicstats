import test from "node:test";
import assert from "node:assert/strict";
import { appleAuthorizationError, connectAppleMusic } from "./apple-music.ts";

test("Apple authorization starts synchronously in the user gesture, then validates the token", async t => {
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string | URL | Request, init?: RequestInit) => {
    calls.push("validate");
    assert.equal(JSON.parse(String(init?.body)).musicUserToken, "test-user-token");
    return Response.json({ state: "connected" });
  });
  const connecting = connectAppleMusic({ authorize: () => { calls.push("authorize"); return Promise.resolve("test-user-token"); } }, () => calls.push("authorized"));
  assert.deepEqual(calls, ["authorize"]);
  await connecting;
  assert.deepEqual(calls, ["authorize", "authorized", "validate"]);
});

test("a missing Apple user token is not sent to the backend", async t => {
  const request = t.mock.method(globalThis, "fetch", async () => Response.json({}));
  await assert.rejects(connectAppleMusic({ authorize: async () => undefined }), /APPLE_AUTH_CANCELLED/);
  assert.equal(request.mock.callCount(), 0);
});

test("Apple SDK failures never surface raw account details or tokens", async () => {
  assert.equal(appleAuthorizationError({ name: "AUTHORIZATION_CANCELLED", message: "private" }).message, "APPLE_AUTH_CANCELLED");
  await assert.rejects(connectAppleMusic({ authorize: async () => { throw new Error("private-user-token"); } }), /^Error: APPLE_AUTH_FAILED$/);
});

test("backend authorization rejection is not mistaken for a connected account", async t => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ error: { code: "CONNECTION_EXPIRED" } }, { status: 401 }));
  await assert.rejects(connectAppleMusic({ authorize: async () => "test-user-token" }), /CONNECTION_EXPIRED/);
});
