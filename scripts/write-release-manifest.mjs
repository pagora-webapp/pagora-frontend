import {createHash} from "node:crypto";
import {readdir, readFile, writeFile} from "node:fs/promises";
import {join} from "node:path";

const [revision, runNumber] = process.argv.slice(2);
const sequence = Number(runNumber);
if (!/^[a-f0-9]{40}$/.test(revision) || !Number.isSafeInteger(sequence) || sequence < 1) {
    throw new Error("A Git revision and a workflow run number are required.");
}

const directory = "dist-pages";
const entries = await readdir(directory, {recursive: true, withFileTypes: true});
const files = {};
for (const entry of entries) {
    if (!entry.isFile() || entry.name.startsWith(".") || entry.name === "release.json") continue;
    const path = join(entry.parentPath, entry.name).slice(directory.length + 1);
    files[path] = createHash("sha256").update(await readFile(join(directory, path))).digest("hex");
}
await writeFile(join(directory, "release.json"), JSON.stringify({revision, sequence, files}) + "\n");
