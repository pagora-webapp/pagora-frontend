import assert from "node:assert/strict";
import {test} from "node:test";
import {activityTime} from "./activity-time.js";

test("formats the activity timeline relative to the Shanghai calendar", () => {
    const now = Date.parse("2026-12-10T13:00:00+08:00");
    const examples = [
        ["2026-12-10T12:59:30+08:00", "刚刚"],
        ["2026-12-10T12:42:00+08:00", "18分钟前"],
        ["2026-12-10T09:00:00+08:00", "4小时前"],
        ["2026-12-09T23:30:00+08:00", "昨天"],
        ["2026-12-07T23:30:00+08:00", "星期一"],
        ["2026-12-03T23:30:00+08:00", "12月3日"],
        ["2025-12-31T23:30:00+08:00", "2025年12月31日"],
    ];
    for (const [date, label] of examples) assert.equal(activityTime(date, now), label);
});
