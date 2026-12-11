import assert from "node:assert/strict";
import test from "node:test";
import {offlineAudioSource} from "./offline-audio.js";

test("an offline media source contains the complete download across base64 chunk boundaries", () => {
    const bytes = Uint8Array.from({length: 70001}, (_, index) => index % 251);
    const source = offlineAudioSource({buffer: bytes.buffer, type: "audio/mpeg"}, false);
    const prefix = "data:audio/mpeg;base64,";
    assert(source.startsWith(prefix));
    assert.deepEqual(new Uint8Array(Buffer.from(source.slice(prefix.length), "base64")), bytes);
});
