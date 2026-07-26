const searchInput = document.getElementById("searchInput");
const searchBtn = document.getElementById("searchBtn");
const resultsEl = document.getElementById("results");
const statusEl = document.getElementById("status");
const qualityRadios = document.querySelectorAll('input[name="quality"]');

let isSearching = false;
let isDownloading = new Set();

searchBtn.addEventListener("click", doSearch);
searchInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") doSearch();
});

async function doSearch() {
  const query = searchInput.value.trim();
  if (!query || isSearching) return;

  isSearching = true;
  searchBtn.disabled = true;
  searchBtn.textContent = "Searching...";
  showStatus("Searching...", "loading");
  resultsEl.innerHTML = "";

  try {
    const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
    const data = await res.json();

    if (!res.ok) throw new Error(data.error || "Search failed");

    hideStatus();

    if (!data.results || data.results.length === 0) {
      resultsEl.innerHTML = '<div class="result-item" style="justify-content:center;color:#888;">No results found</div>';
      return;
    }

    data.results.forEach((item) => renderResult(item));
  } catch (err) {
    showStatus(err.message, "error");
  } finally {
    isSearching = false;
    searchBtn.disabled = false;
    searchBtn.textContent = "Search";
  }
}

function renderResult(item) {
  const div = document.createElement("div");
  div.className = "result-item";
  div.dataset.id = item.id;

  const durationText = item.duration || "";
  const viewsText = item.views ? `${formatNumber(item.views)} views` : "";
  const thumbnail = item.thumbnail || item.thumbnails?.[0]?.url || "";

  div.innerHTML = `
    <img src="${thumbnail}" alt="" loading="lazy" onerror="this.style.display='none'">
    <div class="result-info">
      <div class="title">${escapeHtml(item.title)}</div>
      <div class="artist">${escapeHtml(item.artist)}</div>
      <div class="meta">${durationText}${durationText && viewsText ? " &middot; " : ""}${viewsText}</div>
    </div>
    <button class="download-btn">Download MP3</button>
  `;

  const btn = div.querySelector(".download-btn");
  btn.addEventListener("click", () => downloadTrack(item, btn));

  resultsEl.appendChild(div);
}

async function downloadTrack(item, btn) {
  if (isDownloading.has(item.id)) return;

  const quality = document.querySelector('input[name="quality"]:checked')?.value || "medium";

  isDownloading.add(item.id);
  btn.disabled = true;
  btn.textContent = "Downloading...";

  try {
    const url = `/api/download?id=${encodeURIComponent(item.id)}&quality=${encodeURIComponent(quality)}&title=${encodeURIComponent(item.title)}`;

    const res = await fetch(url);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || "Download failed");
    }

    const blob = await res.blob();
    const filename = getFileName(res, item, quality);

    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(a.href);

    btn.textContent = "Done!";
    setTimeout(() => {
      btn.textContent = "Download MP3";
      btn.disabled = false;
      isDownloading.delete(item.id);
    }, 2000);
  } catch (err) {
    btn.textContent = "Failed";
    setTimeout(() => {
      btn.textContent = "Download MP3";
      btn.disabled = false;
      isDownloading.delete(item.id);
    }, 3000);
    showStatus(err.message, "error");
  }
}

function getFileName(res, item, quality) {
  const disposition = res.headers.get("Content-Disposition");
  if (disposition) {
    const match = disposition.match(/filename="?(.+?)"?$/);
    if (match) return match[1];
  }
  return `${item.title || "audio"}-${quality}.mp3`.replace(/[<>:"/\\|?*]/g, "");
}

function showStatus(msg, type) {
  statusEl.textContent = msg;
  statusEl.className = type;
}

function hideStatus() {
  statusEl.className = "";
  statusEl.textContent = "";
}

function escapeHtml(str) {
  const d = document.createElement("div");
  d.textContent = str;
  return d.innerHTML;
}

function formatNumber(num) {
  if (num >= 1e6) return (num / 1e6).toFixed(1) + "M";
  if (num >= 1e3) return (num / 1e3).toFixed(1) + "K";
  return num.toString();
}
