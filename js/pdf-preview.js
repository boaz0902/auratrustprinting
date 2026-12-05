import { analyzeColorPixels } from "./color-detector.js";
import { classifyPdfPage } from "./page-classifier.js";
import { calculatePrintingSummary, formatPrintPrice, printPricing } from "./print-pricing.js";

const PDFJS_VERSION = "4.10.38";
const PDFJS_MODULE_URL = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/build/pdf.min.mjs`;
const PDFJS_WORKER_URL = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/build/pdf.worker.min.mjs`;
const PREVIEW_WIDTH = 320;
const PREVIEW_HEIGHT = 440;
const PAGE_BATCH_SIZE = 50;

const previews = new Map();
let pdfJsPromise;

function isPdf(file) {
  return file.type === "application/pdf" || /\.pdf$/i.test(file.name);
}

export function getPdfPreviewSummaries() {
  return Array.from(previews.values(), (state) => ({
    fileId: state.fileId,
    fileName: state.fileName,
    analysisStatus: state.analysisStatus,
    classifications: Array.from(state.slots.values(), (slot) => slot.classification)
  }));
}

function loadPdfJs() {
  if (!pdfJsPromise) {
    pdfJsPromise = import(PDFJS_MODULE_URL).then((pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
      return pdfjs;
    });
  }
  return pdfJsPromise;
}

function makePreview(entry) {
  const root = document.createElement("section");
  root.className = "pdf-preview";
  root.setAttribute("aria-label", `PDF preview for ${entry.file.name}`);

  const heading = document.createElement("div");
  heading.className = "pdf-preview-heading";

  const filename = document.createElement("p");
  filename.className = "pdf-preview-filename";
  const filenameLabel = document.createElement("span");
  filenameLabel.textContent = "Filename:";
  const filenameValue = document.createElement("strong");
  filenameValue.textContent = entry.file.name;
  filename.append(filenameLabel, filenameValue);

  const pageCount = document.createElement("p");
  pageCount.className = "pdf-preview-count";
  pageCount.textContent = "Total Pages: Reading…";
  heading.append(filename, pageCount);

  const status = document.createElement("p");
  status.className = "pdf-preview-status";
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  status.textContent = "Reading PDF…";

  const pageGrid = document.createElement("div");
  pageGrid.className = "pdf-preview-pages";
  const filePricing = document.createElement("section");
  filePricing.className = "pdf-file-pricing";
  const filePricingHeading = document.createElement("h4");
  filePricingHeading.textContent = "This PDF’s estimate";
  const filePricingContent = document.createElement("div");
  filePricingContent.className = "pdf-file-pricing-content";
  filePricing.append(filePricingHeading, filePricingContent);
  root.append(heading, status, pageGrid, filePricing);

  return {
    fileId: entry.id,
    fileName: entry.file.name,
    root,
    pageCount,
    status,
    pageGrid,
    pageObserver: null,
    loadingTask: null,
    pdf: null,
    analysisCanvas: null,
    activeRenderTask: null,
    slots: new Map(),
    analysisStatus: "loading",
    passwordRequired: false,
    destroyed: false
  };
}

function notifyPricingChange() {
  document.dispatchEvent(new Event("pdf-print-pricing-change"));
}

