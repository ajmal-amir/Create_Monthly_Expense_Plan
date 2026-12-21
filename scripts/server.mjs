import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { once } from "node:events";
export async function serve(port = 0) {
  const server = createServer((req, res) => {
    let path = new URL(req.url, "http://localhost").pathname;
    const published = path.startsWith("/planner/");
    if (published) path = path.slice(8);
    if (path === "/") path = "/index.html";
    if (
      !/^\/(index\.html|styles\.css|(?:app|budget|defaults|sw)\.js|manifest\.webmanifest|assets\/(?:icon-192|icon-512|header-logo)\.png)$/.test(
        path,
      )
    ) {
      res.writeHead(404).end();
      return;
    }
    const file = published
      ? "dist" + path
      : path === "/defaults.js" &&
          !process.env.PUBLIC_ONLY &&
          existsSync("private/defaults.js")
        ? "private/defaults.js"
        : "." + path;
    if (!existsSync(file)) {
      res.writeHead(404).end();
      return;
    }
    res.setHeader(
      "Content-Type",
      {
        js: "text/javascript",
        html: "text/html",
        css: "text/css",
        png: "image/png",
        webmanifest: "application/manifest+json",
      }[file.split(".").pop()],
    );
    res.end(readFileSync(file));
  });
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  return server;
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  await serve(8001);
  console.log("Local planner http://localhost:8001");
}
