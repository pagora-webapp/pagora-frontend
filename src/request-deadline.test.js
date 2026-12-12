import assert from "node:assert/strict";
import test from "node:test";
import {withDeadline} from "./request-deadline.js";

const stalled = signal => new Promise((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), {once: true});
});

test("returns a retryable timeout for a stalled request and preserves caller cancellation", async () => {
    await assert.rejects(withDeadline(stalled, undefined, 5), {name: "TimeoutError"});
    const controller = new AbortController();
    const request = withDeadline(stalled, controller.signal, 5000);
    controller.abort();
    await assert.rejects(request, {name: "AbortError"});
    assert.equal(await withDeadline(async () => "chapter", undefined, 100), "chapter");
});
