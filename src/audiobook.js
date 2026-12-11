import {useEffect, useMemo, useRef, useState} from "react";
import {api, apiUrl} from "./api";
import {spokenCharacter} from "./audiobook-timing";
import {downloadAudio, offlineAudioSource, readOfflineAudio} from "./offline-audio";
import {readListeningPosition, rememberListeningPosition} from "./reading-session";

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

async function requestTrack(path, position, signal, prefetch = false) {
    const deadline = Date.now() + 720000;
    while (Date.now() < deadline) {
        const result = await api(`${path}chapters/${position.chapter}/audio/`, {
            method: "POST", data: {at: position.offset, sentence: true, aligned: true, prepareNext: !prefetch, prefetch},
            signal,
        });
        if (result.state === "ready") return result;
        if (result.state !== "preparing") break;
        await wait(Math.max(1, Math.min(result.retryAfter || 5, 15)) * 1000, signal);
    }
    throw new Error("音频暂未生成，请稍后重试。");
}

function cueIndex(track, time) {
    return Math.max(0, track.cues?.findLastIndex(cue => cue.time <= time) ?? 0);
}

function characterAt(track, duration, time) {
    const index = cueIndex(track, time);
    const cue = track.cues?.[index];
    return spokenCharacter(cue?.start ?? track.start, cue?.end ?? track.end,
        cue?.time ?? 0, track.cues?.[index + 1]?.time ?? duration, time);
}

function readSettings(key) {
    try { return JSON.parse(localStorage.getItem(key)) || {}; }
    catch { return {}; }
}

function reportMediaAction(name, handler) {
    try { navigator.mediaSession?.setActionHandler(name, handler); }
    catch { /* The browser only supports a subset of actions. */ }
}

export function useAudiobook(path, book, userId, resumeDevice) {
    const key = `pagora-listening:${userId ?? "guest"}:${book?.id ?? ""}`;
    const [resume] = useState(() => userId && resumeDevice ? readListeningPosition(userId, book.id) : null);
    const [rate, setRate] = useState(() => {
        const stored = readSettings(key).rate;
        return rates.includes(stored) ? stored : 1;
    });
    const [track, setTrack] = useState(null);
    const [state, setState] = useState(resume ? "paused" : "idle");
    const [error, setError] = useState("");
    const [time, setTime] = useState(resume?.time ?? 0);
    const [duration, setDuration] = useState(0);
    const [sleep, setSleep] = useState(0);
    const audio = useRef(null);
    const audioObjectUrl = useRef(null);
    const request = useRef(null);
    const prefetch = useRef(null);
    const seeking = useRef(null);
    const playing = useRef(null);
    const deadline = useRef(0);
    const requestedPosition = useRef(resume);
    const lastCheckpoint = useRef(0);
    const sampledTime = useRef(0);
    const playbackRate = useRef(rate);
    playbackRate.current = rate;

    useEffect(() => {
        const saved = readSettings(key);
        setRate(rates.includes(saved.rate) ? saved.rate : 1);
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
            audio.current?.pause();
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
                return;
            }
            const data = await requestTrack(path, next, signal, true);
            signal.throwIfAborted();
            warm.data = data;
            warm.download = downloadAudio(userId, book.id, next, data, apiUrl(data.url), signal).catch(() => null);
            warm.local = await warm.download;
        }).catch(() => {
            if (prefetch.current === warm) prefetch.current = null;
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
        prefetch.current?.controller.abort();
        prefetch.current = null;
        playing.current = null;
        seeking.current = null;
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

    async function play() {
        const current = playing.current;
        if (!current) {
            if (requestedPosition.current) start(requestedPosition.current, true);
            return;
        }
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
        const next = playing.current?.next;
        const continuing = next?.chapter === position.chapter && next.offset === position.offset;
        prefetch.current = null;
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
        if (unlock) {
            media.src = silence;
            media.play().catch(() => {});
        }
        setState("preparing");
        setError("");
        updateTime(0);
        setDuration(0);
        try {
            let local = reuse ? warm.local ?? await warm.download : await readOfflineAudio(userId, book.id, position);
            if (controller.signal.aborted) return;
            if (!local && !navigator.onLine) throw new Error("这段音频尚未下载，联网后可以继续听书。");
            const data = local?.track ?? (reuse ? warm.data : await requestTrack(path, position, controller.signal));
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
            setState("loading");
            warmNext(data.next);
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
            updateTime(media.currentTime);
        }
        play();
    }

    function onTime() {
        const media = audio.current;
        const current = playing.current;
        if (!current || seeking.current !== null) return;
        updateTime(media.currentTime);
        storeCheckpoint(media);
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
        if (playing.current.next) start(playing.current.next);
        else {
            playing.current = null;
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
    const cursor = track ? characterAt(track, duration, time) : position?.offset;
    return {start, stop, play, retry, state, error, cursor,
        track, position, time, duration, seek, adjacent,
        hasPrevious: Boolean(track?.previous || index > 0),
        hasNext: Boolean(track?.next || track?.cues?.[index + 1]),
        rate, setRate, sleep, chooseSleep,
        pause: () => audio.current.pause(),
        audioProps: {
            ref: audio, preload: "metadata", playsInline: true,
            onLoadedMetadata: onLoaded, onTimeUpdate: onTime, onEnded,
            onSeeked: onTime,
            onDurationChange: () => {
                if (playing.current && Number.isFinite(audio.current.duration)) setDuration(audio.current.duration);
            },
            onPlay: () => { if (playing.current) setState("playing"); }, onPause: () => {
                if (playing.current && seeking.current === null && !audio.current.ended) {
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
