import {useEffect, useMemo, useRef, useState} from "react";
import {api, apiUrl} from "./api";
import {spokenCharacter} from "./audiobook-timing";
import {downloadAudio, offlineAudioSource, readOfflineAudio} from "./offline-audio";
import {MAX_RATE, MIN_RATE} from "./playback-rate";
import {readListeningPosition, rememberListeningPosition} from "./reading-session";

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

async function requestTrack(path, position, signal, prefetch, onPreparing) {
    const deadline = Date.now() + 720000;
    while (Date.now() < deadline) {
        const result = await api(`${path}chapters/${position.chapter}/audio/`, {
            method: "POST", data: {at: position.offset, sentence: true, aligned: true, prepareNext: !prefetch, prefetch},
            signal,
        });
        signal.throwIfAborted();
        if (result.state === "ready") return result;
        if (result.state !== "preparing") break;
        if (Number.isInteger(result.start) && result.end > result.start) onPreparing(result);
        await wait(Math.max(1, Math.min(result.retryAfter || 5, 15)) * 1000, signal);
    }
    throw new Error("音频暂未生成，请稍后重试。");
}

function cueIndex(track, time) {
    return Math.max(0, track.cues?.findLastIndex(cue => cue.time <= time) ?? 0);
}

function coversPosition(range, {chapter, offset}) {
    return range?.chapter === chapter && range.start <= offset && offset < range.end;
}

function characterAt(track, duration, time) {
    const index = cueIndex(track, time);
    const cue = track.cues?.[index];
    return spokenCharacter(cue?.start ?? track.start, cue?.end ?? track.end,
        cue?.time ?? 0, track.cues?.[index + 1]?.time ?? duration, time);
}

function readRate(key) {
    try {
        const value = JSON.parse(localStorage.getItem(key))?.rate;
        return Number.isFinite(value) && value >= MIN_RATE && value <= MAX_RATE ? value : 1;
    } catch { return 1; }
}

function unlockPlayback(media) {
    media.src = silence;
    media.play().catch(() => {});
}

function reportMediaAction(name, handler) {
    try { navigator.mediaSession?.setActionHandler(name, handler); }
    catch { /* The browser only supports a subset of actions. */ }
}

