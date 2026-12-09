import {useEffect, useState} from "react";
import {api} from "./api";

export function useResource(path) {
    const [state, setState] = useState(null);
    useEffect(() => {
        const request = new AbortController();
        api(path, {signal: request.signal}).then(data => {
            setState({path, data});
        }).catch(error => {
            if (error.name !== "AbortError") setState({path, error});
        });
        return () => request.abort();
    }, [path]);
    return state?.path === path ? state : {};
}
