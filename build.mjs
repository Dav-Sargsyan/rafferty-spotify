// Сборка Rafferty в один файл без зависимостей.
//   node build.mjs         — dist/rafferty.js
//   node build.mjs --dev   — то же + отчёт на локальный dev-сервер (tools/dev-server.mjs)
import { readdirSync, readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { join, basename, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const root = dirname(fileURLToPath(import.meta.url));
const dev = process.argv.includes("--dev");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const list = (dir, ext) => readdirSync(join(root, dir)).filter((f) => f.endsWith(ext)).sort().map((f) => join(root, dir, f));

const styles = {};
for (const f of list("src/styles", ".css")) styles[basename(f, ".css")] = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s*\n\s*/g, "\n").trim();

const parts = [...list("src/core", ".js"), ...list("src/plugins", ".js"), join(root, "src/boot.js")].map((f) =>
  `// ---- ${f.slice(root.length + 1).replace(/\\/g, "/")} ----\n${readFileSync(f, "utf8")}`);

const out = `/*! Rafferty ${pkg.version}${dev ? " (dev)" : ""} — мод-лоадер для Spotify Desktop */
(() => {
"use strict";
if (window.Rafferty && window.Rafferty.loaded) return;
const VERSION = ${JSON.stringify(pkg.version)};
const DEV = ${dev};
const STYLES = ${JSON.stringify(styles)};
${parts.join("\n")}
R.loaded = true;
})();
`;

const dist = join(root, "dist");
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });
writeFileSync(join(dist, "rafferty.js"), out);
writeFileSync(join(dist, "version.txt"), pkg.version + (dev ? "-dev" : ""));
execFileSync(process.execPath, ["--check", join(dist, "rafferty.js")], { stdio: "inherit" });

// Аудиомодуль (Sound Booster): C# компилятор из .NET Framework 4, есть в любой Windows 10/11.
// Кладётся в bin/, а не в dist/: dist целиком уходит внутрь xpui.spa.
if (process.platform === "win32") {
  const csc = join(process.env.WINDIR || "C:\\Windows", "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe");
  if (existsSync(csc)) {
    mkdirSync(join(root, "bin"), { recursive: true });
    try {
      execFileSync(csc, ["/nologo", "/target:winexe", "/optimize", "/out:" + join(root, "bin", "rafferty-audio.exe"), join(root, "tools", "audio", "RaffertyAudio.cs")], { stdio: "inherit" });
      console.log("bin/rafferty-audio.exe  собран");
    } catch (e) {
      // Модуль запущен и держит файл: остаётся прежняя сборка
      console.log("bin/rafferty-audio.exe  не пересобран (файл занят?)");
    }
  } else console.log("csc.exe не найден: аудиомодуль не собран");
}
console.log(`dist/rafferty.js  ${(out.length / 1024).toFixed(1)} КБ${dev ? "  (dev)" : ""}`);
