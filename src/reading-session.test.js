import assert from "node:assert/strict";
import test from "node:test";
import {spokenCharacter} from "./audiobook-timing.js";
import {resumableRoute} from "./reading-session.js";

const site = path => new URL(path, "https://pagora.test");

test("restores the reading and shelf screens without reopening a share or authorization", () => {
    assert.equal(resumableRoute(site("/read/143c9429-8493-4f85-b0e9-8db9526cb675/?c=2&at=31&note=7")),
        "/read/143c9429-8493-4f85-b0e9-8db9526cb675/");
    assert.equal(resumableRoute(site("/shelf/?view=uploads")), "/shelf/?view=uploads");
    assert.equal(resumableRoute(site("/shelf/?uploads=1")), "/shelf/?view=uploads");
    assert.equal(resumableRoute(site("/?excerpt=143c9429")), null);
    assert.equal(resumableRoute(site("/?auth=linked")), null);
});

test("audio reaches a page boundary at its proportion of the current sentence", () => {
    const boundary = 132;
    const at = time => spokenCharacter(100, 180, 10, 14, time);
    assert.equal(at(9), 100);
    assert.equal(at(11.599), boundary - 1);
    assert.equal(at(11.6), boundary);
    assert.equal(at(14), 179);
    assert.equal(spokenCharacter(100, 180, 10, 10, 12), 100);
});
