export type QrSaveResult = "shared" | "downloaded" | "cancelled";

/** Build the image synchronously so the native save/share sheet retains the tap gesture. */
export function loginQrFile(dataUrl: string): File {
  const prefix = "data:image/png;base64,";
  if (!dataUrl.startsWith(prefix) || dataUrl.length > 4_000_000) throw new Error("QR_SAVE_FAILED");
  try {
    const binary = atob(dataUrl.slice(prefix.length));
    if (!binary.length) throw new Error("Empty QR image");
    return new File([Uint8Array.from(binary, char => char.charCodeAt(0))], "zmusicstats-netease-login.png", { type: "image/png" });
  } catch { throw new Error("QR_SAVE_FAILED"); }
}

export async function saveLoginQr(dataUrl: string): Promise<QrSaveResult> {
  try {
    const file = loginQrFile(dataUrl);
    if (navigator.share && navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file] });
      // A completed share does not prove the user chose Photos. The UI still asks them to check.
      return "shared";
    }
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url; link.download = file.name;
    document.body.appendChild(link);
    try { link.click(); } finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000); }
    return "downloaded";
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") return "cancelled";
    throw new Error("QR_SAVE_FAILED");
  }
}
