function csrf() {
    return decodeURIComponent(document.cookie.match(/(?:^|; )pagora_csrf=([^;]+)/)?.[1] ?? "");
}

export async function api(path, {method = "GET", data, keepalive = false, signal} = {}) {
    const headers = {Accept: "application/json"};
    if (method !== "GET") headers["X-CSRFToken"] = csrf();
    const isJSON = data !== undefined && !(data instanceof FormData);
    if (isJSON) headers["Content-Type"] = "application/json";
    const response = await fetch(path, {
        method, headers, body: isJSON ? JSON.stringify(data) : data, keepalive, signal,
    });
    let result;
    try {
        result = await response.json();
    } catch {
        throw new Error("服务暂时不可用，请稍后再试。");
    }
    if (!response.ok) {
        const error = new Error(result.error || "暂时无法完成，请稍后重试。");
        error.status = response.status;
        throw error;
    }
    return result;
}

export function urlFor(book, chapter, start, noteId) {
    const params = new URLSearchParams();
    if (chapter !== undefined) params.set("c", chapter);
    if (start !== undefined) params.set("at", start);
    if (noteId !== undefined) params.set("note", noteId);
    return `/read/${book}/${params.size ? "?" + params : ""}`;
}
