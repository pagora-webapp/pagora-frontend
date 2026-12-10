import {useEffect, useRef, useState} from "react";
import {rates} from "./audiobook";
import {BottomSheet, Drawer} from "./surfaces";
import {Icon} from "./ui";
import birchPreview from "./assets/mimo-birch.mp3";

function clock(seconds) {
    const whole = Math.max(0, Math.floor(seconds || 0));
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

const busy = state => state === "preparing" || state === "loading";

function playback(player) {
    const {state, track} = player;
    if (state === "playing") return {label: "暂停", icon: "pause", run: player.pause};
    if (state === "paused") return {label: "播放", icon: "play", run: player.play};
    if (state === "finished") return {label: "重播", icon: "play", run: () => player.start({chapter: track.chapter, offset: track.start})};
    if (state === "error") return {label: "重试", icon: "play", run: player.retry};
    return {label: busy(state) ? "正在准备音频" : "播放", icon: "play", run: () => player.start()};
}

function PlaybackButton({player, compact}) {
    const {label, icon, run} = playback(player);
    const pending = busy(player.state);
    return <button type="button" className={compact ? "icon-button listen-dock-play" : "listen-play"}
        aria-label={label} title={label} aria-busy={pending} disabled={pending || (player.state === "idle" && !player.target)}
        onClick={run}>
        {pending ? <span className="listen-spinner" aria-hidden="true"/> : <Icon name={icon} size={compact ? 19 : 25}/>}
    </button>;
}

function statusText(player) {
    switch (player.state) {
        case "preparing": return "正在生成朗读音频…";
        case "loading": return "正在加载音频…";
        case "paused": return "已暂停";
        case "finished": return "本书已播完";
        case "error": return "播放中断";
        default: return "";
    }
}

function completed(time, duration) {
    return duration > 0 ? `${Math.min(100, 100 * time / duration)}%` : "0%";
}

export function AudiobookDock({player, onOpen}) {
    if (player.state === "idle") return <button type="button" className="listen-entry"
        onClick={onOpen} aria-haspopup="dialog"><Icon name="headphones" size={18}/> 听书</button>;
    return <div className="listen-dock" role="group" aria-label="听书控制"
        style={{"--listen-progress": completed(player.time, player.duration)}}>
        <PlaybackButton player={player} compact/>
        <button type="button" className="listen-dock-title" onClick={onOpen} aria-haspopup="dialog" aria-label="打开听书面板">
            <strong>{player.track?.title || "听书"}</strong>
            <span>{statusText(player) || clock(player.time)}</span>
        </button>
        <button type="button" className="icon-button listen-dock-stop" onClick={player.stop} aria-label="停止听书">
            <Icon name="close" size={16}/>
        </button>
    </div>;
}

function NarratorPreview({player}) {
    const audio = useRef(null);
    const [status, setStatus] = useState("idle");
    const active = status === "playing" || status === "loading";
    useEffect(() => {
        const media = audio.current;
        return () => media.pause();
    }, []);
    useEffect(() => {
        if (player.state === "playing" || busy(player.state)) audio.current.pause();
    }, [player.state]);

    function togglePreview() {
        const media = audio.current;
        if (active) {
            media.pause();
            setStatus("idle");
            return;
        }
        if (player.state === "playing") player.pause();
        if (status === "error") media.load();
        if (media.currentTime > 0) media.currentTime = 0;
        setStatus("loading");
        media.play().catch(error => {
            if (error.name !== "AbortError") setStatus("error");
        });
    }

    return <>
        <div className="listen-narrator">
            <span>白桦 <small>小米 MiMo</small></span>
            <button type="button" className="listen-preview" aria-pressed={active}
                aria-label={active ? "停止试听白桦" : "试听白桦"} aria-busy={status === "loading"}
                disabled={busy(player.state)} onClick={togglePreview}>
                {status === "loading" ? <span className="listen-spinner" aria-hidden="true"/> :
                    <Icon name={active ? "pause" : "play"} size={13}/>}
                {active ? "停止" : "试听"}
            </button>
        </div>
        <audio ref={audio} src={birchPreview} preload="none" playsInline
            onPlaying={() => setStatus("playing")} onPause={() => setStatus(current => current === "error" ? current : "idle")}
            onEnded={() => setStatus("idle")} onError={() => setStatus("error")}/>
        {status === "error" && <p className="listen-preview-error" role="status">样音暂时无法播放，请重试。</p>}
    </>;
}

export function AudiobookSheet({player, book, chapter, chapters, wide, close, navigateTo}) {
    const {available, availabilityError, state, track, time, duration, resume, error, position} = player;
    const hasTrack = Boolean(track && duration);
    const title = track?.title || chapter.title || book.title;
    const resumeTitle = resume && chapters.find(item => item.number === resume.chapter)?.title;
    const Surface = wide ? Drawer : BottomSheet;

    function returnToText() {
        close();
        navigateTo(position);
    }

    return <Surface title="听书" close={close} className="listen-panel">
        <div className="listen-panel-scroll">
            <header className="listen-heading">
                {book.title !== title && <p>{book.title}</p>}
                <h3>{title}</h3>
            </header>
            <NarratorPreview player={player}/>
            {availabilityError && <div className="listen-message" role="alert"><p>{availabilityError}</p>
                <button type="button" className="text-link" onClick={player.checkAvailability}>重试</button></div>}
            {available === null && !availabilityError && <p className="listen-message" role="status">正在连接听书服务…</p>}
            {available === false && !availabilityError && <p className="listen-message" role="status">正文朗读暂未启用。</p>}
            {available && <>
                <div className="listen-timeline">
                    <input type="range" aria-label="本段播放位置" min={0} max={duration || 1} step="any"
                        value={hasTrack ? Math.min(time, duration) : 0} disabled={!hasTrack}
                        style={{"--listen-progress": completed(time, duration)}} onChange={event => player.seek(Number(event.target.value))}/>
                    <div><span>{clock(time)}</span><span>{hasTrack ? clock(duration) : "–:––"}</span></div>
                </div>
                <div className="listen-transport">
                    <button type="button" className="listen-skip" aria-label="后退 15 秒" disabled={!hasTrack}
                        onClick={() => player.seek(time - 15)}><Icon name="replay" size={23}/><span aria-hidden="true">15</span></button>
                    <PlaybackButton player={player}/>
                    <button type="button" className="listen-skip" aria-label="前进 15 秒" disabled={!hasTrack}
                        onClick={() => player.seek(time + 15)}><Icon name="forward" size={23}/><span aria-hidden="true">15</span></button>
                </div>
                <p className="listen-status" role={error ? "alert" : "status"}>{error || statusText(player) ||
                    (state === "idle" ? "从所在片段开头播放" : "正在朗读")}</p>
                {(resume && state === "idle" || player.newTarget && state !== "idle" || position) &&
                    <div className="listen-jumps">
                        {resume && state === "idle" && <button type="button" onClick={() => player.start(resume)}>
                            <Icon name="replay" size={17}/><span>继续上次收听{resumeTitle && <small>{resumeTitle}</small>}</span><Icon name="next" size={16}/>
                        </button>}
                        {player.newTarget && state !== "idle" && <button type="button" onClick={() => player.start(target)}>
                            <Icon name="play" size={17}/><span>播放当前片段</span><Icon name="next" size={16}/>
                        </button>}
                        {position && <button type="button" onClick={returnToText}>
                            <Icon name="book" size={17}/><span>回到当前片段</span><Icon name="next" size={16}/>
                        </button>}
                    </div>}
                <div className="listen-settings">
                    <label><span>播放速度</span><select value={player.rate} onChange={event => player.setRate(Number(event.target.value))}>
                        {rates.map(rate => <option key={rate} value={rate}>{rate}×</option>)}
                    </select></label>
                    <label><span>定时停止</span><select value={player.sleep} onChange={event => player.chooseSleep(Number(event.target.value))}>
                        <option value={0}>关闭</option>
                        {[15, 30, 45, 60].map(minutes => <option key={minutes} value={minutes}>{minutes} 分钟</option>)}
                    </select></label>
                </div>
            </>}
        </div>
    </Surface>;
}
