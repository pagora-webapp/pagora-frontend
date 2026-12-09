import {useEffect, useState} from "react";
import {api} from "./api";

export function useResource(path, load = api, initial) {
    const [state, setState] = useState(null);
    useEffect(() => {
        if (!path) return;
        const request = new AbortController();
        load(path, {signal: request.signal}).then(data => {
            if (!request.signal.aborted) setState({path, data});
        }).catch(error => {
            if (!request.signal.aborted && error.name !== "AbortError") setState({path, error});
        });
        return () => request.abort();
    }, [path, load]);
    return state?.path === path ? state : {data: initial};
}
