import {copyFile, mkdir, writeFile} from "node:fs/promises";

const output = new URL("../dist-pages/", import.meta.url);
const index = new URL("index.html", output);

await Promise.all(["shelf", "feed"].map(async route => {
    const directory = new URL(route + "/", output);
    await mkdir(directory, {recursive: true});
    await copyFile(index, new URL("index.html", directory));
}));
await Promise.all([
    copyFile(index, new URL("404.html", output)),
    writeFile(new URL(".nojekyll", output), ""),
    writeFile(new URL("CNAME", output), "pagora.jyonn.space\n"),
]);
