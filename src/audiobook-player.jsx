import {rates} from "./audiobook";
import {Choices, Slider} from "./controls";
import {BottomSheet, Drawer} from "./surfaces";
import {Icon} from "./ui";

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
    return {label: "正在准备音频", icon: "play", run: null};
}

function PlaybackButton({player}) {
    const {label, icon, run} = playback(player);
    const pending = busy(player.state);
    return <button type="button" className="listen-play"
        aria-label={label} title={label} aria-busy={pending} disabled={pending || !run}
        onClick={run}>
        {pending ? <span className="listen-spinner" aria-hidden="true"/> : <Icon name={icon} size={25}/>}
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

export function AudiobookControl({player, onStart, onOpen}) {
    const idle = player.state === "idle";
    const label = idle ? "听书" : "打开听书面板";
    return <button type="button" className="listen-entry" data-state={player.state} onClick={idle ? onStart : onOpen}
        aria-label={label} aria-haspopup={idle ? undefined : "dialog"} title={statusText(player) || label}>
        {busy(player.state) ? <i className="listen-spinner" aria-hidden="true"/> :
            player.state === "playing" ? <i className="listen-waves" aria-hidden="true"><i/><i/><i/></i> :
                <Icon name="headphones" size={18}/>}
        <span aria-hidden="true">听书</span>
    </button>;
}

const playbackRates = rates.map(rate => ({value: rate, label: rate + "×"}));
const sleepOptions = [{value: 0, label: "关闭"}, ...[15, 30, 45, 60].map(minutes => ({value: minutes, label: minutes + " 分钟"}))];

export function AudiobookSheet({player, book, chapter, wide, close, navigateTo, menu, setMenu}) {
    const {state, track, time, duration, error, position} = player;
    const hasTrack = Boolean(track && duration);
    const title = track?.title || chapter.title || book.title;
    const Surface = wide ? Drawer : BottomSheet;
    const settings = {
        rate: {title: "播放速度", options: playbackRates, value: player.rate, select: player.setRate},
        sleep: {title: "定时停止", options: sleepOptions, value: player.sleep, select: player.chooseSleep},
    };
    const selected = settings[menu];
    const back = () => setMenu("main");
    return <Surface title={selected?.title || "听书"} close={close} className="listen-panel"
        leading={selected && <button type="button" className="icon-button" aria-label="返回听书" onClick={back}>
            <Icon name="back"/></button>}>
        {selected ? <div className="listen-panel-scroll" key={menu}>
            <Choices className="listen-options" label={selected.title} options={selected.options}
                value={selected.value} onChange={selected.select}/>
        </div> : <div className="listen-panel-scroll">
            <header className="listen-heading">
                {book.title !== title && <p>{book.title}</p>}
                <h3>{title}</h3>
            </header>
            <div className="listen-timeline">
                <Slider label={track?.hasTiming ? "本段播放位置" : "本句播放位置"} max={duration || 1} value={hasTrack ? Math.min(time, duration) : 0}
                    valueText={clock(time)} disabled={!hasTrack} onChange={player.seek} continuous/>
                <div><span>{clock(time)}</span><span>{hasTrack ? clock(duration) : "–:––"}</span></div>
            </div>
            <div className="listen-transport">
                <button type="button" className="listen-skip" aria-label="上一句" disabled={!player.hasPrevious}
                    onClick={() => player.adjacent(-1)}><Icon name="prev" size={23}/></button>
                <PlaybackButton player={player}/>
                <button type="button" className="listen-skip" aria-label="下一句" disabled={!player.hasNext}
                    onClick={() => player.adjacent(1)}><Icon name="next" size={23}/></button>
            </div>
            <p className="listen-status" role={error ? "alert" : "status"}>{error || statusText(player) || "正在朗读"}</p>
            <div className="listen-settings">
                {position && <button type="button" onClick={() => {close(); navigateTo(position);}}>
                    <span>回到朗读处</span><Icon name="next" size={15}/>
                </button>}
                {Object.entries(settings).map(([name, setting]) => <button key={name} type="button" onClick={() => setMenu(name)}>
                    <span>{setting.title}</span><small>{setting.options.find(option => option.value === setting.value)?.label}</small>
                    <Icon name="next" size={15}/>
                </button>)}
                <button type="button" onClick={() => {player.stop(); close();}}>
                    <span>停止听书</span><Icon name="close" size={15}/>
                </button>
            </div>
        </div>}
    </Surface>;
}
