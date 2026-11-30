import { useEffect, useRef, useState } from "react";
import { createImportCompletionGate, importNotificationPermission, requestImportNotifications, sendImportNotification, type ImportNotificationPermission, type ImportStage } from "./import-notifications";

const preferenceKey = "zmusicstats-import-notification";

export function useImportNotification(stage: ImportStage, language: "zh" | "en", onComplete: (message: string) => void) {
  const [permission, setPermission] = useState<ImportNotificationPermission>(() => {
    const available = importNotificationPermission();
    try { return available === "off" && Notification.permission === "granted" && sessionStorage.getItem(preferenceKey) === "enabled" ? "enabled" : available; }
    catch { return available; }
  });
  const [requesting, setRequesting] = useState(false);
  const gate = useRef(createImportCompletionGate());
  const callback = useRef(onComplete); callback.current = onComplete;
  const pendingPageNotice = useRef("");
  const enable = async () => {
    if (permission === "enabled") {
      setPermission("off");
      try { sessionStorage.removeItem(preferenceKey); } catch { /* optional preference */ }
      return;
    }
    setRequesting(true);
    const result = await requestImportNotifications();
    setPermission(result);setRequesting(false);
    try { if (result === "enabled") sessionStorage.setItem(preferenceKey,"enabled"); } catch { /* optional preference */ }
  };
  useEffect(() => {
    if (stage === "running" || stage === "failed" || stage === "idle") pendingPageNotice.current = "";
    if (!gate.current(stage)) return;
    const message = language === "zh" ? "读取完成，你的听歌报告已准备好。" : "Import complete. Your listening report is ready.";
    callback.current(message);
    if (document.visibilityState !== "visible") pendingPageNotice.current = message;
    if (permission === "enabled" && !sendImportNotification(language)) setPermission("unsupported");
  }, [stage,language,permission]);
  useEffect(() => {
    const visible = () => {
      if (document.visibilityState === "visible" && pendingPageNotice.current) {
        callback.current(pendingPageNotice.current);pendingPageNotice.current="";
      }
    };
    document.addEventListener("visibilitychange",visible);window.addEventListener("pageshow",visible);
    return () => {document.removeEventListener("visibilitychange",visible);window.removeEventListener("pageshow",visible);};
  },[]);
  return { permission, requesting, enable };
}
