export type ImportStage = "idle" | "pending" | "running" | "failed" | "complete";
export type ImportNotificationPermission = "off" | "enabled" | "denied" | "unsupported";

export function reportImportStage({active,error,reading,metadata,ready,hasData}:{active:boolean;error:boolean;reading:boolean;metadata:"idle"|"loading"|"done"|"error";ready:boolean;hasData:boolean}):ImportStage {
  if(!active)return "idle";
  if(error||metadata==="error")return "failed";
  if(reading||metadata==="loading")return "running";
  return ready&&metadata==="done"&&hasData?"complete":"pending";
}

/** A phase transition is not completion: only the final, successful report qualifies. */
export function createImportCompletionGate() {
  let armed = false;
  return (stage: ImportStage) => {
    if (stage === "running") armed = true;
    if (stage === "failed" || stage === "idle") armed = false;
    if (stage !== "complete" || !armed) return false;
    armed = false;
    return true;
  };
}

export function importNotificationPermission(): ImportNotificationPermission {
  // Mobile browsers require a service worker / installed web app for reliable
  // system notifications. This local-first page does not claim that capability.
  const mobile = typeof navigator !== "undefined" && (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
  if (typeof Notification === "undefined" || globalThis.isSecureContext === false || mobile) return "unsupported";
  return Notification.permission === "denied" ? "denied" : "off";
}

/** Call only from the user's notification button, while its click gesture is active. */
export async function requestImportNotifications(): Promise<ImportNotificationPermission> {
  const available = importNotificationPermission();
  if (available !== "off") return available;
  try {
    const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    return permission === "granted" ? "enabled" : permission === "denied" ? "denied" : "off";
  } catch { return "unsupported"; }
}

export function sendImportNotification(language: "zh" | "en"): boolean {
  if (importNotificationPermission() !== "off" || Notification.permission !== "granted") return false;
  try {
    const notification = new Notification(language === "zh" ? "你的听歌报告已准备好" : "Your listening report is ready", {
      body: language === "zh" ? "月份数据、曲风与封面已读取完成，回到 zmusicstats 查看。" : "Monthly data, genres and artwork are ready. Return to zmusicstats to explore.",
      tag: "zmusicstats-report-ready",
      icon: "/favicon.svg",
    });
    notification.onclick = () => { window.focus(); notification.close(); };
    return true;
  } catch { return false; }
}
