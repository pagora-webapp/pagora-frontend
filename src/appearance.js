import {useLayoutEffect, useState} from "react";

export function useAppearance() {
    const [color, setColor] = useState(() => {
        try { return localStorage.getItem("pagora-appearance") || "system"; }
        catch { return "system"; }
    });
    const [systemDark, setSystemDark] = useState(() => matchMedia("(prefers-color-scheme: dark)").matches);
    const dark = color === "dark" || (color === "system" && systemDark);
    useLayoutEffect(() => {
        const system = matchMedia("(prefers-color-scheme: dark)");
        const change = event => setSystemDark(event.matches);
        system.addEventListener("change", change);
        return () => system.removeEventListener("change", change);
    }, []);
    useLayoutEffect(() => {
        document.documentElement.dataset.appearance = dark ? "dark" : "light";
        document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#151b17" : "#f6f4ec");
    }, [dark]);
    return {color, dark, change(value) {
        setColor(value);
        try { localStorage.setItem("pagora-appearance", value); } catch { /* optional */ }
    }};
}
