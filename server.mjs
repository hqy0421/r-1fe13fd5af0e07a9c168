import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const types = new Map([
  [".html", "text/html; charset=utf-8"],
  [".mjs", "text/javascript; charset=utf-8"],
  [".css", "text/css; charset=utf-8"]
]);

export function createPracticeServer() {
  return createServer(async (request, response) => {
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { Allow: "GET, HEAD" }).end();
    return;
  }
  const pathname = request.url.split("?", 1)[0];
  const path = pathname === "/" ? "/index.html" : pathname;
  if (!/^\/(?:index\.html|(?:style|studio)\.css|src\/(?:[a-z]+\/)?[a-z]+\.mjs)$/.test(path)) {
    response.writeHead(404).end();
    return;
  }
  const file = new URL("." + path, import.meta.url);
  let info;
  try {
    info = await stat(file);
  } catch {
    response.writeHead(404).end();
    return;
  }
  const extension = path.slice(path.lastIndexOf("."));
  response.writeHead(200, {
    "Content-Type": types.get(extension),
    "Content-Length": info.size,
    "X-Content-Type-Options": "nosniff"
  });
  if (request.method === "HEAD") response.end();
  else createReadStream(file).on("error", () => response.destroy()).pipe(response);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const server = createPracticeServer();
  const host = process.env.HOST ?? "127.0.0.1";
  const port = Number(process.env.PORT ?? 4173);
  server.listen(port, host, () => console.log("Pitchloom listening at http://" + host + ":" + server.address().port));
}
