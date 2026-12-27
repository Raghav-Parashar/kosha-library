// Stands in for the email service in the sign-in run: keeps each message as a line of JSON.
// usage: node tools/e2e/mail-sink.mjs <port> <file>
import { appendFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";

const [port, file] = process.argv.slice(2);
writeFileSync(file, "");
createServer((req, res) => {
  let body = "";
  req.on("data", (chunk) => {
    body += chunk;
  });
  req.on("end", () => {
    appendFileSync(file, `${body}\n`);
    res.writeHead(200, { "content-type": "application/json" });
    res.end('{"id":"kept"}');
  });
}).listen(Number(port), "127.0.0.1");
