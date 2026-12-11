import { analyzeColorPixels } from "./color-detector.js";
import { classifyPdfPage, identifyPaperSize, pageClassificationThresholds } from "./page-classifier.js";
import { pageClassificationLabels, summarizePageClassifications } from "./print-pricing.js";

const DOCX_PREVIEW_URL = "https://cdn.jsdelivr.net/npm/docx-preview@0.4.1/+esm";
const HTML2CANVAS_URL = "https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/+esm";
const MAX_THUMBNAIL_EDGE = 720;
const MAX_THUMBNAIL_PIXELS = 500000;
const MAX_RENDERED_PAGES = 250;
const pageClassNames = {
  "FULL-PAGE COLOR": "full-page-color",
  "HALF-PAGE COLOR": "half-page-color",
  "BLACK & WHITE": "black-and-white",
  "NEEDS REVIEW": "needs-review",
};
const previews = new Map();
let docxPreviewPromise;
let html2canvasPromise;

export function isDocxFile(file) {
  return String(file?.type || "").toLowerCase()
      === "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    || /\.docx$/i.test(file?.name || "");
}

export function getDocxPreviewSummaries() {
  return Array.from(previews.values(), (state) => ({
    fileId: state.fileId,
    fileName: state.fileName,
    analysisStatus: state.analysisStatus,
    classifications: Array.from(state.pages.values(), (page) => page.classification),
  }));
}

function notifyPricingChange() {
  document.dispatchEvent(new Event("docx-print-pricing-change"));
}

function loadDocxPreview() {
  if (!docxPreviewPromise) {
    docxPreviewPromise = import(DOCX_PREVIEW_URL).then((module) => module).catch((error) => {
      docxPreviewPromise = null;
      throw error;
    });
  }
  return docxPreviewPromise;
}

function loadHtml2Canvas() {
  if (!html2canvasPromise) {
    html2canvasPromise = import(HTML2CANVAS_URL).then((module) => {
      const render = module.default;
      if (typeof render !== "function") throw new Error("The DOCX preview renderer is unavailable.");
      return render;
    }).catch((error) => {
      html2canvasPromise = null;
      throw error;
    });
  }
  return html2canvasPromise;
}

function makeDocumentRoot(entry, isAdmin = false) {
  const root = document.createElement("section");
  root.className = isAdmin ? "docx-preview admin-docx-preview" : "docx-preview";
  root.setAttribute("aria-label", `DOCX preview for ${entry.fileName || entry.file.name}`);

  const heading = document.createElement("div");
  heading.className = "docx-preview-heading";
  const filename = document.createElement("strong");
  filename.textContent = entry.fileName || entry.file.name;
  const pageCount = document.createElement("span");
  pageCount.textContent = "Preview pages: Reading…";
  heading.append(filename, pageCount);

  const status = document.createElement("p");
  status.className = "docx-preview-status";
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  status.textContent = "Reading DOCX directly in your browser…";

  const pageGrid = document.createElement("div");
  pageGrid.className = "docx-preview-pages";

  const pricing = document.createElement("section");
  pricing.className = "docx-file-pricing";
  const pricingHeading = document.createElement("h4");
  pricingHeading.textContent = "Page analysis · not a price quote";
  const pricingBody = document.createElement("div");
  pricingBody.className = "docx-file-pricing-content";
  pricing.append(pricingHeading, pricingBody);

  const source = document.createElement("div");
  source.className = "docx-render-source";
  source.setAttribute("aria-hidden", "true");
  root.append(heading, status, pageGrid, pricing, source);

  return { root, pageCount, status, pageGrid, pricingBody, source };
}

