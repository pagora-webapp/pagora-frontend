import assert from "node:assert/strict";
import test from "node:test";
import {readerHistory, viewLink} from "./navigation.js";

const site = path => new URL(path, "https://pagora.test");
const readPath = "/read/143c9429-8493-4f85-b0e9-8db9526cb675/";

test("chapter turns replace the current reading entry and preserve the selected list", () => {
    const from = site("/shelf/?view=uploads");
    const reader = site(readPath);
    const entry = readerHistory(from, reader, null, false);
    assert.deepEqual(entry, {replace: false, state: {readerSource: {path: "/shelf/?view=uploads", back: true}}});
    assert.deepEqual(readerHistory(reader, site(readPath + "?c=2"), entry.state, false),
        {replace: true, state: entry.state});
});

test("return navigation remembers a shared excerpt and a direct reading link remains safe", () => {
    const reader = site(readPath + "?c=2&at=31");
    const excerpt = site("/?excerpt=143c9429-8493-4f85-b0e9-8db9526cb675");
    assert.equal(readerHistory(excerpt, reader, null, false).state.readerSource.path, excerpt.pathname + excerpt.search);
    assert.deepEqual(readerHistory(reader, site(readPath + "?c=1"), null, false), {replace: true, state: {}});
    assert.equal(viewLink("/shelf/", "reading", "reading"), "/shelf/");
});