function renderFilePricing(state) {
  const container = state.root.querySelector(".pdf-file-pricing-content");
  if (!container) return;
  container.replaceChildren();

  if (state.analysisStatus === "failed") {
    const message = document.createElement("p");
    message.textContent = "Automatic pricing is unavailable for this PDF. Staff will need to review it.";
    container.append(message);
    return;
  }

  const summary = calculatePrintingSummary([{
    fileId: state.fileId,
    fileName: state.fileName,
    analysisStatus: state.analysisStatus,
    classifications: Array.from(state.slots.values(), (slot) => slot.classification)
  }]).files[0];

  if (state.slots.size === 0) {
    const message = document.createElement("p");
    message.textContent = "Analyzing PDF pages. This file’s estimate will appear when analysis is complete.";
    container.append(message);
    return;
  }

  Object.entries(printPricing).forEach(([classification, pricing]) => {
    const line = document.createElement("p");
    const count = summary.counts[classification];
    const subtotal = summary.categorySubtotals[classification];
    line.textContent = `${pricing.label}: ${count} × ${formatPrintPrice(pricing.unitPrice)} = ${formatPrintPrice(subtotal)}`;
    container.append(line);
  });

  const review = document.createElement("p");
  review.textContent = `Pages needing review: ${summary.counts["NEEDS REVIEW"]}`;
  container.append(review);
  if (summary.pagesNeedingReview > 0) {
    const pendingReview = document.createElement("p");
    pendingReview.textContent = `Pending review: ${summary.pagesNeedingReview} ${summary.pagesNeedingReview === 1 ? "page" : "pages"}`;
    container.append(pendingReview);
  }

  if (summary.pagesPendingAnalysis > 0) {
    const pending = document.createElement("p");
    pending.textContent = `Pages still analyzing: ${summary.pagesPendingAnalysis}`;
    container.append(pending);
  }

  const subtotal = document.createElement("p");
  subtotal.className = "pdf-file-pricing-total";
  if (summary.hasPricedPages) {
    subtotal.textContent = `Estimated subtotal: ${formatPrintPrice(summary.subtotal)}`;
  } else if (summary.pagesNeedingReview > 0) {
    subtotal.textContent = "Estimated subtotal: Not available until pages are manually resolved.";
  } else {
    subtotal.textContent = "Estimated subtotal: Not available until PDF analysis completes.";
  }
  container.append(subtotal);

  if (summary.pagesNeedingReview > 0 || summary.pagesPendingAnalysis > 0) {
    const notice = document.createElement("p");
    notice.className = "pdf-file-pricing-notice";
    notice.textContent = "This estimate excludes pages needing review or still being analyzed; the final price may change after admin verification.";
    container.append(notice);
  }
}

function setClassification(state, slot, classification) {
  const badgeStyles = {
    "FULL-PAGE COLOR": "full-page-color",
    "HALF-PAGE COLOR": "half-page-color",
    "BLACK & WHITE": "black-and-white",
    "NEEDS REVIEW": "needs-review"
  };
  slot.classification = classification;
  slot.figure.dataset.classification = classification;
  slot.badge.className = `pdf-page-classification is-${badgeStyles[classification]}`;
  slot.badge.textContent = classification;
  renderFilePricing(state);
  notifyPricingChange();
}

function releaseThumbnail(slot) {
  if (slot.thumbnailUrl) URL.revokeObjectURL(slot.thumbnailUrl);
  slot.thumbnailUrl = null;
  slot.thumbnailImage?.remove();
  slot.thumbnailImage = null;
  slot.placeholder.hidden = false;
}

function showThumbnail(state, slot) {
  if (!slot.thumbnailBlob || slot.thumbnailError || !slot.visible || state.destroyed || slot.thumbnailImage) return;

  const thumbnailUrl = URL.createObjectURL(slot.thumbnailBlob);
  const image = document.createElement("img");
  image.className = "pdf-page-thumbnail";
  image.alt = `Preview of page ${slot.pageNumber}`;
  image.src = thumbnailUrl;
  image.addEventListener("error", () => {
    slot.thumbnailError = true;
    releaseThumbnail(slot);
    slot.placeholder.textContent = "This page preview could not be displayed.";
  }, { once: true });

  slot.thumbnailUrl = thumbnailUrl;
  slot.thumbnailImage = image;
  slot.placeholder.hidden = true;
  slot.canvasContainer.prepend(image);
}

function canvasToBlob(canvas) {
  return new Promise((resolve) => canvas.toBlob(resolve, "image/webp", 0.65));
}