function renderPricing(state) {
  state.pricingBody.replaceChildren();
  if (state.analysisStatus === "failed") {
    const message = document.createElement("p");
    message.textContent = "Automatic page analysis is unavailable. Staff will review this file.";
    state.pricingBody.append(message);
    return;
  }

  const summary = summarizePageClassifications([{
    fileId: state.fileId,
    fileName: state.fileName,
    analysisStatus: state.analysisStatus,
    classifications: Array.from(state.pages.values(), (page) => page.classification),
  }]).files[0];
  if (!state.pages.size) {
    const message = document.createElement("p");
    message.textContent = "Analyzing DOCX pages. Results will appear as pages finish processing.";
    state.pricingBody.append(message);
    return;
  }

  for (const [classification, label] of Object.entries(pageClassificationLabels)) {
    if (!summary.counts[classification]) continue;
    const line = document.createElement("p");
    line.textContent = `${label}: ${summary.counts[classification]}`;
    state.pricingBody.append(line);
  }
  const pagesNeedingReview = summary.counts["NEEDS REVIEW"];
  if (summary.pagesPendingAnalysis > 0) {
    const analyzing = document.createElement("p");
    analyzing.textContent = `Pages still analyzing: ${summary.pagesPendingAnalysis}`;
    state.pricingBody.append(analyzing);
  }

  if (pagesNeedingReview > 0) {
    const pending = document.createElement("p");
    pending.textContent = `Pages needing review: ${pagesNeedingReview}`;
    state.pricingBody.append(pending);
  }
  const note = document.createElement("p");
  note.className = "docx-preview-warning";
  note.textContent = "Choose a catalog option for pricing. DOCX browser pagination may differ from Word; staff confirms the final amount.";
  state.pricingBody.append(note);
}

function setPageClassification(state, page, classification) {
  page.classification = classification;
  page.figure.dataset.classification = classification;
  page.badge.className = `pdf-page-classification is-${pageClassNames[classification]}`;
  page.badge.textContent = classification;
  renderPricing(state);
  notifyPricingChange();
}

function releaseThumbnail(page) {
  if (page.thumbnailUrl) URL.revokeObjectURL(page.thumbnailUrl);
  page.thumbnailUrl = null;
  page.thumbnail?.remove();
  page.thumbnail = null;
}

function showThumbnail(page) {
  if (!page.thumbnailBlob || !page.visible || page.thumbnail) return;
  const image = document.createElement("img");
  image.className = "pdf-page-thumbnail";
  image.alt = `Preview of DOCX page ${page.pageNumber}`;
  image.loading = "lazy";
  page.thumbnailUrl = URL.createObjectURL(page.thumbnailBlob);
  image.src = page.thumbnailUrl;
  image.addEventListener("error", () => {
    releaseThumbnail(page);
    page.placeholder.textContent = "The page thumbnail could not be displayed.";
  }, { once: true });
  page.thumbnail = image;
  page.placeholder.hidden = true;
  page.canvasContainer.prepend(image);
}

function makePageCard(state, pageNumber) {
  const figure = document.createElement("figure");
  figure.className = "pdf-page-preview docx-page-preview";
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
  state.pageGrid.append(figure);

  const page = {
    pageNumber,
    figure,
    canvasContainer,
    placeholder,
    badge,
    visible: false,
    classification: null,
    thumbnailBlob: null,
    thumbnailUrl: null,
    thumbnail: null,
  };
  state.pages.set(pageNumber, page);
  state.observer?.observe(figure);
  return page;
}

export async function renderDocxPages(file, sourceContainer) {
  const preview = await loadDocxPreview();
  const styleContainer = document.createElement("div");
  styleContainer.className = "docx-render-styles";
  const renderContainer = document.createElement("div");
  renderContainer.className = "docx-render-pages";
  sourceContainer.replaceChildren(styleContainer, renderContainer);

  const documentModel = await preview.renderAsync(file, renderContainer, styleContainer, {
    className: "smart-docx",
    inWrapper: false,
    breakPages: true,
    ignoreLastRenderedPageBreak: false,
    useBase64URL: true,
    renderAltChunks: false,
    renderComments: false,
    debug: false,
  });
  renderContainer.querySelectorAll("a").forEach((anchor) => {
    const replacement = document.createElement("span");
    replacement.replaceChildren(...anchor.childNodes);
    anchor.replaceWith(replacement);
  });
  const pages = Array.from(renderContainer.querySelectorAll("section.smart-docx"));
  if (!pages.length) throw new Error("The DOCX renderer did not produce any page sections.");
  if (pages.length > MAX_RENDERED_PAGES) {
    throw new Error(`This DOCX has more than ${MAX_RENDERED_PAGES} rendered page sections. Staff review is required.`);
  }
  return {
    pages,
    documentModel,
    cleanup() {
      sourceContainer.replaceChildren();
    },
  };
}

