import {useEffect, useRef, useState} from "react";
import {api, apiUrl} from "./api";

const rates = [0.75, 1, 1.25, 1.5, 1.75, 2];
export {rates};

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

async function requestTrack(path, position, voice, signal) {
    const deadline = Date.now() + 240000;
    while (Date.now() < deadline) {
        const result = await api(`${path}chapters/${position.chapter}/audio/`, {
            method: "POST", data: {voice, at: position.offset}, signal,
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

function offsetAt(track, time) {
    return track.cues.findLast(([, ms]) => ms <= time * 1000)?.[0] ?? track.start;
}

function timeAt(track, offset) {
    const cue = track.cues.find(([at]) => at >= offset);
    return (cue ?? track.cues.at(-1))?.[1] / 1000 || 0;
}

function reportMediaAction(name, handler) {
    try { navigator.mediaSession?.setActionHandler(name, handler); }
    catch { /* The browser only supports a subset of actions. */ }
}

export function useAudiobook(path, book, userId) {
    const key = `pagora-listening:${userId ?? "guest"}:${book?.id ?? ""}`;
    const [voice, setVoice] = useState(() => readSettings(key).voice || "male");
    const [rate, setRate] = useState(() => {
        const stored = readSettings(key).rate;
        return rates.includes(stored) ? stored : 1;
    });
    const [resume, setResume] = useState(() => readSettings(key).position || null);
    const [catalog, setCatalog] = useState(null);
    const [catalogError, setCatalogError] = useState("");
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
    const catalogRequest = useRef(null);
    const prefetch = useRef(null);
    const seeking = useRef(null);
    const playing = useRef(null);
    const savedAt = useRef(0);
    const deadline = useRef(0);
    const currentVoice = useRef(voice);
    const requestedPosition = useRef(null);
    const autoplay = useRef(true);
    const settings = useRef({voice, rate});
    settings.current = {voice, rate};

    useEffect(() => {
        const saved = readSettings(key);
        setVoice(saved.voice || "male");
        setRate(rates.includes(saved.rate) ? saved.rate : 1);
        setResume(saved.position || null);
    }, [key]);

    function savePosition(force = false) {
        const current = playing.current;
        const media = audio.current;
        if (!media || !current || seeking.current || (!force && Date.now() - savedAt.current < 5000)) return;
        savedAt.current = Date.now();
        const position = {chapter: current.chapter, offset: offsetAt(current, media.currentTime)};
        // Use media time when this voice returns no alignment data.
        if (!current.hasTiming) Object.assign(position, {time: media.currentTime, start: current.start, voice: currentVoice.current});
        setResume(position);
        try { localStorage.setItem(key, JSON.stringify({...settings.current, position})); } catch { /* optional */ }
    }

    useEffect(() => {
        const media = audio.current;
        const save = () => savePosition(true);
        window.addEventListener("pagehide", save);
        return () => {
            save();
            catalogRequest.current?.abort();
            catalogRequest.current = null;
            request.current?.abort();
            prefetch.current?.controller.abort();
            media?.pause();
            window.removeEventListener("pagehide", save);
        };
    }, [key]);

    useEffect(() => {
        if (audio.current) audio.current.playbackRate = rate;
        try { localStorage.setItem(key, JSON.stringify({...readSettings(key), voice, rate})); } catch { /* optional */ }
    }, [voice, rate, key]);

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

    async function loadVoices() {
        if (catalogRequest.current) return;
        const controller = new AbortController();
        catalogRequest.current = controller;
        setCatalogError("");
        try {
            const result = await api("/api/audiobook/voices/", {signal: controller.signal});
            setCatalog(result);
            setVoice(current => result.voices.some(item => item.id === current) ? current : result.voices[0]?.id || "male");
        } catch (failure) {
            if (!controller.signal.aborted) setCatalogError(failure.message);
        } finally {
            if (catalogRequest.current === controller) catalogRequest.current = null;
        }
    }

    function open(position) {
        setTarget(position);
        const current = playing.current;
        const previous = current ? {chapter: current.chapter, offset: offsetAt(current, audio.current.currentTime)} :
            requestedPosition.current;
        setNewTarget(Boolean(previous && (position.chapter !== previous.chapter || position.offset !== previous.offset)));
        if (!catalog) loadVoices();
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

    async function start(position = target, nextVoice = voice, shouldPlay = true) {
        if (!position) return;
        savePosition(true);
        request.current?.abort();
        const warm = prefetch.current;
        prefetch.current = null;
        const reuse = warm?.voice === nextVoice && warm.position.chapter === position.chapter &&
            warm.position.offset === position.offset;
        if (!reuse) warm?.controller.abort();
        const controller = reuse ? warm.controller : new AbortController();
        request.current = controller;
        const media = audio.current;
        autoplay.current = shouldPlay;
        requestedPosition.current = position;
        setNewTarget(false);
        setTrack(null);
        playing.current = null;
        seeking.current = null;
        media.pause();
        media.removeAttribute("src");
        media.load();
        currentVoice.current = nextVoice;
        setVoice(nextVoice);
        setTarget(position);
        setState("preparing");
        setError("");
        setTime(0);
        setDuration(0);
        try {
            const data = reuse ? await warm.promise : await requestTrack(path, position, nextVoice, controller.signal);
            if (controller.signal.aborted) return;
            if (!data) {
                request.current = null;
                return start(position, nextVoice, shouldPlay);
            }
            playing.current = data;
            seeking.current = position.voice === nextVoice && position.start === data.start ?
                position.time : timeAt(data, position.offset);
            setTrack(data);
            media.src = apiUrl(data.url);
            media.playbackRate = settings.current.rate;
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
        if (autoplay.current) play();
        else setState("paused");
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
        prefetch.current = {position: current.next, voice: currentVoice.current, controller,
            promise: requestTrack(path, current.next, currentVoice.current, controller.signal).catch(() => null)};
    }

    function onEnded() {
        savePosition(true);
        if (deadline.current && deadline.current <= Date.now()) {
            chooseSleep(0);
            setState("paused");
            return;
        }
        if (playing.current?.next) start(playing.current.next, currentVoice.current);
        else setState("finished");
    }

    function seek(seconds) {
        const media = audio.current;
        if (!Number.isFinite(media.duration)) return;
        media.currentTime = Math.max(0, Math.min(seconds, media.duration));
        setTime(media.currentTime);
        savePosition(true);
    }

    function selectVoice(nextVoice) {
        const current = playing.current;
        const position = current && {chapter: current.chapter, offset: offsetAt(current, audio.current.currentTime)};
        if (position || state === "preparing" || state === "loading") {
            start(position || requestedPosition.current, nextVoice, state !== "paused" && state !== "finished");
        }
        else setVoice(nextVoice);
    }

    function retry() {
        const current = playing.current;
        const position = current ? {
            chapter: current.chapter, offset: offsetAt(current, audio.current.currentTime),
            time: audio.current.currentTime, start: current.start, voice: currentVoice.current,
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

    const position = track && {chapter: track.chapter, offset: offsetAt(track, time)};
    return {catalog, catalogError, loadVoices, target, newTarget, open, start, stop, play, retry, state, error, track, position, resume,
        time, duration, seek, voice, selectVoice, rate, setRate, sleep, chooseSleep,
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
