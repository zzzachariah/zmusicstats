import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, LoaderCircle, RefreshCw } from "lucide-react";
import { connectAppleMusic, prepareAppleMusic, type MusicKitInstance } from "../lib/apple-music";
import { connectionErrorMessage, connectionResponseError } from "../lib/connection-errors";
import type { TrackInput } from "../lib/report";
import "./apple-music-debug.css";

type Stage = "preparing" | "ready" | "authorizing" | "verifying" | "connected" | "reading" | "complete";
type ReplayView = { returned: number; hasMore: boolean; items: { id: string; rank: number; title: string; artist: string; artworkUrl?: string }[] };
type Replay = { year: number; period: "year"; songs: ReplayView; artists: ReplayView; albums: ReplayView };

/** Opt-in diagnostics. Normal onboarding keeps Apple marked unavailable until verified. */
export default function AppleMusicDebug() {
  const [language, setLanguage] = useState<"zh" | "en">("zh");
  const zh = language === "zh";
  const [stage, setStage] = useState<Stage>("preparing");
  const [error, setError] = useState<unknown>();
  const [retry, setRetry] = useState(0);
  const [tracks, setTracks] = useState<TrackInput[]>([]);
  const [fetchedAt, setFetchedAt] = useState("");
  const [replay, setReplay] = useState<Replay[] | null>(null);
  const [replayLoading, setReplayLoading] = useState(false);
  const [replayError, setReplayError] = useState<unknown>();
  const instance = useRef<MusicKitInstance | null>(null);
  const alive = useRef(false);
  const active = (["preparing", "authorizing", "verifying", "reading"].includes(stage) && !error) || replayLoading;
  const connected = ["connected", "reading", "complete"].includes(stage);

  useEffect(() => {
    alive.current = true;
    let disposed = false;
    instance.current = null;
    setStage("preparing"); setError(undefined);
    prepareAppleMusic().then(value => {
      if (disposed) return;
      instance.current = value; setStage("ready");
    }).catch(reason => { if (!disposed) setError(reason); });
    return () => { disposed = true; alive.current = false; };
  }, [retry]);

  const authorize = async () => {
    if (!instance.current || active) return;
    setError(undefined); setTracks([]); setFetchedAt(""); setStage("authorizing");
    setReplay(null); setReplayError(undefined);
    try {
      await connectAppleMusic(instance.current, () => { if (alive.current) setStage("verifying"); });
      if (alive.current) setStage("connected");
    } catch (reason) {
      if (alive.current) { setError(reason); setStage("ready"); }
    }
  };

  const readReplay = async () => {
    if (active) return;
    setReplayLoading(true); setReplayError(undefined);
    try {
      const response = await fetch("/api/apple/replay", { signal: AbortSignal.timeout(45000), cache: "no-store" });
      if (!response.ok) throw await connectionResponseError(response, "APPLE_REPLAY_INVALID");
      const result = await response.json();
      if (!Array.isArray(result.summaries)) throw new Error("APPLE_REPLAY_INVALID");
      if (alive.current) setReplay(result.summaries);
    } catch (reason) { if (alive.current) setReplayError(reason); }
    finally { if (alive.current) setReplayLoading(false); }
  };

  const readTracks = async () => {
    if (active) return;
    setError(undefined); setStage("reading");
    try {
      // The shared report API requires a month. Apple results are explicitly unscoped.
      const date = new Date(); date.setUTCDate(1); date.setUTCMonth(date.getUTCMonth() - 1);
      const response = await fetch(`/api/report?providers=apple&month=${date.toISOString().slice(0, 7)}&force=1`, { signal: AbortSignal.timeout(45000), cache: "no-store" });
      if (!response.ok) throw await connectionResponseError(response, "APPLE_REPORT_INVALID");
      const result = await response.json();
      const platform = result.input?.platforms?.find((item: { id: string }) => item.id === "apple");
      if (!platform || !Array.isArray(platform.tracks)) {
        const issue = result.issues?.find((item: { provider?: string }) => item.provider === "apple");
        throw new Error(typeof issue?.code === "string" && /^[A-Z_]{3,64}$/.test(issue.code) ? issue.code : "APPLE_REPORT_INVALID");
      }
      if (!alive.current) return;
      setTracks(platform.tracks); setFetchedAt(result.fetchedAt ?? new Date().toISOString()); setStage("complete");
    } catch (reason) {
      if (alive.current) { setError(reason); setStage("connected"); }
    }
  };

  const status: Record<Stage, [string, string]> = {
    preparing: ["正在验证配置并加载 Apple 登录组件…", "Checking configuration and loading Apple sign-in…"],
    ready: ["配置已通过，可以开始 Apple 授权。", "Configuration verified. Ready for Apple authorization."],
    authorizing: ["请在 Apple 窗口中登录并允许访问，然后返回这里。", "Sign in and allow access in the Apple window, then return here."],
    verifying: ["已收到 Apple 授权，正在验证账号…", "Authorization received. Verifying the account…"],
    connected: ["账号授权已验证，可以读取真实歌曲。", "Account authorization verified. Ready to read real tracks."],
    reading: ["正在从 Apple Music 读取最近播放…", "Reading recently played tracks from Apple Music…"],
    complete: ["本次真实读取已完成。", "Live data retrieval completed."],
  };

  return <main className="apple-debug">
    <header className="apple-debug-header">
      <a href="/"><img src="/favicon.svg" width="32" height="32" alt="" />zmusicstats.</a>
      <button className="quiet-button" onClick={() => setLanguage(zh ? "en" : "zh")}>{zh ? "EN" : "中文"}</button>
    </header>
    <section className="apple-debug-panel" aria-labelledby="apple-debug-title">
      <p className="apple-debug-eyebrow">APPLE MUSIC · {zh ? "连接测试" : "CONNECTION TEST"}</p>
      <h1 id="apple-debug-title">{zh ? "让你的音乐，连起来。" : "Connect your listening."}</h1>
      <p className="apple-debug-intro">{zh ? "用已订阅 Apple Music 的账号，逐步验证授权和真实数据读取。" : "Use an active Apple Music subscription to verify authorization and live data, step by step."}</p>
      <ol className="apple-debug-steps">
        {[zh ? "开发者配置" : "Configuration", zh ? "账号授权" : "Authorization", zh ? "真实歌曲" : "Live tracks"].map((label, index) => {
          const done = index === 0 ? stage !== "preparing" : index === 1 ? connected : stage === "complete";
          return <li key={label} className={done ? "is-done" : ""}><span>{done ? <Check size={16} /> : index + 1}</span>{label}</li>;
        })}
      </ol>
      <div className="apple-debug-status" role="status" aria-live="polite">
        {active && <LoaderCircle className="loading-spin" size={20} aria-hidden="true" />}
        <span>{replayLoading ? (zh ? "正在读取最新可用年度的 Apple Replay…" : "Reading the latest eligible Apple Replay year…") : error ? connectionErrorMessage(error, language) : status[stage][zh ? 0 : 1]}</span>
      </div>
      <div className="apple-debug-actions">
        {stage === "preparing" && error ? <button className="button primary" onClick={() => setRetry(value => value + 1)}><RefreshCw size={16} />{zh ? "重新检查配置" : "Recheck configuration"}</button>
          : !connected ? <button className="button primary" disabled={active} onClick={() => void authorize()}>{zh ? "登录并授权 Apple Music" : "Authorize Apple Music"}</button>
            : <button className="button primary" disabled={active} onClick={() => void readTracks()}>{stage === "complete" ? (zh ? "重新读取" : "Read again") : (zh ? "读取最近播放" : "Read recently played")}</button>}
        {connected && !active && <button className="quiet-button" onClick={() => void authorize()}>{zh ? "重新验证授权" : "Verify authorization again"}</button>}
        {connected && <button className="button" disabled={active} onClick={() => void readReplay()}>{zh ? "读取年度 Replay" : "Read annual Replay"}</button>}
      </div>
      {stage === "authorizing" && <p className="apple-debug-note">{zh ? "如果没有看到登录窗口，请检查浏览器是否拦截了弹窗。" : "If no sign-in window appears, check whether the browser blocked pop-ups."} <button className="quiet-button" onClick={() => window.location.reload()}>{zh ? "退出等待，重新开始" : "Stop waiting and start again"}</button></p>}
      <p className="apple-debug-note">{zh ? "当前测试读取最近播放的歌曲、封面、曲风和单曲时长。这个接口不提供每月播放次数或累计听歌时长；不会把单曲长度当成你的收听时间。" : "This test reads recently played tracks, artwork, genres, and track lengths. This endpoint does not provide monthly play counts or total listening time. Track length is not listening time."}</p>
    </section>
    {!!replayError && <p role="alert">{connectionErrorMessage(replayError, language)}</p>}
    {replay && <section className="apple-debug-results" aria-label="Apple Music Replay">
      <h2>Apple Music Replay</h2>
      <p className="apple-debug-note">{zh ? "Apple 仅提供最新符合条件年份的 Replay。以下是返回的年度 Top 排行，不是所有历史月份，也不表示每首歌的播放次数或累计时长。" : "Apple provides Replay for the latest eligible year. These are returned annual top lists, not every historical month, play counts, or listening totals."}</p>
      {!replay.length && <p>{zh ? "账号授权有效，但 Apple 尚未返回符合条件的年度 Replay。" : "Authorization is valid, but Apple has not returned an eligible annual Replay."}</p>}
      {replay.map(summary => <div key={summary.year}><h3>{summary.year}</h3>
        {(["songs", "artists", "albums"] as const).map(kind => <div key={kind}>
          <h4>{({ songs: zh ? "歌曲" : "Songs", artists: zh ? "艺人" : "Artists", albums: zh ? "专辑" : "Albums" })[kind]} · {summary[kind].returned}{summary[kind].hasMore ? "+" : ""}</h4>
          {summary[kind].returned > summary[kind].items.length && <p className="apple-debug-note">{zh ? "部分条目暂未返回名称和封面。" : "Some entries did not return names or artwork."}</p>}
          <ul>{summary[kind].items.map(item => <li key={item.id}>
            {item.artworkUrl ? <img src={`/api/artwork?url=${encodeURIComponent(item.artworkUrl)}`} width="56" height="56" alt="" loading="lazy" /> : <span className="apple-debug-cover">{item.rank}</span>}
            <div><strong>{item.title}</strong><span>{item.artist}</span></div><span>#{item.rank}</span>
          </li>)}</ul>
        </div>)}
      </div>)}
    </section>}
    {fetchedAt && <section className="apple-debug-results" aria-labelledby="apple-results-title">
      <div className="apple-debug-results-heading"><h2 id="apple-results-title">{zh ? `已读取 ${tracks.length} 首歌曲` : `${tracks.length} tracks retrieved`}</h2><time dateTime={fetchedAt}>{new Date(fetchedAt).toLocaleString(zh ? "zh-CN" : "en-US")}</time></div>
      {!tracks.length && <p>{zh ? "Apple 返回了空列表。请确认此账号有最近的播放记录，并开启了 Apple Music 的“使用收听历史记录”，之后再试。" : "Apple returned an empty list. Check for recent listening activity and that Use Listening History is enabled, then retry."}</p>}
      <ul>{tracks.map((track, index) => <li key={`${track.id}:${index}`}>
        {track.artworkUrl ? <img src={`/api/artwork?url=${encodeURIComponent(track.artworkUrl)}`} width="56" height="56" alt="" loading="lazy" /> : <span className="apple-debug-cover">♪</span>}
        <div><strong>{track.title}</strong><span>{track.artist}{track.album ? ` · ${track.album}` : ""}</span><small>{track.genres.join(" · ") || (zh ? "Apple 未返回曲风" : "No genre returned")}</small></div>
        <time>{track.durationSeconds ? `${Math.floor(track.durationSeconds / 60)}:${String(Math.round(track.durationSeconds % 60)).padStart(2, "0")}` : "—"}</time>
      </li>)}</ul>
    </section>}
    <footer><a href="/"><ArrowLeft size={16} />{zh ? "返回听歌报告" : "Back to your report"}</a><span>Created by Zach</span></footer>
  </main>;
}
