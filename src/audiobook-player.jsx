import {rates} from "./audiobook";
import {BottomSheet} from "./surfaces";
import {Icon} from "./ui";

function clock(seconds) {
    const whole = Math.floor(seconds || 0);
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

const pending = state => ["preparing", "loading"].includes(state);

function PlaybackButton({player, small = false}) {
    const {state, track} = player;
    const playing = state === "playing";
    const play = () => {
        if (playing) player.pause();
        else if (state === "paused") player.play();
        else if (state === "finished") player.start({chapter: track.chapter, offset: track.start});
        else player.start();
    };
    const label = playing ? "暂停" : state === "error" ? "重试" : state === "finished" ? "重播" : "播放";
    return <button type="button" className={small ? "icon-button" : "button primary"}
        aria-label={label} aria-busy={pending(state)} disabled={pending(state)} onClick={play}>
        <Icon name={playing ? "pause" : "play"} size={20}/>{!small && (pending(state) ? "正在准备音频…" : label)}
    </button>;
}

export function AudiobookMiniPlayer({player, onOpen}) {
    if (player.state === "idle") return null;
    return <aside className="audiobook-mini" aria-label="听书播放器">
        <PlaybackButton player={player} small/>
        <button type="button" className="audiobook-mini-label" onClick={onOpen} aria-haspopup="dialog">
            <span>{player.track?.title || "听书"}</span>
            <small>{pending(player.state) ? "正在准备音频" : player.state === "error" ? "播放中断" :
                `${clock(player.time)} · ${player.catalog?.voices.find(item => item.id === player.voice)?.label ?? ""}`}</small>
        </button>
        <button type="button" className="icon-button" onClick={player.stop} aria-label="关闭听书"><Icon name="close" size={17}/></button>
    </aside>;
}

export function AudiobookSheet({player, close, navigateTo, chapter}) {
    const {catalog, catalogError, state, track, time, duration, voice, resume, error, target} = player;
    const hasTrack = Boolean(track && duration);
    const provider = catalog?.voices.find(option => option.id === voice)?.provider;
    const isActive = ["playing", "paused", "finished"].includes(state);
    function returnToText() {
        close();
        navigateTo(player.position);
    }
    return <BottomSheet title="听书" close={close} className="audiobook-sheet">
        {catalogError && <p role="alert">{catalogError} <button type="button" className="text-link" onClick={player.loadVoices}>重试</button></p>}
        {!catalog && !catalogError && <p role="status">正在加载音色…</p>}
        {catalog && !catalog.available && <p role="status">云端朗读暂未启用。</p>}
        {catalog?.available && <div className="audiobook-sheet-content">
            <h3>{track?.title || chapter.title}</h3>
            <fieldset className="audiobook-voices"><legend>朗读音色</legend>
                {catalog.voices.map(option => <button key={option.id} type="button" className="button"
                    aria-pressed={voice === option.id} onClick={() => { if (voice !== option.id) player.selectVoice(option.id); }}>
                    {option.label}</button>)}
            </fieldset>
            {error && <p role="alert" className="audiobook-error">{error}</p>}
            {hasTrack && <label className="audiobook-seek">
                <span>{clock(time)}</span>
                <input type="range" aria-label="本段播放位置" min={0} max={duration} step={0.25} value={Math.min(time, duration)}
                    onChange={event => player.seek(Number(event.target.value))}/>
                <span>{clock(duration)}</span>
            </label>}
            <div className="audiobook-controls">
                {hasTrack && <button type="button" className="button" aria-label="后退 15 秒" onClick={() => player.seek(time - 15)}>−15 秒</button>}
                <PlaybackButton player={player}/>
                {hasTrack && <button type="button" className="button" aria-label="前进 15 秒" onClick={() => player.seek(time + 15)}>+15 秒</button>}
            </div>
            <div className="audiobook-options">
                <label>倍速 <select value={player.rate} onChange={event => player.setRate(Number(event.target.value))}>
                    {rates.map(rate => <option key={rate} value={rate}>{rate}×</option>)}
                </select></label>
                <label>定时关闭 <select value={player.sleep} onChange={event => player.chooseSleep(Number(event.target.value))}>
                    <option value={0}>关闭</option>
                    {[15, 30, 45, 60].map(minutes => <option key={minutes} value={minutes}>{minutes} 分钟</option>)}
                </select></label>
            </div>
            <div className="audiobook-links">
                {resume && state === "idle" && <button className="text-link" type="button" onClick={() => player.start(resume)}>继续上次收听</button>}
                {player.newTarget && isActive && <button className="text-link" type="button" onClick={() => player.start(target)}>从所选位置播放</button>}
                {player.position && <button className="text-link" type="button" onClick={returnToText}>回到正在朗读的位置</button>}
            </div>
            {(state === "idle" || provider === "fish") && <p className="muted audiobook-service">
                {provider === "fish" ? "此音色由 Fish Audio 根据正文合成。" : "音频由腾讯云合成，首次播放需等待生成。"}
            </p>}
        </div>}
    </BottomSheet>;
}
