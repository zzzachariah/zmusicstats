import { connectionResponseError } from "./connection-errors.ts";

export interface MusicKitInstance {
  authorize(): Promise<string | undefined>;
  musicUserToken?: string;
}
interface MusicKitAPI {
  configure(options: {
    developerToken: string;
    app: { name: string; build: string };
  }): Promise<MusicKitInstance> | MusicKitInstance;
  getInstance(): MusicKitInstance;
}
declare global {
  interface Window {
    MusicKit?: MusicKitAPI;
  }
}

let preparation: Promise<MusicKitInstance> | null = null;

export function prepareAppleMusic(): Promise<MusicKitInstance> {
  if (preparation) return preparation;
  preparation = (async () => {
    // The cloud API requires a same-origin session before returning MusicKit config.
    const session = await fetch("/api/connections", { signal: AbortSignal.timeout(30000) });
    if (!session.ok) throw await connectionResponseError(session, "CLOUD_SERVICE_UNAVAILABLE");
    const response = await fetch("/api/auth/apple/config", { signal: AbortSignal.timeout(45000) });
    if (!response.ok) throw await connectionResponseError(response,"APPLE_NOT_CONFIGURED");
    const config = await response.json();
    if (typeof config.developerToken !== "string" || !config.developerToken)
      throw new Error("APPLE_NOT_CONFIGURED");
    if (!window.MusicKit)
      await new Promise<void>((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "https://js-cdn.music.apple.com/musickit/v3/musickit.js";
        script.async = true;
        const cleanup = () => {
          clearTimeout(timeout);
          document.removeEventListener("musickitloaded", onReady);
        };
        const onReady = () => {
          cleanup();
          resolve();
        };
        const timeout = setTimeout(() => {
          cleanup();
          script.remove();
          reject(new Error("APPLE_SDK_TIMEOUT"));
        }, 15000);
        document.addEventListener("musickitloaded", onReady, { once: true });
        script.onerror = () => {
          cleanup();
          script.remove();
          reject(new Error("APPLE_SDK_FAILED"));
        };
        document.head.appendChild(script);
      });
    if (!window.MusicKit) throw new Error("APPLE_SDK_FAILED");
    const configured = Promise.resolve(window.MusicKit.configure({
      developerToken: config.developerToken,
      app: { name: "zmusicstats", build: "0.1.0" },
    }));
    let configureTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([configured, new Promise<never>((_, reject) => {
        configureTimer = setTimeout(() => reject(new Error("APPLE_SDK_TIMEOUT")), 20000);
      })]);
    } finally { clearTimeout(configureTimer); }
  })().catch((error) => {
    preparation = null;
    throw error;
  });
  return preparation;
}

/** Do not await preparation here: authorize must run directly in the click gesture. */
export async function connectAppleMusic(
  instance: MusicKitInstance,
  onAuthorized?: () => void,
  signal?: AbortSignal,
): Promise<void> {
  signal?.throwIfAborted();
  let authorized: string | undefined;
  try { authorized = await instance.authorize(); }
  catch (error) { throw appleAuthorizationError(error); }
  signal?.throwIfAborted();
  const musicUserToken = authorized || instance.musicUserToken;
  if (!musicUserToken) throw new Error("APPLE_AUTH_CANCELLED");
  onAuthorized?.();
  const response = await fetch("/api/auth/apple/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ musicUserToken }),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(45000)]) : AbortSignal.timeout(45000),
  });
  if (!response.ok) throw await connectionResponseError(response,"APPLE_AUTH_FAILED");
}

/** SDK errors may contain account or token details. Only expose our fixed error codes. */
export function appleAuthorizationError(error: unknown): Error {
  const code = error && typeof error === "object" && "name" in error ? String(error.name) : "";
  if (["AUTHORIZATION_CANCELLED", "AUTHORIZATION_CANCELED", "AbortError"].includes(code)) return new Error("APPLE_AUTH_CANCELLED");
  if (code === "NOT_SUPPORTED") return new Error("APPLE_BROWSER_UNSUPPORTED");
  return new Error("APPLE_AUTH_FAILED");
}
