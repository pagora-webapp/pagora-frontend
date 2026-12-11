import assert from "node:assert/strict";
import test from "node:test";
import {RATE_MARKS, playbackRateLabel, snapPlaybackRate} from "./playback-rate.js";

test("playback speed attracts nearby values to each marked speed", () => {
    for (const mark of RATE_MARKS) {
        assert.equal(snapPlaybackRate(mark - 0.06), mark);
        assert.equal(snapPlaybackRate(mark + 0.06), mark);
    }
    assert.equal(snapPlaybackRate(1.36), 1.35);
    assert.equal(snapPlaybackRate(2.47), 2.45);
    assert.equal(snapPlaybackRate(4), 3);
    assert.equal(playbackRateLabel(1), "1.0×");
    assert.equal(playbackRateLabel(1.75), "1.75×");
});
