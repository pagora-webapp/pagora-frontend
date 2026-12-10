import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import {defineConfig} from "vite";

const require = createRequire(import.meta.url);
const fontPackage = "@fontsource-variable/noto-serif-sc";
const fontVersion = require(fontPackage + "/package.json").version;
const fontCDN = `https://image.6-79.cn/pagora/fonts/noto-serif-sc/${fontVersion}/`;
const fontModule = "virtual:pagora-fonts.css";

function cdnFonts() {
    return {
        name: "pagora-cdn-fonts",
        resolveId(id) {
            if (id === fontModule) return "\0" + id;
        },
        load(id) {
            if (id === "\0" + fontModule) {
                return readFileSync(require.resolve(fontPackage + "/index.css"), "utf8")
                    .replaceAll("url(./files/", "url(" + fontCDN);
            }
        },
    };
}

export default defineConfig(({command, mode}) => {
    const backend = process.env.PAGORA_DEV_API || "http://127.0.0.1:8000";
    return {
        base: command === "build" && mode !== "pages" ? "/static/pagora/" : "/",
        plugins: [cdnFonts()],
        esbuild: {jsx: "automatic"},
        server: {
            proxy: {
                "/api/": {target: backend},
                "/auth/": {target: backend},
            },
        },
    };
});
