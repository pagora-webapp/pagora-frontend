import assert from "node:assert/strict";
import test from "node:test";
import {lastTextColumn} from "./reader-pagination.js";

function textGeometry(...runs) {
    let selected;
    const range = {
        selectNodeContents(node) { selected = node; },
        getClientRects() { return selected; },
    };
    return [range, -250, 250, runs.map(node => ({node}))];
}

test("counts visible columns before trailing hidden or empty text", () => {
    const paragraph = [
        {left: -250, width: 125, height: 24},
        {left: 0, width: 150, height: 24},
        {left: 250, width: 75, height: 24},
        {left: 500, width: 0, height: 24},
    ];
    assert.equal(lastTextColumn(...textGeometry(paragraph, [])), 2);
});

test("counts an empty section or a one-column section as one page", () => {
    assert.equal(lastTextColumn(...textGeometry([])), 0);
    assert.equal(lastTextColumn(...textGeometry([{left: -230, width: 100, height: 24}])), 0);
});
