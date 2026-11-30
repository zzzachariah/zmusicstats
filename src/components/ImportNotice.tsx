import { Bell, BellRing, LoaderCircle } from "lucide-react";
import type { ImportNotificationPermission } from "../lib/import-notifications";

export function ImportNotice({language,permission,requesting,onToggle}:{language:"zh"|"en";permission:ImportNotificationPermission;requesting:boolean;onToggle:()=>void}) {
  const zh=language==="zh";
  const unavailable=permission==="unsupported"||permission==="denied";
  return <div className="import-background-note">
    <p>{zh?"可以切换标签页，读取会继续。手机系统可能暂停后台页面，已读数据会保留，回来后可继续；请勿关闭浏览器或清除网站数据。":"You can switch tabs while reading continues. Your phone may pause background pages; retrieved data is saved so you can resume on return. Keep the browser open and don’t clear site data."}</p>
    <button type="button" className="small-button" disabled={requesting||unavailable} aria-pressed={permission==="enabled"} onClick={onToggle}>
      {requesting?<LoaderCircle size={14} className="loading-spin" aria-hidden="true"/>:permission==="enabled"?<BellRing size={14} aria-hidden="true"/>:<Bell size={14} aria-hidden="true"/>}
      {requesting?(zh?"等待通知权限…":"Waiting for permission…"):permission==="enabled"?(zh?"完成通知已开启":"Completion notification on"):zh?"完成时通知我":"Notify me when ready"}
    </button>
    {unavailable&&<p className="import-notification-fallback" role="status">{permission==="denied"?(zh?"通知权限已关闭，完成后会在网页提示。":"Notifications are blocked. A completion message will appear on this page."):(zh?"当前浏览器暂不支持系统通知，完成后会在网页提示。":"System notifications aren’t supported here. A completion message will appear on this page.")}</p>}
  </div>;
}
