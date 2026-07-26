const http = require("http");
const fs = require("fs/promises");
const path = require("path");
const ytSearch = require("yt-search");
const ytdl = require("@distube/ytdl-core");
const ffmpeg = require("fluent-ffmpeg");
const ffmpegPath = require("ffmpeg-static");

ffmpeg.setFfmpegPath(ffmpegPath);

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || "127.0.0.1";
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, "public");

const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

const QUALITY_BITRATES = {
  low: 96000,
  medium: 128000,
  high: 192000,
};

function sendJson(req, res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  if (req.method === "HEAD") { res.end(); return; }
  res.end(JSON.stringify(data));
}

function sendError(req, res, status, message, details) {
  sendJson(req, res, status, { error: message, details });
}

function cleanText(value, maxLength = 120) {
  return String(value || "").trim().slice(0, maxLength);
}

function sanitizeFileName(name) {
  return name.replace(/[<>:"/\\|?*]/g, "").replace(/\s+/g, " ").trim();
}

async function searchYouTube(query) {
  const result = await ytSearch({ query, hl: "en", gl: "US" });

  return (result.videos || []).map((video) => ({
    id: video.videoId,
    title: video.title,
    url: video.url,
    artist: video.author?.name || "Unknown",
    duration: video.timestamp || "?",
    views: video.views || 0,
    thumbnail: video.thumbnail || "",
  }));
}

function downloadYouTubeAudio(videoUrl, quality = "medium") {
  const bitrate = QUALITY_BITRATES[quality] || 128000;
  const audioStream = ytdl(videoUrl, {
    quality: "lowestaudio",
    filter: "audioonly",
  });

  const ffmpegProcess = ffmpeg(audioStream)
    .audioBitrate(bitrate / 1000)
    .audioCodec("libmp3lame")
    .format("mp3")
    .on("error", (err) => {
      console.error("FFmpeg error:", err.message);
    });

  return ffmpegProcess;
}

async function handleApi(req, res, url) {
  if ((req.method === "GET" || req.method === "HEAD") && url.pathname === "/api/search") {
    const query = cleanText(url.searchParams.get("q"), 80);
    if (!query) return sendError(req, res, 400, "Search query 'q' is required.");

    try {
      const results = await searchYouTube(query);
      return sendJson(req, res, 200, { results });
    } catch (error) {
      return sendError(req, res, 502, "Search failed.", error.message);
    }
  }

  if (req.method === "GET" && url.pathname === "/api/download") {
    const videoId = cleanText(url.searchParams.get("id"), 20);
    const quality = cleanText(url.searchParams.get("quality"), 10) || "medium";

    if (!videoId) return sendError(req, res, 400, "Video ID is required.");

    const videoUrl = `https://www.youtube.com/watch?v=${videoId}`;
    const title = cleanText(url.searchParams.get("title"), 100) || "audio";

    try {
      const fileName = `${sanitizeFileName(title)}-${quality}.mp3`;
      res.writeHead(200, {
        "Content-Type": "audio/mpeg",
        "Content-Disposition": `attachment; filename="${fileName}"`,
        "Cache-Control": "no-store",
      });

      const process = downloadYouTubeAudio(videoUrl, quality);
      process.pipe(res, { end: true });

      req.on("close", () => {
        try { process.kill("SIGKILL"); } catch {}
      });
    } catch (error) {
      if (!res.headersSent) {
        return sendError(req, res, 502, "Download failed.", error.message);
      }
    }
    return;
  }

  sendError(req, res, 404, "API route not found.");
}

async function serveStatic(req, res, url) {
  const requestedPath = url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname).replace(/^\//, "");
  const filePath = path.join(PUBLIC_DIR, requestedPath);
  const normalizedRoot = path.resolve(PUBLIC_DIR) + path.sep;
  const normalizedFile = path.resolve(filePath);

  if (!normalizedFile.startsWith(normalizedRoot)) {
    return sendError(req, res, 403, "Forbidden.");
  }

  try {
    const data = await fs.readFile(filePath);
    const type = contentTypes[path.extname(filePath).toLowerCase()] || "application/octet-stream";
    res.writeHead(200, { "Content-Type": type });
    if (req.method === "HEAD") { res.end(); return; }
    res.end(data);
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "EISDIR") {
      return sendError(req, res, 404, "Not found.");
    }
    throw error;
  }
}

const server = http.createServer(async (req, res) => {
  req.on("error", () => {});

  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    return res.end();
  }

  try {
    const url = new URL(req.url, `http://${req.headers.host || `${HOST}:${PORT}`}`);
    if (url.pathname.startsWith("/api/")) {
      await handleApi(req, res, url);
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      return sendError(req, res, 405, "Method not allowed.");
    }
    await serveStatic(req, res, url);
  } catch (error) {
    console.error("Server error:", error);
    sendError(req, res, error.statusCode || 500, error.message || "Server error.");
  }
});

server.listen(PORT, HOST, () => {
  console.log(`MP3 Downloader running at http://${HOST}:${PORT}`);
});
