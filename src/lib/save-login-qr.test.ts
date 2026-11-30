import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { loginQrFile, saveLoginQr } from "./save-login-qr.ts";

const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0ocAAAAASUVORK5CYII=";

function replaceGlobal(t: TestContext, name: string, value: unknown) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, name, previous);
    else Reflect.deleteProperty(globalThis, name);
  });
}

test("native save is invoked before yielding the tap gesture and preserves the QR image", async t => {
  let shared: ShareData | undefined;
  let finish!: () => void;
  const pending = new Promise<void>(resolve => { finish = resolve; });
  replaceGlobal(t, "navigator", {
    canShare: ({ files }: ShareData) => files?.[0]?.type === "image/png",
    share: (data: ShareData) => { shared = data; return pending; },
  });
  const result = saveLoginQr(png);
  assert.ok(shared, "share must happen synchronously while the tap gesture is active");
  assert.equal(shared.files?.[0]?.name, "zmusicstats-netease-login.png");
  assert.deepEqual(Buffer.from(await shared.files![0].arrayBuffer()), Buffer.from(png.split(",")[1], "base64"));
  finish();
  assert.equal(await result, "shared");
});

test("cancelling native save does not silently start a download", async t => {
  replaceGlobal(t, "navigator", {
    canShare: () => true,
    share: () => Promise.reject(new DOMException("Cancelled", "AbortError")),
  });
  assert.equal(await saveLoginQr(png), "cancelled");
});

test("unsupported file sharing downloads a PNG and releases its temporary URL", async t => {
  let clicks = 0, removed = false, appended = false;
  const link = { href: "", download: "", click: () => { clicks++; }, remove: () => { removed = true; } };
  replaceGlobal(t, "navigator", { canShare: () => false });
  replaceGlobal(t, "document", {
    createElement: (tag: string) => { assert.equal(tag, "a"); return link; },
    body: { appendChild: (node: unknown) => { assert.equal(node, link); appended = true; } },
  });
  t.mock.method(URL, "createObjectURL", (file: Blob) => {
    assert.equal(file.type, "image/png");
    return "blob:qr-save-test";
  });
  const revoke = t.mock.method(URL, "revokeObjectURL", () => {});
  t.mock.timers.enable({ apis: ["setTimeout"] });
  assert.equal(await saveLoginQr(png), "downloaded");
  assert.equal(link.href, "blob:qr-save-test");
  assert.equal(link.download, "zmusicstats-netease-login.png");
  assert.equal(clicks, 1);
  assert.ok(appended && removed);
  assert.equal(revoke.mock.callCount(), 0);
  t.mock.timers.tick(10000);
  assert.deepEqual(revoke.mock.calls[0].arguments, ["blob:qr-save-test"]);
});

test("native save failures use a clear stable error without revealing system details", async t => {
  replaceGlobal(t, "navigator", {
    canShare: () => true,
    share: () => Promise.reject(new Error("Private system detail")),
  });
  await assert.rejects(saveLoginQr(png), { message: "QR_SAVE_FAILED" });
});

test("invalid image payloads are rejected before a save menu can open", () => {
  for (const value of ["https://example.com/private.png", "data:image/png;base64,", "data:image/png;base64,???", "data:text/html;base64,YQ=="]) {
    assert.throws(() => loginQrFile(value), { message: "QR_SAVE_FAILED" });
  }
});