async function analyzePage(state, slot, canvas) {
  let page;
  try {
    page = await state.pdf.getPage(slot.pageNumber);
    if (state.destroyed) return;

    const baseViewport = page.getViewport({ scale: 1 });
    const scale = Math.min(
      PREVIEW_WIDTH / baseViewport.width,
      PREVIEW_HEIGHT / baseViewport.height,
      1
    );
    const viewport = page.getViewport({ scale });
    canvas.width = Math.max(1, Math.ceil(viewport.width));
    canvas.height = Math.max(1, Math.ceil(viewport.height));
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("A canvas context could not be created.");

    const renderTask = page.render({
      canvasContext: context,
      viewport,
      background: "rgb(255, 255, 255)"
    });
    state.activeRenderTask = renderTask;
    await renderTask.promise;
    state.activeRenderTask = null;
    if (state.destroyed) return;

    const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
    const colorAnalysis = analyzeColorPixels(imageData);
    slot.colorClassification = colorAnalysis.classification;
    const pageAnalysis = classifyPdfPage({
      colorClassification: colorAnalysis.classification,
      width: baseViewport.width,
      height: baseViewport.height,
      imageData
    });
    slot.pageAnalysis = pageAnalysis;
    setClassification(state, slot, pageAnalysis.classification);

    const thumbnailBlob = await canvasToBlob(canvas);
    if (!thumbnailBlob) {
      slot.placeholder.textContent = "The page was analyzed, but its preview could not be saved.";
      return;
    }

    slot.thumbnailBlob = thumbnailBlob;
    slot.placeholder.textContent = "Scroll into view for thumbnail preview.";
    showThumbnail(state, slot);
  } catch (error) {
    if (!state.destroyed) {
      setClassification(state, slot, "NEEDS REVIEW");
      slot.placeholder.textContent = "This page could not be analyzed or previewed.";
      console.error(`Unable to analyze PDF page ${slot.pageNumber}.`, error);
    }
  } finally {
    state.activeRenderTask = null;
    page?.cleanup();
    canvas.width = 0;
    canvas.height = 0;
  }
}

