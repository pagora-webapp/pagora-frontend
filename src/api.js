const configuredOrigin = location.origin === import.meta.env.VITE_PAGORA_MIRROR_ORIGIN
    ? location.origin : import.meta.env.VITE_PAGORA_API_ORIGIN;
const apiOrigin = new URL(configuredOrigin || location.origin).origin;
let sessionCsrf = "";

export function apiUrl(path) {
    return new URL(path, apiOrigin).href;
}

function csrf() {
    return sessionCsrf || decodeURIComponent(document.cookie.match(/(?:^|; )pagora_csrf=([^;]+)/)?.[1] ?? "");
}

export async function api(path, {method = "GET", data, keepalive = false, signal} = {}) {
    const headers = {Accept: "application/json"};
    if (method !== "GET") headers["X-CSRFToken"] = csrf();
    const isJSON = data !== undefined && !(data instanceof FormData);
    if (isJSON) headers["Content-Type"] = "application/json";
    const url = new URL(apiUrl(path));
    if (url.origin !== apiOrigin) throw new Error("请求地址不在页间服务范围内。");
    const response = await fetch(url, {
        method, headers, body: isJSON ? JSON.stringify(data) : data, credentials: "include", keepalive, signal,
    });
    let result;
    try {
        result = await response.json();
    } catch {
        const error = new Error("服务暂时不可用，请稍后再试。");
        error.status = response.status;
        throw error;
    }
    if (!response.ok) {
        const error = new Error(result.error || "暂时无法完成，请稍后重试。");
        error.status = response.status;
        throw error;
    }
    if (typeof result.csrfToken === "string") sessionCsrf = result.csrfToken;
    return result;
}

export function urlFor(book, chapter, start, noteId) {
    const params = new URLSearchParams();
    if (chapter !== undefined) params.set("c", chapter);
    if (start !== undefined) params.set("at", start);
    if (noteId !== undefined) params.set("note", noteId);
    return `/read/${book}/${params.size ? "?" + params : ""}`;
}

export function bookURL(book) {
    return `/books/${book}/`;
}
