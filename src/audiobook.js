import {useEffect, useMemo, useRef, useState} from "react";
import {api, apiUrl} from "./api";

const rates = [0.75, 1, 1.25, 1.5, 1.75, 2];
export {rates};

const narrator = "mimo-birch";
// A short silent PCM clip lets touch browsers grant playback to the persistent media element.
const silence = "data:audio/wav;base64,UklGRiUAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQEAAACA";

const wait = (milliseconds, signal) => new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const cancel = () => {
        clearTimeout(timer);
        reject(signal.reason);
    };
    const timer = setTimeout(() => {
        signal.removeEventListener("abort", cancel);
        resolve();
    }, milliseconds);
    signal.addEventListener("abort", cancel, {once: true});
});

async function requestTrack(path, position, signal, prepareNext = false) {
    const deadline = Date.now() + 720000;
    while (Date.now() < deadline) {
        const result = await api(`${path}chapters/${position.chapter}/audio/`, {
            method: "POST", data: {at: position.offset, sentence: true, aligned: true, prepareNext}, signal,
        });
        prepareNext = false;
        if (result.state === "ready") return result;
        if (result.state !== "preparing") break;
        await wait(Math.max(1, Math.min(result.retryAfter || 5, 15)) * 1000, signal);
    }
    throw new Error("音频暂未生成，请稍后重试。");
}

function cueIndex(track, time) {
    return Math.max(0, track.cues?.findLastIndex(cue => cue.time <= time) ?? 0);
}

function readSettings(key) {
    try { return JSON.parse(localStorage.getItem(key)) || {}; }
    catch { return {}; }
}

function reportMediaAction(name, handler) {
    try { navigator.mediaSession?.setActionHandler(name, handler); }
    catch { /* The browser only supports a subset of actions. */ }
}