export function useAudiobook(path, book, userId, resumeDevice) {
    const key = `pagora-listening:${userId ?? "guest"}:${book?.id ?? ""}`;
    const [resume] = useState(() => userId && resumeDevice ? readListeningPosition(userId, book.id) : null);
    const [rate, setRate] = useState(() => readRate(key));
    const [track, setTrack] = useState(null);
    const [state, setState] = useState(resume ? "paused" : "idle");
    const [error, setError] = useState("");
    const [readyRanges, setReadyRanges] = useState({});
    const [foregroundRange, setForegroundRange] = useState(null);
    const [backgroundRange, setBackgroundRange] = useState(null);
    const [time, setTime] = useState(resume?.time ?? 0);
    const [duration, setDuration] = useState(0);
    const [sleep, setSleep] = useState(0);
    const audio = useRef(null);
    const audioObjectUrl = useRef(null);
    const request = useRef(null);
    const prefetch = useRef(null);
    const seeking = useRef(null);
    const playing = useRef(null);
    const wantsPlayback = useRef(false);
    const deadline = useRef(0);
    const requestedPosition = useRef(resume);
    const lastCheckpoint = useRef(0);
    const sampledTime = useRef(0);
    const playbackRate = useRef(rate);
    playbackRate.current = rate;

    useEffect(() => {
        setRate(readRate(key));
    }, [key]);

    useEffect(() => {
        const media = audio.current;
        const checkpoint = () => storeCheckpoint(media, true);
        const onHidden = () => { if (document.hidden) checkpoint(); };
        const onOnline = () => warmNext(playing.current?.next);
        window.addEventListener("pagehide", checkpoint);
        window.addEventListener("online", onOnline);
        document.addEventListener("visibilitychange", onHidden);
        return () => {
            checkpoint();
            window.removeEventListener("pagehide", checkpoint);
            window.removeEventListener("online", onOnline);
            document.removeEventListener("visibilitychange", onHidden);
            request.current?.abort();
            prefetch.current?.controller.abort();
            clearAudio(media);
        };
    }, [key]);

    useEffect(() => {
        if (state !== "playing") return;
        let frame;
        function sample() {
            const media = audio.current, current = playing.current;
            if (current && seeking.current === null && !media.paused && !media.ended) {
                const previous = sampledTime.current;
                if (Math.floor(previous) !== Math.floor(media.currentTime) ||
                    characterAt(current, media.duration, previous) !== characterAt(current, media.duration, media.currentTime)) {
                    updateTime(media.currentTime);
                }
            }
            frame = requestAnimationFrame(sample);
        }
        frame = requestAnimationFrame(sample);
        return () => cancelAnimationFrame(frame);
    }, [state]);

    useEffect(() => {
        if (audio.current) audio.current.playbackRate = rate;
        try { localStorage.setItem(key, JSON.stringify({rate})); } catch { /* optional */ }
    }, [rate, key]);

    useEffect(() => {
        if (!sleep) return;
        const timer = setTimeout(() => {
            pause();
            chooseSleep(0);
        }, Math.max(0, deadline.current - Date.now()));
        return () => clearTimeout(timer);
    }, [sleep]);

    function chooseSleep(minutes) {
        deadline.current = minutes ? Date.now() + minutes * 60000 : 0;
        setSleep(minutes);
    }

    function clearAudio(media) {
        media.pause();
        media.removeAttribute("src");
        media.load();
        if (audioObjectUrl.current) URL.revokeObjectURL(audioObjectUrl.current);
        audioObjectUrl.current = null;
    }

    function noteReady({chapter, start, end}) {
        setReadyRanges(previous => {
            const ranges = previous[chapter] ?? [];
            if (ranges.some(range => range.start === start && range.end === end)) return previous;
            return {...previous, [chapter]: [...ranges, {start, end, state: "ready"}]};
        });
    }

    function warmNext(next) {
        if (!next || prefetch.current || !navigator.onLine || (deadline.current && deadline.current <= Date.now())) return;
        const controller = new AbortController();
        const {signal} = controller;
        const warm = {position: next, controller, local: null, data: null, download: null};
        prefetch.current = warm;
        readOfflineAudio(userId, book.id, next).then(async local => {
            signal.throwIfAborted();
            if (local) {
                warm.local = local;
                noteReady(local.track);
                return;
            }
            const data = await requestTrack(path, next, signal, true, setBackgroundRange);
            signal.throwIfAborted();
            noteReady(data);
            setBackgroundRange(null);
            warm.data = data;
            warm.download = downloadAudio(userId, book.id, next, data, apiUrl(data.url), signal).catch(() => null);
            warm.local = await warm.download;
        }).catch(() => {
            if (prefetch.current !== warm) return;
            prefetch.current = null;
            setBackgroundRange(null);
        });
    }

    function updateTime(value) {
        sampledTime.current = value;
        setTime(value);
    }

    function currentCheckpoint(media) {
        const current = playing.current;
        if (!current || seeking.current !== null || !Number.isFinite(media?.duration)) return null;
        return {chapter: current.chapter, offset: characterAt(current, media.duration, media.currentTime),
            start: current.start, end: current.end, time: media.currentTime, voice: narrator};
    }

    function storeCheckpoint(media, immediate = false) {
        if (!userId || (!immediate && Date.now() - lastCheckpoint.current < 3000)) return;
        const position = currentCheckpoint(media);
        if (!position) return;
        lastCheckpoint.current = Date.now();
        rememberListeningPosition(userId, book.id, position);
    }

    function stop() {
        request.current?.abort();
        request.current = null;
        prefetch.current?.controller.abort();
        prefetch.current = null;
        setForegroundRange(null);
        setBackgroundRange(null);
        playing.current = null;
        seeking.current = null;
        wantsPlayback.current = false;
        clearAudio(audio.current);
        setTrack(null);
        updateTime(0);
        setDuration(0);
        requestedPosition.current = null;
        if (userId) rememberListeningPosition(userId, book.id, null);
        setState("idle");
        setError("");
        chooseSleep(0);
    }

    function pause() {
        wantsPlayback.current = false;
        audio.current.pause();
        setState("paused");
    }

    async function play() {
        const current = playing.current;
        wantsPlayback.current = true;
        if (!current) {
            if (request.current) {
                unlockPlayback(audio.current);
                setState("preparing");
            } else if (requestedPosition.current) start(requestedPosition.current, true);
            return;
        }
        if (audio.current.ended && current.next) {
            start(current.next, true);
            return;
        }
        if (seeking.current !== null) setState("loading");
        try { await audio.current.play(); }
        catch (failure) {
            if (playing.current !== current || !wantsPlayback.current) return;
            if (failure.name === "NotAllowedError") pause();
            else if (failure.name !== "AbortError") {
                setState("error");
                setError("音频暂时无法播放，请重试。");
            }
        }
    }

    async function start(position, unlock = false) {
        if (!position) return;
        request.current?.abort();
        wantsPlayback.current = true;
        const warm = prefetch.current;
        const next = playing.current?.next;
        const continuing = next?.chapter === position.chapter && next.offset === position.offset;
        prefetch.current = null;
        setForegroundRange(range => coversPosition(range, position) ? range :
            coversPosition(backgroundRange, position) ? backgroundRange : null);
        setBackgroundRange(null);
        const reuse = (warm?.local || warm?.data) && warm.position.chapter === position.chapter &&
            warm.position.offset === position.offset;
        if (!reuse) warm?.controller.abort();
        const controller = reuse ? warm.controller : new AbortController();
        request.current = controller;
        const media = audio.current;
        requestedPosition.current = position;
        if (userId) rememberListeningPosition(userId, book.id, position);
        setTrack(null);
        playing.current = null;
        seeking.current = null;
        clearAudio(media);
        if (unlock) unlockPlayback(media);
        setState("preparing");
        setError("");
        updateTime(0);
        setDuration(0);
        try {
            let local = reuse ? warm.local ?? await warm.download : await readOfflineAudio(userId, book.id, position);
            if (controller.signal.aborted) return;
            if (!local && !navigator.onLine) throw new Error("这段音频尚未下载，联网后可以继续听书。");
            const data = local?.track ?? (reuse ? warm.data : await requestTrack(path, position, controller.signal, false, setForegroundRange));
            if (controller.signal.aborted) return;
            noteReady(data);
            setForegroundRange(null);
            if (continuing && !local && !reuse && !controller.signal.aborted) {
                local = await downloadAudio(userId, book.id, position, data, apiUrl(data.url), controller.signal).catch(() => null);
            }
            if (controller.signal.aborted) return;
            playing.current = data;
            seeking.current = position.voice === narrator && position.start === data.start && position.end === data.end &&
                Number.isFinite(position.time) ?
                position.time : (data.cues?.find(cue => cue.end > position.offset) ?? data.cues?.at(-1))?.time ?? 0;
            setTrack(data);
            const mediaUrl = local ? offlineAudioSource(local, navigator.onLine) : apiUrl(data.url);
            if (mediaUrl.startsWith("blob:")) audioObjectUrl.current = mediaUrl;
            media.src = mediaUrl;
            media.playbackRate = playbackRate.current;
            request.current = null;
            setState(wantsPlayback.current ? "loading" : "paused");
            warmNext(data.next);
        } catch (failure) {
            if (controller.signal.aborted) return;
            request.current = null;
            setForegroundRange(null);
            wantsPlayback.current = false;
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
            updateTime(media.currentTime);
        }
        if (wantsPlayback.current) play();
    }

    function onTime() {
        const media = audio.current;
        const current = playing.current;
        if (!current || seeking.current !== null) return;
        updateTime(media.currentTime);
        storeCheckpoint(media);
        if (sleep && deadline.current <= Date.now()) {
            pause();
            chooseSleep(0);
        }
    }

    function onEnded() {
        if (!playing.current || !wantsPlayback.current) return;
        if (deadline.current && deadline.current <= Date.now()) {
            chooseSleep(0);
            pause();
            return;
        }
        if (playing.current.next) start(playing.current.next);
        else {
            playing.current = null;
            wantsPlayback.current = false;
            if (userId) rememberListeningPosition(userId, book.id, null);
            setState("finished");
        }
    }

    function seek(seconds) {
        const media = audio.current;
        if (!Number.isFinite(media.duration)) return;
        media.currentTime = Math.max(0, Math.min(seconds, media.duration));
        updateTime(media.currentTime);
        storeCheckpoint(media, true);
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
        start(currentCheckpoint(audio.current) ?? requestedPosition.current, true);
    }

    useEffect(() => {
        if (!track || !navigator.mediaSession || !window.MediaMetadata) return;
        navigator.mediaSession.metadata = new MediaMetadata({title: book.title, artist: book.author, album: track.title});
        reportMediaAction("play", play);
        reportMediaAction("pause", pause);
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
    const cursor = track ? characterAt(track, duration, time) : position?.offset;
    const waiting = state === "preparing" || state === "loading" ? requestedPosition.current : null;
    return {start, stop, play, pause, retry, state, error, cursor, position,
        waiting, readyRanges, foregroundRange, backgroundRange,
        rate, setRate: value => setRate(Number(value.toFixed(2))), sleep, chooseSleep,
        audioProps: {
            ref: audio, preload: "metadata", playsInline: true,
            onLoadedMetadata: onLoaded, onTimeUpdate: onTime, onEnded,
            onSeeked: onTime,
            onDurationChange: () => {
                if (playing.current && Number.isFinite(audio.current.duration)) setDuration(audio.current.duration);
            },
            onPlaying: () => {
                if (!playing.current) return;
                if (wantsPlayback.current) setState("playing");
                else audio.current.pause();
            },
            onPause: () => {
                if (playing.current && seeking.current === null && audio.current.paused && !audio.current.ended) {
                    wantsPlayback.current = false;
                    storeCheckpoint(audio.current, true);
                    setState("paused");
                }
            },
            onError: () => {
                if (playing.current) {
                    setState("error");
                    setError("音频暂时无法播放，请重试。");
                }
            },
        }};
}
