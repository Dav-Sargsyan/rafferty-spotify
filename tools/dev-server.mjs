// Dev-сервер: принимает отчёт dev-сборки Rafferty (POST /report?stage=X)
// и пишет его в .dev/report-X.json. Команд в Spotify не отправляет.
import { createServer } from "node:http";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", ".dev");
mkdirSync(out, { recursive: true });
const PORT = 47800;
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Private-Network": "true" };

createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
  if (req.method !== "POST" || url.pathname !== "/report") { res.writeHead(404, cors); return res.end(); }
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const stage = (url.searchParams.get("stage") || "final").replace(/[^\w-]/g, "");
    try {
      writeFileSync(join(out, `report-${stage}.json`), JSON.stringify(JSON.parse(body), null, 2));
      console.log(`[${new Date().toLocaleTimeString()}] report ${stage}`);
    } catch { console.log("bad body"); }
    res.writeHead(200, cors);
    res.end("ok");
  });
}).listen(PORT, "127.0.0.1", () => console.log(`dev-server: http://127.0.0.1:${PORT}`));
