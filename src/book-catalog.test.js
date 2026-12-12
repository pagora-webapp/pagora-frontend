import assert from "node:assert/strict";
import test from "node:test";
import {percentRead, searchBooks} from "./book-catalog.js";

test("matches spaced search terms across the author and title", () => {
    const book = {title: "夜航 Ⅱ", author: "许汀"};
    const books = [book, {title: "夜航 Ⅲ", author: "程青"}];
    assert.deepEqual(searchBooks(books, "  许汀　ii  "), [book]);
    assert.deepEqual(searchBooks(books, "夜航 不存在"), []);
});

test("distinguishes an unknown reading position from zero and finished", () => {
    assert.equal(percentRead(undefined), null);
    assert.equal(percentRead({percentage: 0}), 0);
    assert.equal(percentRead({finished: true, percentage: 88}), 100);
});
