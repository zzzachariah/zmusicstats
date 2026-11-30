import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { PLATFORM_META, type Locale, type ReportInput } from "../lib/report";
import { monthlyTrackSources, type MonthlySourceIssue, type MonthlySourceStatus, type SourceMonth } from "../lib/monthly-sources";
import { PlatformIcon } from "./PlatformIcon";
import { useRecordDisclosure, RECORD_CLOSE_MS } from "../lib/use-record-disclosure";
import "./track-details.css";
import "./monthly-source-calendar.css";

interface Props {
  inputs: readonly ReportInput[];
  selectedMonths: readonly string[];
  issues: readonly MonthlySourceIssue[];
  language: Locale;
  active: boolean;
}
interface Position { left: number; top: number; diameter: number; originX: number; originY: number; revealRadius: number }
const statusCopy: Record<MonthlySourceStatus, [string, string]> = {
  available: ["已读取", "Retrieved"], partial: ["部分已读取", "Partial sample"], empty: ["零样本", "No samples"],
  unavailable: ["未提供", "Unavailable"], unread: ["未读取", "Not read"], unconfirmed: ["月份未确认", "Month unverified"],
  failed: ["需重试", "Retry needed"], unselected: ["未选择", "Not selected"],
};
const formatMonth = (month: string, language: Locale) => new Intl.DateTimeFormat(language === "zh" ? "zh-CN" : "en", { year: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${month}-15T12:00:00Z`));
const platformName = (id: SourceMonth["sources"][number]["id"], zh: boolean) => zh ? PLATFORM_META[id].name : id === "netease" ? "NetEase Music" : PLATFORM_META[id].nameEn;

function MonthRing({ month }: { month: SourceMonth }) {
  let offset = 0;
  return <svg viewBox="0 0 80 80" fill="none" aria-hidden="true">
    <circle className="source-month-disc" cx="40" cy="40" r="34" />
    <circle className="source-month-groove" cx="40" cy="40" r="27" />
    <circle className="source-month-groove" cx="40" cy="40" r="30" />
    <circle className="source-month-track" cx="40" cy="40" r="36" pathLength="100" />
    {month.sources.filter(source => source.percentage !== null && source.percentage > 0).map(source => {
      const start = offset; offset += source.percentage!;
      return <circle key={source.id} className="source-month-segment" cx="40" cy="40" r="36" pathLength="100" stroke={source.color}
        strokeDasharray={`${source.percentage} ${100 - source.percentage!}`} strokeDashoffset={-start} transform="rotate(-90 40 40)" />;
    })}
    <circle className="source-month-intent" cx="40" cy="40" r="39" pathLength="100" transform="rotate(-90 40 40)" />
  </svg>;
}

/** Monthly records use verified month snapshots, not the report's merged unique-song list. */
export function MonthlySourceCalendar({ inputs, selectedMonths, issues, language, active }: Props) {
  const zh = language === "zh";
  const calendar = useMemo(() => monthlyTrackSources(inputs, selectedMonths, issues), [inputs, selectedMonths, issues]);
  const [chosenYear, setChosenYear] = useState("");
  const year = calendar.years.includes(chosenYear) ? chosenYear : calendar.years[0] ?? "";
  const months = calendar.months.filter(month => month.month.startsWith(`${year}-`));
  const yearIndex = calendar.years.indexOf(year);
  const id = useId();
  const triggers = useRef(new Map<string, HTMLButtonElement>());
  const panel = useRef<HTMLDivElement>(null);
  const opening = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const closing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const ignoreNextFocus = useRef(false);
  const pointerActivation = useRef(false);
  const focusPanel = useRef(false);
  const disclosure = useRecordDisclosure<string>();
  const openMonth = disclosure.value;
  const [arming, setArming] = useState<string | null>(null);
  const [position, setPosition] = useState<Position | null>(null);
  const [hoverCapable, setHoverCapable] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.("(hover: hover) and (pointer: fine)").matches);
  const detail = active ? months.find(month => month.selected && month.month === openMonth) : undefined;
  const status = (value: MonthlySourceStatus) => statusCopy[value][zh ? 0 : 1];
  const instruction = hoverCapable ? zh ? "停留片刻，展开每月唱片" : "Hover a moment to unfold a month" : zh ? "点击月份，展开唱片详情" : "Tap a month to unfold its record";
  const definition = zh ? "按已读取月榜中的曲目数计算。同一首歌在不同平台分别计数，不是播放次数或听歌时长占比；未提供不等于零。时长优先采用平台实际值，≈ 为已读榜单样本估算。" : "Shares count tracks in retrieved monthly rankings. A song counts separately on each platform. These are not play-count or listening-time shares; unavailable does not mean zero. Time uses reported totals when available; ≈ marks a ranking-sample estimate.";

  const clearTimers = () => { clearTimeout(opening.current); clearTimeout(closing.current); };
  const close = (returnFocus = false) => {
    clearTimers(); setArming(null); disclosure.hide(); focusPanel.current = false;
    const trigger = openMonth ? triggers.current.get(openMonth) : null;
    if (returnFocus && trigger && document.activeElement !== trigger) {
      ignoreNextFocus.current = true; trigger.focus({ preventScroll: true });
    }
  };
  const show = (month: string, keyboard = false) => {
    clearTimers(); setArming(null); focusPanel.current = keyboard;
    if (openMonth !== month) setPosition(null);
    disclosure.show(month);
    if (openMonth === month && keyboard) panel.current?.focus({ preventScroll: true });
  };
  const beginHover = (month: string) => {
    clearTimers();
    if (openMonth === month && disclosure.open) return;
    setArming(month);
    opening.current = setTimeout(() => show(month), 600);
  };
  const endHover = () => {
    clearTimers(); setArming(null);
    const focused = document.activeElement;
    if (focused && (panel.current?.contains(focused) || (openMonth && triggers.current.get(openMonth)?.contains(focused)))) return;
    closing.current = setTimeout(() => close(), 190);
  };
  const leaveFocus = (next: EventTarget | null) => {
    if (next instanceof Node && (panel.current?.contains(next) || (openMonth && triggers.current.get(openMonth)?.contains(next)))) return;
    clearTimers(); setArming(null);
    closing.current = setTimeout(() => close(), 190);
  };
  const selectYear = (value: string) => { close(); setChosenYear(value); };

  useEffect(() => () => { clearTimeout(opening.current); clearTimeout(closing.current); }, []);
  useEffect(() => {
    const media = window.matchMedia?.("(hover: hover) and (pointer: fine)");
    if (!media) return;
    const changed = () => setHoverCapable(media.matches);
    media.addEventListener("change", changed);
    return () => media.removeEventListener("change", changed);
  }, []);
  useEffect(() => { if (!active) close(); }, [active]);
  useEffect(() => { if (openMonth && !months.some(month => month.selected && month.month === openMonth)) close(); }, [openMonth, year, selectedMonths]);
  useEffect(() => {
    const currentMonth = detail?.month ?? arming;
    if (!currentMonth) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !panel.current?.contains(event.target) && !triggers.current.get(currentMonth)?.contains(event.target)) close();
    };
    const keyboard = (event: KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); close(true); } };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", keyboard);
    return () => { document.removeEventListener("pointerdown", outside, true); document.removeEventListener("keydown", keyboard); };
  }, [detail?.month, arming]);
  useLayoutEffect(() => {
    if (!detail) return;
    let frame = 0;
    const place = () => {
      const trigger = triggers.current.get(detail.month);
      if (!trigger || !panel.current) return;
      const anchor = trigger.getBoundingClientRect(), viewport = window.visualViewport;
      const width = viewport?.width ?? window.innerWidth, height = viewport?.height ?? window.innerHeight;
      const x = viewport?.offsetLeft ?? 0, y = viewport?.offsetTop ?? 0;
      if (anchor.bottom < y || anchor.top > y + height || anchor.right < x || anchor.left > x + width) { close(); return; }
      const diameter = Math.max(80, Math.min(196, width - 24, height - 64));
      const anchorX = anchor.left + anchor.width / 2, anchorY = anchor.top + anchor.height / 2;
      const left = Math.max(x + 12, Math.min(anchorX - diameter / 2, x + width - diameter - 12));
      const top = Math.max(y + 52, Math.min(anchorY - diameter / 2, y + height - diameter - 12));
      const originX = anchorX - left, originY = anchorY - top;
      const next: Position = { left, top, diameter, originX, originY, revealRadius: Math.ceil(diameter / 2 + Math.hypot(originX - diameter / 2, originY - diameter / 2)) };
      setPosition(current => current && Object.keys(next).every(key => current[key as keyof Position] === next[key as keyof Position]) ? current : next);
    };
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(place); };
    place();
    if (focusPanel.current) { panel.current?.focus({ preventScroll: true }); focusPanel.current = false; }
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, { capture: true, passive: true });
    window.visualViewport?.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("scroll", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", schedule); window.removeEventListener("scroll", schedule, true);
      window.visualViewport?.removeEventListener("resize", schedule); window.visualViewport?.removeEventListener("scroll", schedule);
    };
  }, [detail?.month]);

  const popoverStyle = position ? {
    left: position.left, top: position.top, width: position.diameter, height: position.diameter,
    "--month-source-scale": position.diameter / 196,
    "--record-close-duration": `${RECORD_CLOSE_MS}ms`, "--record-rest-scale": .34, "--radial-origin-x": `${position.originX}px`, "--radial-origin-y": `${position.originY}px`, "--radial-reveal-radius": `${position.revealRadius}px`,
  } as CSSProperties : { visibility: "hidden" as const };
  return <div className="source-calendar">
    <div className="source-calendar-toolbar">
      <div className="source-calendar-years">
        <button type="button" disabled={yearIndex >= calendar.years.length - 1} onClick={() => selectYear(calendar.years[yearIndex + 1])} aria-label={zh ? "上一个已选年份" : "Previous selected year"}><ChevronLeft size={17} /></button>
        <label><span className="track-details-sr-only">{zh ? "选择年份" : "Choose a year"}</span><select value={year} onChange={event => selectYear(event.target.value)}>{calendar.years.map(value => <option key={value} value={value}>{value}</option>)}</select></label>
        <button type="button" disabled={yearIndex <= 0} onClick={() => selectYear(calendar.years[yearIndex - 1])} aria-label={zh ? "下一个已选年份" : "Next selected year"}><ChevronRight size={17} /></button>
      </div>
      <span className="source-calendar-instruction">{instruction}</span>
    </div>
    <div className="source-calendar-grid" role="group" aria-label={zh ? `${year} 年曲目来源日历` : `${year} track-source calendar`}>
      {months.map(month => {
        const label = formatMonth(month.month, language), number = Number(month.month.slice(5));
        const sample = month.total === null ? status(month.status)
          : zh ? `${month.total.toLocaleString("zh-CN")} 条${month.status === "partial" ? " · 部分" : month.status === "failed" ? " · 需重试" : "样本"}`
          : `${month.total.toLocaleString("en")} ${month.status === "partial" ? "· partial" : month.status === "failed" ? "· retry" : "tracks"}`;
        return <div key={month.month} className={`source-calendar-cell is-${month.status}`}>
          <button type="button" ref={node => { if (node) triggers.current.set(month.month, node); else triggers.current.delete(month.month); }}
            className={`source-month-button${arming === month.month ? " is-arming" : ""}${openMonth === month.month && disclosure.open ? " is-open" : ""}`}
            disabled={!month.selected} aria-label={`${label} · ${sample}`} aria-haspopup="dialog" aria-expanded={disclosure.open && detail?.month === month.month} aria-controls={detail?.month === month.month ? id : undefined}
            onPointerEnter={event => { if (hoverCapable && event.pointerType !== "touch") beginHover(month.month); }}
            onPointerLeave={event => { if (event.pointerType !== "touch") { pointerActivation.current = false; endHover(); } }}
            onPointerDown={() => { pointerActivation.current = true; }} onPointerCancel={() => { pointerActivation.current = false; }}
            onFocus={() => { if (ignoreNextFocus.current) { ignoreNextFocus.current = false; return; } if (!pointerActivation.current) beginHover(month.month); }}
            onBlur={event => leaveFocus(event.relatedTarget)}
            onClick={event => { const keyboard = event.detail === 0; pointerActivation.current = false; if (openMonth === month.month && disclosure.open && !keyboard) close(); else show(month.month, keyboard); }}>
            <MonthRing month={month} /><span className="source-month-number">{String(number).padStart(2, "0")}</span>
          </button>
          <span className="source-month-name">{zh ? `${number} 月` : new Intl.DateTimeFormat("en", { month: "short", timeZone: "UTC" }).format(new Date(`${month.month}-15T12:00:00Z`))}</span>
          <span className="source-month-samples">{sample}</span>
        </div>;
      })}
    </div>
    <div className="source-calendar-legend" aria-label={zh ? "平台颜色" : "Platform colors"}>{calendar.platforms.map(platform => <span key={platform}><i style={{ background: PLATFORM_META[platform].color }} /><PlatformIcon platform={platform} size={16} />{platformName(platform, zh)}</span>)}</div>
    <p className="source-calendar-note">{definition}</p>
    {detail && typeof document !== "undefined" ? createPortal(
      <div key={detail.month} ref={panel} id={id} role="dialog" aria-modal="false" aria-labelledby={`${id}-title`} aria-describedby={`${id}-definition`} tabIndex={-1} inert={disclosure.closing}
        className={`track-details-popover month-source-popover${position ? " is-positioned" : ""}${disclosure.closing ? " is-closing" : ""}`} style={popoverStyle} lang={zh ? "zh-CN" : "en"}
        onPointerEnter={event => { if (event.pointerType !== "touch") clearTimeout(closing.current); }} onPointerLeave={event => { if (event.pointerType !== "touch") endHover(); }}
        onFocus={() => clearTimeout(closing.current)} onBlur={event => leaveFocus(event.relatedTarget)}>
        <button type="button" className="track-details-close" aria-label={zh ? "关闭月份详情" : "Close month details"} onClick={() => close(true)}><X size={15} /></button>
        <div className="track-details-surface">
          <div className="track-details-platter" aria-hidden="true" />
          <div className={`month-source-stage has-${detail.sources.length}-sources`}>
            <div className="month-source-center">
              <MonthRing month={detail} />
              <h3 id={`${id}-title`} className="track-details-sr-only">{formatMonth(detail.month, language)}</h3>
              <span className="source-month-number">{detail.month.slice(5)}</span>
            </div>
            {detail.sources.map((source, index) => {
              const time = source.time;
              const hours = time?.seconds == null ? null : time.seconds / 3600;
              const value = hours === null ? (zh ? "暂无时长" : "No time data")
                : `${time?.kind === "estimated" ? "≈" : ""}${hours > 0 && hours < .1 ? "<0.1" : new Intl.NumberFormat(zh ? "zh-CN" : "en", { maximumFractionDigits: 1 }).format(hours)} ${zh ? "小时" : "h"}`;
              return <div key={source.id} className={`month-source-orbit source-${index} radial-reveal`} style={{ "--source-ink": source.color } as CSSProperties}>
                <span className="month-source-share" title={`${platformName(source.id, zh)} · ${status(source.status)}`}>
                  <PlatformIcon platform={source.id} size={17} />
                  <span className="track-details-sr-only">{platformName(source.id, zh)} </span>
                  <strong>{source.percentage !== null ? `${source.percentage.toFixed(1)}%` : "—"}</strong>
                </span>
                <span className="month-source-time" title={time?.notice[language] ?? value}>{value}</span>
                <span className="track-details-sr-only">{status(source.status)} · {time?.notice[language]}</span>
              </div>;
            })}
            <span id={`${id}-definition`} className="track-details-sr-only">{definition}</span>
          </div>
        </div>
      </div>, document.body,
    ) : null}
  </div>;
}
