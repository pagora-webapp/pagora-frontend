import {useId, useLayoutEffect, useRef, useState} from "react";
import {Slider} from "./controls";
import {MAX_RATE, MIN_RATE, RATE_MARKS, RATE_STEP, playbackRateLabel, snapPlaybackRate} from "./playback-rate";
import {Icon} from "./ui";

function RateControl({rate, onChange}) {
    const id = useId();
    const [open, setOpen] = useState(false);
    const control = useRef(null), button = useRef(null), strip = useRef(null);
    const timer = useRef(null);

    function close(returnFocus = false) {
        clearTimeout(timer.current);
        if (returnFocus && strip.current?.contains(document.activeElement)) button.current?.focus({preventScroll: true});
        setOpen(false);
    }

    function commit() {
        clearTimeout(timer.current);
        timer.current = setTimeout(() => close(true), 900);
    }

    useLayoutEffect(() => {
        if (!open) return;
        const viewport = window.visualViewport;
        function place() {
            const anchor = button.current.getBoundingClientRect();
            const {offsetWidth: width, offsetHeight: height} = strip.current;
            const leftEdge = viewport?.offsetLeft ?? 0;
            const topEdge = viewport?.offsetTop ?? 0;
            const rightEdge = leftEdge + (viewport?.width ?? window.innerWidth);
            const bottomEdge = topEdge + (viewport?.height ?? window.innerHeight);
            const below = anchor.bottom + 6 + height <= bottomEdge - 8;
            const left = Math.max(leftEdge + 10, Math.min(anchor.left, rightEdge - width - 10));
            const top = below ? anchor.bottom + 6 : Math.max(topEdge + 8, anchor.top - height - 6);
            Object.assign(strip.current.style, {left: left + "px", top: top + "px"});
            strip.current.dataset.placement = below ? "below" : "above";
        }
        function outside(event) {
            if (!control.current?.contains(event.target)) close();
        }
        function keyboard(event) {
            if (event.key === "Escape") {
                event.preventDefault();
                close(true);
            }
        }
        place();
        strip.current.querySelector('[role="slider"]').focus({preventScroll: true});
        document.addEventListener("pointerdown", outside, true);
        document.addEventListener("keydown", keyboard);
        window.addEventListener("resize", place);
        window.addEventListener("scroll", place);
        viewport?.addEventListener("resize", place);
        viewport?.addEventListener("scroll", place);
        return () => {
            clearTimeout(timer.current);
            document.removeEventListener("pointerdown", outside, true);
            document.removeEventListener("keydown", keyboard);
            window.removeEventListener("resize", place);
            window.removeEventListener("scroll", place);
            viewport?.removeEventListener("resize", place);
            viewport?.removeEventListener("scroll", place);
        };
    }, [open]);

    const label = playbackRateLabel(rate);
    return <div className="listen-rate" ref={control}>
        <button type="button" className="listen-rate-button" ref={button} aria-expanded={open}
            aria-controls={open ? id : undefined} aria-label={`播放速度 ${label}`}
            onClick={() => open ? close() : setOpen(true)}>{label}</button>
        {open && <div className="listen-rate-strip" id={id} ref={strip}
            onPointerDown={() => clearTimeout(timer.current)}>
            <span aria-hidden="true">0.5</span>
            <Slider label="播放速度" min={MIN_RATE} max={MAX_RATE} step={RATE_STEP}
                value={rate} valueText={label} onChange={onChange}
                snap={snapPlaybackRate} marks={RATE_MARKS} onCommit={commit}/>
            <span aria-hidden="true">3.0</span>
        </div>}
    </div>;
}

export function AudiobookControl({player, onStart}) {
    const {state} = player;
    const pending = state === "preparing" || state === "loading";
    const playing = state === "playing";
    const active = pending || playing;
    const label = active ? "暂停听书" : state === "paused" ? "继续听书" : state === "error" ? "重试听书" : "听书";
    const action = active ? player.pause : state === "paused" ? player.play : state === "error" ? player.retry : onStart;
    const title = pending ? (state === "preparing" ? "正在生成朗读音频，点击暂停" : "正在加载音频，点击暂停") : label;
    return <div className="listen-controls">
        <button type="button" className="listen-entry" data-state={state} aria-label={label}
            title={title} onClick={action}>
            {pending ? <i className="listen-spinner" aria-hidden="true"/> :
                playing ? <i className="listen-waves" aria-hidden="true"><i/><i/><i/></i> :
                    <Icon name={state === "paused" ? "play" : "headphones"} size={18}/>}
            <span aria-hidden="true">听书</span>
        </button>
        {playing && <RateControl rate={player.rate} onChange={player.setRate}/>}
    </div>;
}
