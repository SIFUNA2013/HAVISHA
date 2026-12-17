import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const websiteDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const serverDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sitePort = Number(process.env.SITE_PORT || process.env.PORT || 5500);
const apiPort = Number(process.env.API_PORT || 3001);
const siteHost = process.env.SITE_HOST || "0.0.0.0";
const staticFiles = new Map([
    ["/", "stem champions.html"],
    ["/stem champions.html", "stem champions.html"],
    ["/Index.css", "Index.css"],
    ["/stem-lab.jpg", "stem-lab.jpg"],
    ["/Image/pendulum.jpg", "Image/pendulum.jpg"],
    ["/physics-importance.mp4", "physics-importance.mp4"],
    ["/revision-notes/01-introduction-to-physics.pptx", "revision-notes/01-introduction-to-physics.pptx"],
    ["/revision-notes/02-pressure.pptx", "revision-notes/02-pressure.pptx"],
    ["/revision-notes/03-mechanical-properties.pptx", "revision-notes/03-mechanical-properties.pptx"],
    ["/revision-notes/04-temperature-and-thermal-expansion.pptx", "revision-notes/04-temperature-and-thermal-expansion.pptx"],
    ["/revision-notes/05-moments-and-equilibrium.pptx", "revision-notes/05-moments-and-equilibrium.pptx"],
    ["/revision-notes/06-energy-work-power-machines.pptx", "revision-notes/06-energy-work-power-machines.pptx"]
]);
const contentTypes = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".jpg": "image/jpeg",
    ".mp4": "video/mp4",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation"
};
let apiProcess;
let shuttingDown = false;

function startApi() {
    apiProcess = spawn(process.execPath, ["src/server.js"], {
        cwd: serverDirectory,
        env: { ...process.env, PORT: String(apiPort) },
        stdio: "inherit"
    });

    apiProcess.on("exit", (code, signal) => {
        if (!shuttingDown) {
            console.error(`API server stopped (${signal || code || "unknown reason"}). Restarting...`);
            setTimeout(startApi, 1000);
        }
    });
}

function proxyApi(request, response) {
    const proxyRequest = http.request({
        hostname: "127.0.0.1",
        port: apiPort,
        path: request.url,
        method: request.method,
        headers: request.headers
    }, (proxyResponse) => {
        response.writeHead(proxyResponse.statusCode || 502, proxyResponse.headers);
        proxyResponse.pipe(response);
    });

    proxyRequest.on("error", (error) => {
        console.error("API proxy request failed.", error);
        response.statusCode = 502;
        response.setHeader("Content-Type", "application/json; charset=utf-8");
        response.end(JSON.stringify({ error: "The API server is unavailable." }));
    });

    request.pipe(proxyRequest);
}

async function serveStatic(request, response) {
    const pathname = decodeURIComponent(new URL(request.url || "/", "http://localhost").pathname);
    const fileName = staticFiles.get(pathname);

    if (!fileName) {
        response.statusCode = 404;
        response.end("Not found");
        return;
    }

    try {
        const filePath = path.join(websiteDirectory, fileName);
        const contents = await readFile(filePath);
        response.setHeader("Content-Type", contentTypes[path.extname(filePath)] || "application/octet-stream");
        response.end(contents);
    } catch (error) {
        console.error("Static file request failed.", error);
        response.statusCode = 500;
        response.end("Unable to load the website.");
    }
}

const siteServer = http.createServer((request, response) => {
    if (request.url?.startsWith("/api/")) {
        proxyApi(request, response);
        return;
    }

    serveStatic(request, response);
}).listen(sitePort, siteHost, () => {
    console.log(`STEM CRUSERS website listening on http://${siteHost}:${sitePort}.`);
});

function shutdown() {
    shuttingDown = true;
    apiProcess?.kill();
    siteServer.close(() => process.exit(0));
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
startApi();