export function useAudiobook(path, book, userId) {
    const key = `pagora-listening:${userId ?? "guest"}:${book?.id ?? ""}`;
    const [rate, setRate] = useState(() => {
        const stored = readSettings(key).rate;
        return rates.includes(stored) ? stored : 1;
    });
    const [track, setTrack] = useState(null);
    const [state, setState] = useState("idle");
    const [error, setError] = useState("");
    const [time, setTime] = useState(0);
    const [duration, setDuration] = useState(0);
    const [sleep, setSleep] = useState(0);
    const audio = useRef(null);
    const request = useRef(null);
    const prefetch = useRef(null);
    const seeking = useRef(null);
    const playing = useRef(null);
    const deadline = useRef(0);
    const requestedPosition = useRef(null);
    const startedChapter = useRef(null);
    const playbackRate = useRef(rate);
    playbackRate.current = rate;

    useEffect(() => {
        const saved = readSettings(key);
        setRate(rates.includes(saved.rate) ? saved.rate : 1);
    }, [key]);

    useEffect(() => {
        const media = audio.current;
        return () => {
            request.current?.abort();
            discardPrefetch(prefetch.current);
            media?.pause();
        };
    }, [key]);

    useEffect(() => {
        if (audio.current) audio.current.playbackRate = rate;
        try { localStorage.setItem(key, JSON.stringify({rate})); } catch { /* optional */ }
    }, [rate, key]);

    useEffect(() => {
        if (!sleep) return;
        const timer = setTimeout(() => {
            audio.current?.pause();
            chooseSleep(0);
        }, Math.max(0, deadline.current - Date.now()));
        return () => clearTimeout(timer);
    }, [sleep]);

    function chooseSleep(minutes) {
        deadline.current = minutes ? Date.now() + minutes * 60000 : 0;
        setSleep(minutes);
    }

    function discardPrefetch(warm) {
        warm?.controller.abort();
        if (warm?.media) {
            warm.media.removeAttribute("src");
            warm.media.load();
        }
    }

    function warmNext(next) {
        if (!next || prefetch.current || (deadline.current && deadline.current <= Date.now())) return;
        const controller = new AbortController();
        const warm = {position: next, controller, media: null};
        prefetch.current = warm;
        warm.promise = requestTrack(path, next, controller.signal).then(data => {
            if (!controller.signal.aborted && prefetch.current === warm) {
                warm.media = new Audio();
                warm.media.preload = "auto";
                warm.media.src = apiUrl(data.url);
            }
            return data;
        }).catch(() => null);
    }

    function stop() {
        request.current?.abort();
        discardPrefetch(prefetch.current);
        prefetch.current = null;
        playing.current = null;
        seeking.current = null;
        const media = audio.current;
        media.pause();
        media.removeAttribute("src");
        media.load();
        setTrack(null);
        setTime(0);
        setDuration(0);
        requestedPosition.current = null;
        startedChapter.current = null;
        setState("idle");
        setError("");
        chooseSleep(0);
    }

    async function play() {
        const current = playing.current;
        if (!current) return;
        try { await audio.current.play(); }
        catch (failure) {
            if (playing.current !== current) return;
            if (failure.name === "NotAllowedError") setState("paused");
            else if (failure.name !== "AbortError") {
                setState("error");
                setError("音频暂时无法播放，请重试。");
            }
        }
    }

    async function start(position, unlock = false) {
        if (!position) return;
        request.current?.abort();
        const warm = prefetch.current;
        prefetch.current = null;
        const reuse = warm?.position.chapter === position.chapter &&
            warm.position.offset === position.offset;
        if (!reuse) discardPrefetch(warm);
        const controller = reuse ? warm.controller : new AbortController();
        request.current = controller;
        const media = audio.current;
        requestedPosition.current = position;
        setTrack(null);
        playing.current = null;
        seeking.current = null;
        media.pause();
        media.removeAttribute("src");
        media.load();
        if (unlock) {
            media.src = silence;
            media.play().catch(() => {});
        }
        setState("preparing");
        setError("");
        setTime(0);
        setDuration(0);
        try {
            const prepareNext = startedChapter.current !== position.chapter;
            const data = reuse ? await warm.promise : await requestTrack(path, position, controller.signal, prepareNext);
            if (controller.signal.aborted) return;
            if (!data) {
                request.current = null;
                return start(position);
            }
            if (reuse && prepareNext) requestTrack(path, position, controller.signal, true).catch(() => {});
            startedChapter.current = position.chapter;
            playing.current = data;
            seeking.current = position.voice === narrator && position.start === data.start && Number.isFinite(position.time) ?
                position.time : (data.cues?.find(cue => cue.end > position.offset) ?? data.cues?.at(-1))?.time ?? 0;
            setTrack(data);
            media.src = apiUrl(data.url);
            media.playbackRate = playbackRate.current;
            setState("loading");
            if (!data.hasTiming) warmNext(data.next);
        } catch (failure) {
            if (controller.signal.aborted) return;
            setState("error");
            setError(failure.message);
        }
    }

    function onLoaded() {
        const media = audio.current;
        if (!playing.current || seeking.current === null || !Number.isFinite(media.duration)) return;
        setDuration(media.duration);
        const jump = seeking.current;
        seeking.current = null;
        if (jump) {
            media.currentTime = Math.max(0, Math.min(jump, media.duration - 0.1));
            setTime(media.currentTime);
        }
        play();
    }

    function onTime() {
        const media = audio.current;
        const current = playing.current;
        if (!current || seeking.current !== null) return;
        setTime(media.currentTime);
        if (current.hasTiming && (media.duration - media.currentTime) / media.playbackRate <= 320) warmNext(current.next);
        if (sleep && deadline.current <= Date.now()) {
            media.pause();
            chooseSleep(0);
        }
    }

    function onEnded() {
        if (!playing.current) return;
        if (deadline.current && deadline.current <= Date.now()) {
            chooseSleep(0);
            setState("paused");
            return;
        }
        if (playing.current?.next) start(playing.current.next);
        else setState("finished");
    }

    function seek(seconds) {
        const media = audio.current;
        if (!Number.isFinite(media.duration)) return;
        media.currentTime = Math.max(0, Math.min(seconds, media.duration));
        setTime(media.currentTime);
    }

    function adjacent(direction) {
        const current = playing.current;
        if (!current) return;
        const cue = current.cues?.[cueIndex(current, audio.current.currentTime) + direction];
        if (cue) {
            seek(cue.time);
            if (audio.current.paused) play();
        } else {
            start(direction < 0 ? current.previous : current.next);
        }
    }

    function retry() {
        const current = playing.current;
        const position = current ? {
            chapter: current.chapter, offset: current.start,
            time: audio.current.currentTime, start: current.start, voice: narrator,
        } : requestedPosition.current;
        start(position);
    }

    useEffect(() => {
        if (!track || !navigator.mediaSession || !window.MediaMetadata) return;
        navigator.mediaSession.metadata = new MediaMetadata({title: book.title, artist: book.author, album: track.title});
        reportMediaAction("play", play);
        reportMediaAction("pause", () => audio.current?.pause());
        reportMediaAction("previoustrack", track.previous || track.hasTiming ? () => adjacent(-1) : null);
        reportMediaAction("nexttrack", track.next || track.hasTiming ? () => adjacent(1) : null);
        reportMediaAction("seekto", event => seek(event.seekTime));
        return () => {
            navigator.mediaSession.metadata = null;
            for (const action of ["play", "pause", "previoustrack", "nexttrack", "seekto"]) reportMediaAction(action, null);
        };
    }, [track, book]);

    const index = track ? cueIndex(track, time) : 0;
    const position = useMemo(() => {
        if (!track) return null;
        const cue = track.cues?.[index] ?? track;
        return {chapter: track.chapter, offset: cue.start, end: cue.end};
    }, [track, index]);
    return {start, stop, play, retry, state, error,
        track, position, time, duration, seek, adjacent,
        hasPrevious: Boolean(track?.previous || index > 0),
        hasNext: Boolean(track?.next || track?.cues?.[index + 1]),
        rate, setRate, sleep, chooseSleep,
        pause: () => audio.current.pause(),
        audioProps: {
            ref: audio, preload: "metadata", playsInline: true,
            onLoadedMetadata: onLoaded, onTimeUpdate: onTime, onEnded,
            onDurationChange: () => {
                if (playing.current && Number.isFinite(audio.current.duration)) setDuration(audio.current.duration);
            },
            onPlay: () => { if (playing.current) setState("playing"); }, onPause: () => {
                if (playing.current && seeking.current === null && !audio.current.ended) setState("paused");
            },
            onError: () => {
                if (playing.current) {
                    setState("error");
                    setError("音频暂时无法播放，请重试。");
                }
            },
        }};
}
