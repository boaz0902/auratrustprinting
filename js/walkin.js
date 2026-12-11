import { fileTypeCategories, orderLimits } from "./config.js";
import {
  ensureWalkInUploader,
  requireSupabase,
  uploadOrderFile
} from "./supabase.js";

const files = [];
const supportedExtensions = new Set(Object.values(fileTypeCategories).flat());
const fileInput = document.querySelector("#walkin-file-input");
const dropZone = document.querySelector("#walkin-drop-zone");
const fileList = document.querySelector("#walkin-file-list");
const errorMessage = document.querySelector("#walkin-error");
const statusMessage = document.querySelector("#walkin-status");
const submitButton = document.querySelector("#walkin-submit");
let uploading = false;

function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function extension(name) {
  const dot = name.lastIndexOf(".");
  return dot < 0 ? "" : name.slice(dot + 1).toLowerCase();
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.ceil(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function renderFiles() {
  fileList.innerHTML = files.map((entry) => `
    <div class="walkin-file">
      <span><strong>${escapeHtml(entry.file.name)}</strong><small>${formatSize(entry.file.size)}</small></span>
      <button type="button" class="text-button" data-remove-file="${escapeHtml(entry.id)}" ${uploading ? "disabled" : ""}>Remove</button>
    </div>
  `).join("");
  submitButton.disabled = uploading || files.length === 0;
}

function addFiles(selectedFiles) {
  if (uploading) return;
  errorMessage.textContent = "";
  statusMessage.textContent = "";
  const messages = [];
  let totalSize = files.reduce((total, entry) => total + entry.file.size, 0);

  for (const file of selectedFiles) {
    const fileExtension = extension(file.name);
    if (!supportedExtensions.has(fileExtension)) {
      messages.push(`"${file.name}" has an unsupported file format.`);
      continue;
    }
    if (!file.size) {
      messages.push(`"${file.name}" is empty.`);
      continue;
    }
    if (file.size > orderLimits.maxFileSizeMB * 1024 * 1024) {
      messages.push(`"${file.name}" is larger than ${orderLimits.maxFileSizeMB} MB.`);
      continue;
    }
    if (files.length >= orderLimits.maxFiles) {
      messages.push(`You can upload up to ${orderLimits.maxFiles} files at a time.`);
      break;
    }
    if (totalSize + file.size > orderLimits.maxTotalSizeMB * 1024 * 1024) {
      messages.push(`These files exceed the ${orderLimits.maxTotalSizeMB} MB total limit.`);
      continue;
    }
    files.push({ id: crypto.randomUUID(), file });
    totalSize += file.size;
  }
  errorMessage.textContent = messages.join(" ");
  renderFiles();
}

fileInput.accept = [...supportedExtensions].map((item) => `.${item}`).join(",");
document.querySelector("#walkin-limits").textContent =
  `Up to ${orderLimits.maxFiles} files, ${orderLimits.maxFileSizeMB} MB each and ${orderLimits.maxTotalSizeMB} MB total.`;
fileInput.addEventListener("change", () => {
  addFiles(fileInput.files);
  fileInput.value = "";
});
dropZone.addEventListener("keydown", (event) => {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    fileInput.click();
  }
});
fileList.addEventListener("click", (event) => {
  const button = event.target.closest("[data-remove-file]");
  if (!button || uploading) return;
  const index = files.findIndex((entry) => entry.id === button.dataset.removeFile);
  if (index >= 0) files.splice(index, 1);
  renderFiles();
});
["dragenter", "dragover"].forEach((name) => dropZone.addEventListener(name, (event) => {
  event.preventDefault();
  if (!uploading) dropZone.classList.add("is-dragging");
}));
["dragleave", "drop"].forEach((name) => dropZone.addEventListener(name, (event) => {
  event.preventDefault();
  dropZone.classList.remove("is-dragging");
}));
dropZone.addEventListener("drop", (event) => addFiles(event.dataTransfer.files));

submitButton.addEventListener("click", async () => {
  if (uploading || !files.length) return;
  uploading = true;
  errorMessage.textContent = "";
  statusMessage.textContent = "Preparing your files…";
  renderFiles();
  submitButton.textContent = "Uploading…";

  const batchId = crypto.randomUUID();
  const uploaded = [];
  try {
    const user = await ensureWalkInUploader();
    const rows = [];
    for (let index = 0; index < files.length; index += 1) {
      const entry = files[index];
      statusMessage.textContent = `Uploading file ${index + 1} of ${files.length}…`;
      const upload = await uploadOrderFile(
        user.id,
        batchId,
        entry.file,
        `${entry.id}-${entry.file.name}`
      );
      uploaded.push(upload.path);
      rows.push({
        id: entry.id,
        batch_id: batchId,
        uploader_id: user.id,
        storage_path: upload.path,
        file_name: entry.file.name,
        file_type: entry.file.type || "application/octet-stream",
        file_size: entry.file.size
      });
    }

    const { error } = await requireSupabase().from("walkin_uploads").insert(rows);
    if (error) throw error;
    files.length = 0;
    renderFiles();
    statusMessage.textContent = "Your files were sent to our staff. Please let them know what service you need.";
  } catch (error) {
    console.error("Unable to submit walk-in files.", error);
    if (uploaded.length) {
      const { error: cleanupError } = await requireSupabase().storage.from("order-files").remove(uploaded);
      if (cleanupError) console.error("Unable to clean up files from the failed walk-in upload.", cleanupError);
    }
    errorMessage.textContent = /size|limit|exceed|maximum allowed/i.test(String(error?.message || ""))
      ? `A file exceeded the storage limit. Choose files no larger than ${orderLimits.maxFileSizeMB} MB each.`
      : /bucket.*not found/i.test(String(error?.message || ""))
        ? "File storage is not ready yet. Please ask our staff for help."
        : "We couldn’t send your files. Check your connection and try again, or ask our staff for help.";
    statusMessage.textContent = "";
  } finally {
    uploading = false;
    submitButton.innerHTML = 'Upload files <span aria-hidden="true">→</span>';
    renderFiles();
  }
});
