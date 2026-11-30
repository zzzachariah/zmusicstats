import test from "node:test";
import assert from "node:assert/strict";
import { appleAuthorizationError, connectAppleMusic, prepareAppleMusic } from "./apple-music.ts";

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

test("cancelling Apple sign-in prevents a late SDK response from connecting the account", async t => {
  let complete!: (token: string) => void;
  const token = new Promise<string>(resolve => { complete = resolve; });
  const controller = new AbortController();
  const request = t.mock.method(globalThis, "fetch", async () => Response.json({ state: "connected" }));
  const onAuthorized = t.mock.fn();
  const pending = connectAppleMusic({ authorize: () => token }, onAuthorized, controller.signal);
  controller.abort(); complete("late-user-token");
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal(request.mock.callCount(), 0);
  assert.equal(onAuthorized.mock.callCount(), 0);
});

test("an already cancelled Apple action never opens a sign-in window", async () => {
  const controller = new AbortController(); controller.abort();
  let opened = false;
  await assert.rejects(connectAppleMusic({ authorize: async () => { opened = true; return "fixture-token"; } }, undefined, controller.signal), { name: "AbortError" });
  assert.equal(opened, false);
});

test("a stalled MusicKit configuration times out and can be prepared again", async t => {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  let configuring!: () => void;
  const started = new Promise<void>(resolve => { configuring = resolve; });
  const instance = { authorize: async () => "fixture-token" };
  const sdk = { configure: () => { configuring(); return new Promise<typeof instance>(() => {}); } };
  Object.defineProperty(globalThis, "window", { configurable: true, value: { MusicKit: sdk } });
  t.after(() => { if (previousWindow) Object.defineProperty(globalThis, "window", previousWindow); else Reflect.deleteProperty(globalThis, "window"); });
  t.mock.method(globalThis, "fetch", async (url: string | URL | Request) => Response.json(String(url).endsWith("config") ? { developerToken: "fixture-developer-token" } : { providers: [] }));
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const pending = prepareAppleMusic();
  await started;
  t.mock.timers.tick(20001);
  await assert.rejects(pending, /APPLE_SDK_TIMEOUT/);
  sdk.configure = async () => instance;
  assert.equal(await prepareAppleMusic(), instance);
});
