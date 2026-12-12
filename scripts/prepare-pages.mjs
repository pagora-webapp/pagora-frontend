import {copyFile, mkdir, readFile, readdir, writeFile} from "node:fs/promises";
import {createHash} from "node:crypto";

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

const worker = new URL("sw.js", output);
const source = await readFile(worker, "utf8");
const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(match => match[1]);
const artwork = (await readdir(new URL("assets/", output))).filter(file => /\.(svg|webp)$/.test(file));
const shellAssets = [...new Set([...assets, ...artwork.map(file => `/assets/${file}`), "/apple-touch-icon.png"])];
const build = createHash("sha256").update(html).update(source).update(JSON.stringify(shellAssets)).digest("hex").slice(0, 16);
await writeFile(worker, source.replace("__PAGORA_BUILD__", build)
    .replace('["__PAGORA_ASSETS__"]', JSON.stringify(shellAssets)));
