// Сборка Rafferty в один файл без зависимостей.
//   node build.mjs         — dist/rafferty.js
//   node build.mjs --dev   — то же + отчёт на локальный dev-сервер (tools/dev-server.mjs)
//   node build.mjs --release — то же + release/: rafferty.zip, .sha256, RaffertySetup.exe
import { readdirSync, readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, cpSync } from "node:fs";
import { createHash } from "node:crypto";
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
      execFileSync(csc, ["/nologo", "/target:winexe", "/optimize", "/r:System.IO.Compression.dll", "/r:System.IO.Compression.FileSystem.dll", "/r:System.Windows.Forms.dll", "/r:System.Drawing.dll",
        ...["engine.js.gz", "engine.wasm.gz"].map((f) => `/resource:${join(root, "vendor", "bergamot", f)},${f}`), "/win32icon:" + join(root, "tools", "setup", "rafferty.ico"), "/out:" + join(root, "bin", "rafferty-audio.exe"), join(root, "tools", "audio", "RaffertyAudio.cs"), join(root, "tools", "audio", "Overlay.cs")], { stdio: "inherit" });
      console.log("bin/rafferty-audio.exe  собран");
    } catch (e) {
      // csc вернул ошибку (она напечатана выше): в релиз старую сборку молча не кладём
      if (process.argv.includes("--release")) throw e;
      console.log("bin/rafferty-audio.exe  НЕ СОБРАН, остался прежний");
    }
  } else console.log("csc.exe не найден: аудиомодуль не собран");
}
console.log(`dist/rafferty.js  ${(out.length / 1024).toFixed(1)} КБ${dev ? "  (dev)" : ""}`);

// node build.mjs --release — файлы релиза в release/:
//   rafferty.zip (+ .sha256) для однострочника и автообновления,
//   RaffertySetup.exe — установщик с этим же архивом внутри.
if (process.argv.includes("--release")) {
  if (dev) throw new Error("--release собирается без --dev");
  const audio = join(root, "bin", "rafferty-audio.exe");
  if (!existsSync(audio)) throw new Error("нет bin/rafferty-audio.exe");
  const rel = join(root, "release");
  const stage = join(rel, "pkg");
  rmSync(rel, { recursive: true, force: true });
  mkdirSync(join(stage, "bin"), { recursive: true });
  cpSync(dist, join(stage, "dist"), { recursive: true });
  cpSync(audio, join(stage, "bin", "rafferty-audio.exe"));
  cpSync(join(root, "tools", "rafferty.ps1"), join(stage, "rafferty.ps1"));
  cpSync(join(root, "LICENSE.md"), join(stage, "LICENSE.md"));
  cpSync(join(root, "vendor", "bergamot", "LICENSE"), join(stage, "LICENSE-bergamot.txt"));
  const zip = join(rel, "rafferty.zip");
  // ZipFile.CreateFromDirectory пишет пути через «/», как ждут Expand-Archive и установщик
  execFileSync("powershell.exe", ["-NoProfile", "-Command",
    `[AppContext]::SetSwitch('Switch.System.IO.Compression.ZipFile.UseBackslash', $false); Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::CreateFromDirectory('${stage}', '${zip}', 'Optimal', $false)`], { stdio: "inherit" });
  rmSync(stage, { recursive: true, force: true });
  const sha = createHash("sha256").update(readFileSync(zip)).digest("hex");
  writeFileSync(join(rel, "rafferty.zip.sha256"), sha);

  const csc = join(process.env.WINDIR || "C:\\Windows", "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe");
  const setup = join(root, "tools", "setup");
  execFileSync(csc, ["/nologo", "/target:winexe", "/optimize",
    "/r:System.IO.Compression.dll", "/r:System.IO.Compression.FileSystem.dll", "/r:System.Windows.Forms.dll", "/r:System.Drawing.dll",
    "/win32icon:" + join(setup, "rafferty.ico"), "/win32manifest:" + join(setup, "app.manifest"),
    "/resource:" + zip + ",rafferty.zip",
    "/out:" + join(rel, "RaffertySetup.exe"), join(setup, "RaffertySetup.cs")], { stdio: "inherit" });
  console.log(`release/  rafferty.zip ${(readFileSync(zip).length / 1024).toFixed(0)} КБ, sha256 ${sha.slice(0, 12)}…, RaffertySetup.exe`);
}
