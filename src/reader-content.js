import {gunzipSync, strFromU8} from "fflate";
import {apiUrl} from "./api";
import {withDeadline} from "./request-deadline";

export async function loadChapter(path, {signal}) {
    const credentials = new URL(path).origin === new URL(apiUrl("/")).origin ? "include" : "omit";
    const bytes = await withDeadline(async requestSignal => {
        const response = await fetch(path, {signal: requestSignal, credentials, referrerPolicy: "no-referrer"});
        if (!response.ok) {
            const error = new Error("暂时无法读取本节正文，请稍后重试。");
            error.status = response.status;
            throw error;
        }
        return new Uint8Array(await response.arrayBuffer());
    }, signal, 16000);
    const gzipped = bytes[0] === 0x1f && bytes[1] === 0x8b;
    return JSON.parse(strFromU8(gzipped ? gunzipSync(bytes) : bytes));
}
