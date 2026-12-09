import {gunzipSync, strFromU8} from "fflate";

export async function loadChapter(path, {signal}) {
    const response = await fetch(path, {signal});
    if (!response.ok) {
        const error = new Error("暂时无法读取本节正文，请稍后重试。");
        error.status = response.status;
        throw error;
    }
    const compressed = new Uint8Array(await response.arrayBuffer());
    return JSON.parse(strFromU8(gunzipSync(compressed)));
}
