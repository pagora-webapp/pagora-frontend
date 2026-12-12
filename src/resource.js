import {useCallback, useEffect, useState} from "react";
import {api} from "./api";

export function useResource(path, load = api, initial) {
    const [state, setState] = useState(null);
    const [attempt, setAttempt] = useState(0);
    const retry = useCallback(() => setAttempt(value => value + 1), []);
    useEffect(() => {
        if (!path) return;
        const request = new AbortController();
        load(path, {signal: request.signal}).then(data => {
            if (!request.signal.aborted) setState({path, attempt, data});
        }).catch(error => {
            if (!request.signal.aborted && error.name !== "AbortError") setState({path, attempt, error});
        });
        return () => request.abort();
    }, [path, load, attempt]);
    const current = state?.path === path ? state : null;
    if (current?.attempt === attempt) return {...current, retry};
    return {data: current?.data ?? initial, retry};
}