async function analyzePages(state) {
  const canvas = document.createElement("canvas");
  state.analysisCanvas = canvas;
  try {
    for (let pageNumber = 1; pageNumber <= state.pdf.numPages; pageNumber += 1) {
      if (state.destroyed) return;
      const slot = state.slots.get(pageNumber);
      state.status.textContent = `Analyzing page ${pageNumber} of ${state.pdf.numPages}…`;
      await analyzePage(state, slot, canvas);
      if (state.destroyed) return;
      if (pageNumber < state.pdf.numPages) {
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }

    state.status.textContent = typeof IntersectionObserver === "function"
      ? "Page analysis complete. Scroll through the pages to view thumbnails."
      : "Page analysis complete. Thumbnails are not supported in this browser.";
    state.analysisStatus = "ready";
    renderFilePricing(state);
    notifyPricingChange();
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    if (state.analysisCanvas === canvas) state.analysisCanvas = null;
  }
}

async function addPageSlots(state, pageCount) {
  for (let firstPage = 1; firstPage <= pageCount; firstPage += PAGE_BATCH_SIZE) {
    if (state.destroyed) return;
    const fragment = document.createDocumentFragment();
    const lastPage = Math.min(firstPage + PAGE_BATCH_SIZE - 1, pageCount);
    for (let pageNumber = firstPage; pageNumber <= lastPage; pageNumber += 1) {
      const figure = document.createElement("figure");
      figure.className = "pdf-page-preview";
      figure.dataset.pdfPage = String(pageNumber);

      const canvasContainer = document.createElement("div");
      canvasContainer.className = "pdf-page-canvas-container";
      const placeholder = document.createElement("span");
      placeholder.className = "pdf-page-placeholder";
      placeholder.textContent = "Analyzing page…";
      canvasContainer.append(placeholder);

      const caption = document.createElement("figcaption");
      const pageLabel = document.createElement("span");
      pageLabel.className = "pdf-page-number";
      pageLabel.textContent = `Page ${pageNumber}`;
      const badge = document.createElement("span");
      badge.className = "pdf-page-classification is-pending";
      badge.textContent = "Analyzing…";
      caption.append(pageLabel, badge);
      figure.append(canvasContainer, caption);

      const slot = {
        pageNumber,
        figure,
        canvasContainer,
        placeholder,
        badge,
        visible: false,
        colorClassification: null,
        pageAnalysis: null,
        classification: null,
        thumbnailBlob: null,
        thumbnailUrl: null,
        thumbnailImage: null,
        thumbnailError: false
      };
      state.slots.set(pageNumber, slot);
      fragment.append(figure);
      state.pageObserver?.observe(figure);
    }
    state.pageGrid.append(fragment);
    renderFilePricing(state);
    notifyPricingChange();
    if (lastPage < pageCount) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  }
}

function showPdfError(state, error) {
  if (state.destroyed) return;
  state.analysisStatus = "failed";
  state.pageCount.textContent = "Total Pages: unavailable";
  if (state.passwordRequired || error?.name === "PasswordException") {
    state.status.textContent = "This PDF is password-protected. Upload an unlocked PDF to preview its pages.";
  } else if (["InvalidPDFException", "MissingPDFException", "FormatError"].includes(error?.name)) {
    state.status.textContent = "This file is not a valid or readable PDF. You can still submit the original file.";
  } else {
    state.status.textContent = "The PDF preview could not be loaded. You can still submit the original file.";
  }
  renderFilePricing(state);
  notifyPricingChange();
  console.error(`Unable to read PDF "${state.root.getAttribute("aria-label")}".`, error);
}

async function loadPreview(state, file) {
  try {
    const pdfjs = await loadPdfJs();
    if (state.destroyed) return;

    const data = new Uint8Array(await file.arrayBuffer());
    if (state.destroyed) return;

    const loadingTask = pdfjs.getDocument({ data });
    state.loadingTask = loadingTask;
    loadingTask.onPassword = () => {
      state.passwordRequired = true;
      void loadingTask.destroy().catch((error) => {
        console.warn("Unable to stop password-protected PDF loading.", error);
      });
    };

    const pdf = await loadingTask.promise;
    if (state.destroyed) {
      await pdf.destroy();
      return;
    }

    state.pdf = pdf;
    state.pageCount.textContent = `Total Pages: ${pdf.numPages}`;
    if (typeof IntersectionObserver === "function") {
      state.pageObserver = new IntersectionObserver((entries) => {
        entries.forEach((intersection) => {
          const pageNumber = Number(intersection.target.dataset.pdfPage);
          const slot = state.slots.get(pageNumber);
          if (!slot) return;
          slot.visible = intersection.isIntersecting;
          if (slot.visible) showThumbnail(state, slot);
          else releaseThumbnail(slot);
        });
      }, { rootMargin: "240px 0px" });
    }

    await addPageSlots(state, pdf.numPages);
    if (state.destroyed) return;
    await analyzePages(state);

    if (!state.destroyed && state.loadingTask) {
      const completedTask = state.loadingTask;
      state.loadingTask = null;
      state.pdf = null;
      await completedTask.destroy();
    }
  } catch (error) {
    showPdfError(state, error);
  }
}

export function mountPdfPreview(entry, container) {
  if (!isPdf(entry.file)) return;

  let state = previews.get(entry.id);
  if (!state) {
    state = makePreview(entry);
    previews.set(entry.id, state);
    renderFilePricing(state);
    void loadPreview(state, entry.file);
  }
  container.replaceChildren(state.root);
}

export function releasePdfPreview(entryId) {
  const state = previews.get(entryId);
  if (!state) return;

  state.destroyed = true;
  state.pageObserver?.disconnect();
  state.activeRenderTask?.cancel();
  if (state.analysisCanvas) {
    state.analysisCanvas.width = 0;
    state.analysisCanvas.height = 0;
  }
  state.slots.forEach((slot) => {
    releaseThumbnail(slot);
    slot.thumbnailBlob = null;
  });
  state.root.remove();
  previews.delete(entryId);
  notifyPricingChange();

  if (state.loadingTask) {
    void state.loadingTask.destroy().catch((error) => {
      console.warn("Unable to release PDF preview resources.", error);
    });
  }
}
