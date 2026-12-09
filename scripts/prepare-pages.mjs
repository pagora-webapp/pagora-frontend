import {copyFile, mkdir, readFile, writeFile} from "node:fs/promises";

const output = new URL("../dist-pages/", import.meta.url);
const index = new URL("index.html", output);
const html = await readFile(index, "utf8");
await writeFile(index, html.replace("</head>", [
    '    <link rel="manifest" href="/manifest.webmanifest">',
    '    <link rel="apple-touch-icon" href="/apple-touch-icon.png">',
    "</head>",
].join("\n")));

await Promise.all(["shelf", "friends", "feed"].map(async route => {
    const directory = new URL(route + "/", output);
    await mkdir(directory, {recursive: true});
    await copyFile(index, new URL("index.html", directory));
}));
await Promise.all([
    copyFile(index, new URL("404.html", output)),
    writeFile(new URL(".nojekyll", output), ""),
]);
