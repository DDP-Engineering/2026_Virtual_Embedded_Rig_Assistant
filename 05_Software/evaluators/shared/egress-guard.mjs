import { createServer } from "node:net";

export async function startEgressGuard() {
  const attempts = [];
  const server = createServer((socket) => {
    socket.on("error", () => {});
    socket.once("data", (data) => {
      const line = data.toString("latin1").split("\r\n")[0] ?? "";
      const target =
        /^CONNECT\s+(\S+)/.exec(line)?.[1] ?? /^[A-Z]+\s+(?:https?:\/\/)?([^/\s]+)/.exec(line)?.[1];
      attempts.push(target ?? line.slice(0, 200));
      socket.end("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
    });
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const url = `http://127.0.0.1:${server.address().port}`;
  return {
    env: {
      NODE_USE_ENV_PROXY: "1",
      HTTP_PROXY: url,
      HTTPS_PROXY: url,
      http_proxy: url,
      https_proxy: url,
      NO_PROXY: "127.0.0.1,localhost,::1",
      no_proxy: "127.0.0.1,localhost,::1",
    },
    take: () => [...new Set(attempts.splice(0))],
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
      }),
  };
}
