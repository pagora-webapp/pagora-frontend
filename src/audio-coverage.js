import {useEffect, useMemo, useState} from "react";
import {api} from "./api";
import {offlineAudioRanges} from "./offline-audio";

const empty = [];

export function useAudioCoverage(path, owner, book, chapter, player) {
    const [cloud, setCloud] = useState(empty);
    const [device, setDevice] = useState(empty);
    const [online, setOnline] = useState(() => navigator.onLine);
    const known = player.readyRanges[chapter] ?? empty;
    const {foregroundRange, backgroundRange} = player;

    useEffect(() => {
        if (owner == null) return;
        let timer, request;
        function refresh() {
            clearTimeout(timer);
            request?.abort();
            request = new AbortController();
            const {signal} = request;
            setOnline(navigator.onLine);
            offlineAudioRanges(owner, book, chapter).then(ranges => {
                if (!signal.aborted) setDevice(ranges);
            }).catch(() => {});
            if (!navigator.onLine) return;
            api(`${path}chapters/${chapter}/audio/coverage/`, {signal}).then(({ranges}) => {
                if (signal.aborted || !Array.isArray(ranges)) return;
                setCloud(ranges);
                if (ranges.some(range => range.state === "preparing")) timer = setTimeout(refresh, 8000);
            }).catch(() => {});
        }
        refresh();
        window.addEventListener("online", refresh);
        window.addEventListener("offline", refresh);
        return () => {
            request.abort();
            clearTimeout(timer);
            window.removeEventListener("online", refresh);
            window.removeEventListener("offline", refresh);
        };
    }, [path, owner, book, chapter]);

    return useMemo(() => {
        if (owner == null) return empty;
        if (!online) return device;
        const loading = [foregroundRange, backgroundRange].filter(range => range?.chapter === chapter);
        return [...cloud, ...device, ...known, ...loading];
    }, [owner, chapter, online, cloud, device, known, foregroundRange, backgroundRange]);
}
