import {useEffect, useRef, useState} from "react";
import {api, apiUrl} from "./api";

const rates = [0.75, 1, 1.25, 1.5, 1.75, 2];
export {rates};

const narrator = "mimo-birch";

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

async function requestTrack(path, position, signal) {
    const deadline = Date.now() + 240000;
    while (Date.now() < deadline) {
        const result = await api(`${path}chapters/${position.chapter}/audio/`, {
            method: "POST", data: {at: position.offset}, signal,
        });
        if (result.state === "ready") return result;
        if (result.state !== "preparing") break;
        await wait(Math.max(1, Math.min(result.retryAfter || 5, 15)) * 1000, signal);
    }
    throw new Error("音频暂未生成，请稍后重试。");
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
    const [resume, setResume] = useState(() => readSettings(key).position || null);
    const [available, setAvailable] = useState(null);
    const [availabilityError, setAvailabilityError] = useState("");
    const [target, setTarget] = useState(null);
    const [newTarget, setNewTarget] = useState(false);
    const [track, setTrack] = useState(null);
    const [state, setState] = useState("idle");
    const [error, setError] = useState("");
    const [time, setTime] = useState(0);
    const [duration, setDuration] = useState(0);
    const [sleep, setSleep] = useState(0);
    const audio = useRef(null);
    const request = useRef(null);
    const availabilityRequest = useRef(null);
    const prefetch = useRef(null);
    const seeking = useRef(null);
    const playing = useRef(null);
    const savedAt = useRef(0);
    const deadline = useRef(0);
    const requestedPosition = useRef(null);
    const playbackRate = useRef(rate);
    playbackRate.current = rate;

    useEffect(() => {
        const saved = readSettings(key);
        setRate(rates.includes(saved.rate) ? saved.rate : 1);
        setResume(saved.position || null);
    }, [key]);

    function savePosition(force = false) {
        const current = playing.current;
        const media = audio.current;
        if (!media || !current || seeking.current || (!force && Date.now() - savedAt.current < 5000)) return;
        savedAt.current = Date.now();
        const position = {chapter: current.chapter, offset: current.start, start: current.start,
            time: media.currentTime, voice: narrator};
        setResume(position);
        try { localStorage.setItem(key, JSON.stringify({rate: playbackRate.current, position})); } catch { /* optional */ }
    }

    useEffect(() => {
        const media = audio.current;
        const save = () => savePosition(true);
        window.addEventListener("pagehide", save);
        return () => {
            save();
            availabilityRequest.current?.abort();
            availabilityRequest.current = null;
            request.current?.abort();
            prefetch.current?.controller.abort();
            media?.pause();
            window.removeEventListener("pagehide", save);
        };
    }, [key]);

    useEffect(() => {
        if (audio.current) audio.current.playbackRate = rate;
        try { localStorage.setItem(key, JSON.stringify({position: readSettings(key).position, rate})); } catch { /* optional */ }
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

    async function checkAvailability() {
        if (availabilityRequest.current) return;
        const controller = new AbortController();
        availabilityRequest.current = controller;
        setAvailabilityError("");
        try {
            const result = await api("/api/audiobook/voices/", {signal: controller.signal});
            setAvailable(result.voices.some(option => option.id === narrator));
        } catch (failure) {
            if (!controller.signal.aborted) setAvailabilityError(failure.message);
        } finally {
            if (availabilityRequest.current === controller) availabilityRequest.current = null;
        }
    }

    function open(position) {
        setTarget(position);
        const current = playing.current;
        const previous = current ? {chapter: current.chapter, offset: current.start} :
            requestedPosition.current;
        setNewTarget(Boolean(previous && (position.chapter !== previous.chapter || position.offset !== previous.offset)));
        if (!available) checkAvailability();
    }

    function stop() {
        savePosition(true);
        request.current?.abort();
        prefetch.current?.controller.abort();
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
        setNewTarget(false);
        requestedPosition.current = null;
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

    async function start(position = target) {
        if (!position) return;
        savePosition(true);
        request.current?.abort();
        const warm = prefetch.current;
        prefetch.current = null;
        const reuse = warm?.position.chapter === position.chapter &&
            warm.position.offset === position.offset;
        if (!reuse) warm?.controller.abort();
        const controller = reuse ? warm.controller : new AbortController();
        request.current = controller;
        const media = audio.current;
        requestedPosition.current = position;
        setNewTarget(false);
        setTrack(null);
        playing.current = null;
        seeking.current = null;
        media.pause();
        media.removeAttribute("src");
        media.load();
        setTarget(position);
        setState("preparing");
        setError("");
        setTime(0);
        setDuration(0);
        try {
            const data = reuse ? await warm.promise : await requestTrack(path, position, controller.signal);
            if (controller.signal.aborted) return;
            if (!data) {
                request.current = null;
                return start(position);
            }
            playing.current = data;
            seeking.current = position.voice === narrator && position.start === data.start && Number.isFinite(position.time) ?
                position.time : 0;
            setTrack(data);
            media.src = apiUrl(data.url);
            media.playbackRate = playbackRate.current;
            setState("loading");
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
        if (!current || seeking.current) return;
        setTime(media.currentTime);
        savePosition();
        if (sleep && deadline.current <= Date.now()) {
            media.pause();
            chooseSleep(0);
        }
        if (media.paused || !current.next || prefetch.current || !(media.duration - media.currentTime <= 75) ||
            (deadline.current && Date.now() + (media.duration - media.currentTime) * 1000 / rate >= deadline.current)) return;
        const controller = new AbortController();
        prefetch.current = {position: current.next, controller,
            promise: requestTrack(path, current.next, controller.signal).catch(() => null)};
    }

    function onEnded() {
        savePosition(true);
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
        savePosition(true);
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
        reportMediaAction("seekbackward", event => seek(audio.current.currentTime - (event.seekOffset ?? 15)));
        reportMediaAction("seekforward", event => seek(audio.current.currentTime + (event.seekOffset ?? 15)));
        reportMediaAction("seekto", event => seek(event.seekTime));
        return () => {
            navigator.mediaSession.metadata = null;
            for (const action of ["play", "pause", "seekbackward", "seekforward", "seekto"]) reportMediaAction(action, null);
        };
    }, [track, book]);

    const position = track && {chapter: track.chapter, offset: track.start};
    return {available, availabilityError, checkAvailability, target, newTarget, open, start, stop, play, retry, state, error,
        track, position, resume, time, duration, seek, rate, setRate, sleep, chooseSleep,
        pause: () => audio.current.pause(),
        audioProps: {
            ref: audio, preload: "metadata", playsInline: true,
            onLoadedMetadata: onLoaded, onTimeUpdate: onTime, onEnded,
            onDurationChange: () => {
                if (playing.current && Number.isFinite(audio.current.duration)) setDuration(audio.current.duration);
            },
            onPlay: () => setState("playing"), onPause: () => {
                if (playing.current && seeking.current === null && !audio.current.ended) setState("paused");
                savePosition(true);
            },
            onError: () => {
                if (playing.current) {
                    setState("error");
                    setError("音频暂时无法播放，请重试。");
                }
            },
        }};
}
