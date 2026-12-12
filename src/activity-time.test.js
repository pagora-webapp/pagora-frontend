import assert from "node:assert/strict";
import {test} from "node:test";
import {activityTime, groupActivity} from "./activity-time.js";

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

test("groups activity by Shanghai day and sorts each day's events newest first", () => {
    const today = {id: 1, readingAt: "2026-12-11T16:10:00Z"};
    const yesterday = {id: 2, readingAt: "2026-12-11T15:50:00Z"};
    const newer = {id: 3, readingAt: "2026-12-11T16:55:00Z"};
    const days = groupActivity([today, yesterday, newer], Date.parse("2026-12-11T17:00:00Z"));
    assert.deepEqual(days.map(group => [group.label, group.entries.map(entry => entry.id)]), [["今天", [3, 1]], ["昨天", [2]]]);
});