export async function analyzeDocxPage(pageElement, shouldAnalyze = true) {
  const html2canvas = await loadHtml2Canvas();
  const rect = pageElement.getBoundingClientRect();
  const style = getComputedStyle(pageElement);
  const pageWidth = Number.parseFloat(style.width) || rect.width;
  const declaredPageHeight = Number.parseFloat(style.minHeight)
    || Number.parseFloat(style.height)
    || rect.height;
  const paddingHeight = Number.parseFloat(style.paddingTop || "0")
    + Number.parseFloat(style.paddingBottom || "0");
  const expectedHeight = style.boxSizing === "border-box"
    ? declaredPageHeight
    : declaredPageHeight + paddingHeight;
  const width = Math.max(1, pageWidth);
  const height = Math.max(1, rect.height);
  const overflow = !Number.isFinite(expectedHeight)
    || expectedHeight <= 0
    || height > expectedHeight * 1.03;

  const scale = Math.min(
    1,
    MAX_THUMBNAIL_EDGE / Math.max(width, height),
    Math.sqrt(MAX_THUMBNAIL_PIXELS / (width * height)),
  );
  const canvas = await html2canvas(pageElement, {
    backgroundColor: "#ffffff",
    scale,
    logging: false,
    useCORS: false,
    allowTaint: false,
  });
  try {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", 0.68));
    if (!blob) throw new Error("The browser could not create a DOCX page preview.");
    if (!shouldAnalyze) return { classification: null, blob, warning: "" };

    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("The browser could not analyze the DOCX page canvas.");
    const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
    const colorAnalysis = analyzeColorPixels(imageData);
    const pageAnalysis = classifyPdfPage({
      colorClassification: colorAnalysis.classification,
      width: (width * 72) / 96,
      height: (declaredPageHeight * 72) / 96,
      imageData,
    });

    let classification = pageAnalysis.classification;
    let warning = "";
    if (overflow) {
      classification = "NEEDS REVIEW";
      warning = "Rendered content extends beyond the declared page height; page boundaries are uncertain.";
    } else if (
      colorAnalysis.classification === "COLOR"
    ) {
      const colorCoverage = colorAnalysis.colorPixelPercentage / 100;
      const contentCoverage = pageAnalysis.contentCoverage;
      if (
        !pageAnalysis.paperSize
        || contentCoverage === null
        || colorCoverage < pageClassificationThresholds.halfPageMinimumCoverage
        || contentCoverage < pageClassificationThresholds.halfPageMinimumCoverage
      ) {
        classification = "NEEDS REVIEW";
        warning = "The meaningful color area is smaller than the page coverage threshold; staff review is recommended.";
      } else if (pageAnalysis.paperSize === "A5") {
        classification = "HALF-PAGE COLOR";
      } else if (
        colorCoverage >= pageClassificationThresholds.fullPageMinimumCoverage
        && contentCoverage >= pageClassificationThresholds.fullPageMinimumCoverage
      ) {
        classification = "FULL-PAGE COLOR";
      } else {
        classification = "HALF-PAGE COLOR";
      }
    }

    return {
      classification,
      blob,
      warning,
      pageSize: identifyPaperSize((width * 72) / 96, (declaredPageHeight * 72) / 96),
    };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

async function analyzeDocument(state) {
  if (state.destroyed || state.running) return;
  state.running = true;
  state.analysisStatus = "loading";
  state.pageCount.textContent = "Preview pages: Reading…";
  state.status.textContent = "Reading DOCX and its explicit page breaks…";
  state.pageGrid.replaceChildren();
  state.pages.forEach(releaseThumbnail);
  state.pages.clear();
  renderPricing(state);
  notifyPricingChange();
  let renderedDocument;

  try {
    renderedDocument = await renderDocxPages(state.file, state.source);
    if (state.destroyed) return;
    state.pageCount.textContent = `Rendered page sections: ${renderedDocument.pages.length}`;
    if (renderedDocument.pages.length === 1) {
      state.status.textContent = "DOCX is rendered directly as HTML. Without explicit Word page breaks, the browser may not reproduce Word’s pagination.";
    } else {
      state.status.textContent = "Analyzing pages using page breaks available in the DOCX. Browser layout may differ from Word.";
    }
    state.observer = typeof IntersectionObserver === "function"
      ? new IntersectionObserver((entries) => {
        for (const entry of entries) {
          const page = state.pages.get(Number(entry.target.dataset.docxPage));
          if (!page) continue;
          page.visible = entry.isIntersecting;
          if (page.visible) showThumbnail(page);
          else releaseThumbnail(page);
        }
      }, { rootMargin: "240px 0px" })
      : null;

    for (let index = 0; index < renderedDocument.pages.length; index += 1) {
      if (state.destroyed) return;
      const pageNumber = index + 1;
      state.status.textContent = `Analyzing page ${pageNumber} of ${renderedDocument.pages.length}…`;
      const page = makePageCard(state, pageNumber);
      page.figure.dataset.docxPage = String(pageNumber);
      try {
        const analysis = await analyzeDocxPage(renderedDocument.pages[index]);
        if (state.destroyed) return;
        page.thumbnailBlob = analysis.blob;
        page.placeholder.textContent = analysis.warning || "Scroll into view for thumbnail preview.";
        setPageClassification(state, page, analysis.classification);
        showThumbnail(page);
      } catch (error) {
        console.error(`Unable to render or analyze DOCX page ${pageNumber}.`, error);
        page.placeholder.textContent = "This page could not be rendered or analyzed.";
        setPageClassification(state, page, "NEEDS REVIEW");
      }
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    if (state.destroyed) return;
    state.analysisStatus = "ready";
    state.status.textContent = "DOCX analysis complete. Page breaks follow the source document; compare the preview with the original before printing.";
    renderPricing(state);
    notifyPricingChange();
  } catch (error) {
    if (state.destroyed) return;
    console.error(`Unable to read DOCX "${state.fileName}".`, error);
    state.analysisStatus = "failed";
    state.pageCount.textContent = "Preview pages: unavailable";
    state.status.textContent = "This DOCX could not be read or rendered. The original file can still be submitted for staff review.";
    renderPricing(state);
    notifyPricingChange();
  } finally {
    renderedDocument?.cleanup();
    state.running = false;
  }
}

export function mountDocxPreview(entry, container) {
  if (!isDocxFile(entry.file)) return;
  let state = previews.get(entry.id);
  if (!state) {
    const elements = makeDocumentRoot(entry);
    state = {
      fileId: entry.id,
      fileName: entry.file.name,
      file: entry.file,
      ...elements,
      pages: new Map(),
      observer: null,
      analysisStatus: "loading",
      destroyed: false,
      running: false,
    };
    previews.set(entry.id, state);
    renderPricing(state);
    void analyzeDocument(state);
  }
  container.replaceChildren(state.root);
}

export function releaseDocxPreview(fileId) {
  const state = previews.get(fileId);
  if (!state) return;
  state.destroyed = true;
  state.observer?.disconnect();
  state.pages.forEach((page) => {
    releaseThumbnail(page);
    page.thumbnailBlob = null;
  });
  state.source.replaceChildren();
  state.root.remove();
  previews.delete(fileId);
  notifyPricingChange();
}

