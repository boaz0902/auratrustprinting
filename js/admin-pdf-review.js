import {
  downloadOrderFile,
  getOrderPageClassifications,
  insertMissingOrderPageClassifications,
  refreshAutomaticPageClassification,
  saveOrderPageCorrection,
} from "./supabase.js";
import { pageClassificationLabels, summarizePageClassifications } from "./print-pricing.js";
import { analyzeDocxPage, renderDocxPages } from "./docx-preview.js";

const classificationOptions = [
  "FULL-PAGE COLOR",
  "HALF-PAGE COLOR",
  "BLACK & WHITE",
  "NEEDS REVIEW",
];
const pdfJsUrl = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.min.mjs";
const pdfJsWorkerUrl = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.worker.min.mjs";
const orderReviewStates = new Map();
const mountedReviews = new WeakMap();
let pdfJsPromise;

function isPdf(item) {
  return String(item.fileType || "").toLowerCase() === "application/pdf"
    || /\.pdf$/i.test(item.fileName || "");
}

function isDocx(item) {
  return String(item.fileType || "").toLowerCase()
      === "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    || /\.docx$/i.test(item.fileName || "");
}

function effectiveClassification(record) {
  return record?.corrected_classification || record?.auto_classification || null;
}

function escapeText(value) {
  return String(value ?? "");
}

function loadPdfJs() {
  if (!pdfJsPromise) {
    pdfJsPromise = import(pdfJsUrl).then((pdfjsLib) => {
      pdfjsLib.GlobalWorkerOptions.workerSrc = pdfJsWorkerUrl;
      return pdfjsLib;
    }).catch((error) => {
      pdfJsPromise = null;
      throw error;
    });
  }
  return pdfJsPromise;
}

function setStatus(state, message, status = "loading") {
  state.status.textContent = message;
  state.status.dataset.state = status;
  state.status.classList.toggle("is-error", status === "error" || status === "partial");
  state.summaryState.textContent = ({
    unloaded: "Not loaded",
    loading: "Loading",
    ready: "Analysis complete",
    partial: "Needs attention",
    error: "Could not load",
  })[status] || "Loading";
}

function statusForPricing(state) {
  if (state.analysisStatus === "ready") return "ready";
  if (state.analysisStatus === "failed") return "failed";
  return "loading";
}

function reviewFailureMessage(error, phase) {
  if (error?.name === "PasswordException") {
    return "This document is password-protected and cannot be previewed.";
  }
  if (error?.name === "InvalidPDFException" || error?.name === "FormatError") {
    return "This document is invalid or corrupted and could not be rendered.";
  }
  if (error?.name === "MissingPDFException") {
    return "The document is no longer available in private order storage.";
  }
  if (phase === "saved classifications") {
    return "Could not load saved classifications. Check the connection and admin database permissions.";
  }
  if (phase === "private PDF") {
    return "Could not access this private PDF. Confirm the admin session and that the file still exists.";
  }
  if (phase === "PDF.js") return "PDF.js could not be loaded. Check the network connection and retry.";
  return "Could not load the document renderer or finish rendering this file.";
}

function renderFilePricing(state) {
  const analysis = summarizePageClassifications([{
    fileId: state.storagePath,
    fileName: state.fileName,
    analysisStatus: statusForPricing(state),
    classifications: state.pageClassifications,
  }]).files[0];
  const container = state.filePricing;
  container.replaceChildren();

  const heading = document.createElement("strong");
  heading.textContent = "Page analysis · not a price estimate";
  container.append(heading);

  if (state.analysisStatus === "unloaded") {
    const note = document.createElement("p");
    note.textContent = "Expand Smart Printing Review to analyze this PDF.";
    container.append(note);
    return;
  }

  if (analysis.pagesAnalyzed === 0 && analysis.pagesPendingAnalysis > 0) {
    const note = document.createElement("p");
    note.textContent = "Page classifications are not saved yet.";
    container.append(note);
    return;
  }

  for (const category of Object.keys(pageClassificationLabels)) {
    const count = analysis.counts[category] || 0;
    if (!count) continue;
    const line = document.createElement("p");
    line.textContent = `${pageClassificationLabels[category]}: ${count}`;
    container.append(line);
  }

  if (analysis.pagesNeedingReview > 0) {
    const pending = document.createElement("p");
    pending.textContent = `Pages needing review: ${analysis.pagesNeedingReview}`;
    container.append(pending);
  }
  if (analysis.pagesNeedingReview > 0 || analysis.pagesPendingAnalysis > 0 || state.analysisStatus === "failed") {
    const notice = document.createElement("p");
    notice.className = "admin-pdf-pricing-notice";
    notice.textContent = "Choose a catalog option for pricing; staff confirms the final amount.";
    container.append(notice);
  }
}

function publishOrderSummary(orderId) {
  const files = Array.from(orderReviewStates.get(orderId)?.values() || []).map((state) => ({
    fileId: state.storagePath,
    fileName: state.fileName,
    analysisStatus: statusForPricing(state),
    classifications: [...state.pageClassifications],
  }));
  document.dispatchEvent(new CustomEvent("admin-pdf-pricing-change", {
    detail: { orderId, files },
  }));
}

function registerState(state) {
  let orderFiles = orderReviewStates.get(state.orderId);
  if (!orderFiles) {
    orderFiles = new Map();
    orderReviewStates.set(state.orderId, orderFiles);
  }
  orderFiles.set(state.storagePath, state);
  renderFilePricing(state);
  publishOrderSummary(state.orderId);
}

function unregisterState(state) {
  const orderFiles = orderReviewStates.get(state.orderId);
  if (!orderFiles) return;
  orderFiles.delete(state.storagePath);
  if (orderFiles.size === 0) orderReviewStates.delete(state.orderId);
  publishOrderSummary(state.orderId);
}

function addPageMessage(pageState, message, isError = false) {
  pageState.message.textContent = message;
  pageState.message.hidden = !message;
  pageState.message.classList.toggle("is-error", isError);
}

function applySavedRecord(state, pageState, record, warning = "", publish = true) {
  pageState.record = record;
  pageState.automaticClassification = record?.auto_classification
    || pageState.automaticClassification
    || "NEEDS REVIEW";
  pageState.classification = effectiveClassification(record);
  pageState.automatic.textContent = `Automatic: ${pageState.automaticClassification}`;
  pageState.select.value = pageState.classification || "NEEDS REVIEW";
  pageState.select.disabled = !record || !state.userId || state.previewUnavailable;
  pageState.reviewStatus.textContent = record?.corrected_classification
    ? "Manually corrected · saved"
    : record
      ? "Automatic · saved"
      : "Automatic classification not saved";
  const pricingIndex = state.pagePositionByNumber.get(pageState.pageNumber);
  if (pricingIndex !== undefined) state.pageClassifications[pricingIndex] = pageState.classification;
  addPageMessage(pageState, warning, Boolean(warning));
  pageState.retryButton.hidden = true;
  pageState.pendingClassification = undefined;
  if (publish) {
    renderFilePricing(state);
    publishOrderSummary(state.orderId);
  }
}

function createPageCard(state, pageNumber, record, automaticClassification, thumbnailBlob, previewError) {
  const pageState = { pageNumber, record, automaticClassification, pendingClassification: undefined };
  const card = document.createElement("article");
  card.className = "admin-pdf-page";
  card.dataset.pageNumber = String(pageNumber);

  const title = document.createElement("h5");
  title.textContent = `Page ${pageNumber}`;
  title.className = "admin-pdf-page-heading";

  const preview = document.createElement("div");
  preview.className = "admin-pdf-page-preview";
  if (thumbnailBlob) {
    const image = document.createElement("img");
    image.className = "admin-pdf-page-thumbnail";
    image.alt = `Preview of page ${pageNumber}`;
    image.loading = "lazy";
    image.src = URL.createObjectURL(thumbnailBlob);
    state.objectUrls.push(image.src);
    preview.append(image);
  } else {
    const unavailable = document.createElement("p");
    unavailable.textContent = previewError || "Page preview is unavailable.";
    preview.append(unavailable);
  }

  const automatic = document.createElement("p");
  automatic.className = "admin-pdf-auto-classification";
  pageState.automatic = automatic;

  const reviewStatus = document.createElement("p");
  reviewStatus.className = "admin-pdf-page-review-status";
  pageState.reviewStatus = reviewStatus;

  const selectorLabel = document.createElement("label");
  selectorLabel.className = "admin-pdf-classification-field";
  selectorLabel.textContent = "Classification";
  const select = document.createElement("select");
  select.setAttribute("aria-label", `Classification for page ${pageNumber}`);
  for (const classification of classificationOptions) {
    const option = document.createElement("option");
    option.value = classification;
    option.textContent = classification;
    select.append(option);
  }
  select.value = effectiveClassification(record) || automaticClassification || "NEEDS REVIEW";
  select.disabled = true;
  pageState.select = select;
  selectorLabel.append(select);

  const message = document.createElement("p");
  message.className = "admin-pdf-page-message";
  message.setAttribute("role", "status");
  message.hidden = true;
  pageState.message = message;

  const retryButton = document.createElement("button");
  retryButton.type = "button";
  retryButton.className = "admin-pdf-page-retry";
  retryButton.textContent = "Retry save";
  retryButton.hidden = true;
  pageState.retryButton = retryButton;

  select.addEventListener("change", () => {
    const target = select.value;
    const previous = pageState.classification;
    select.value = previous || "NEEDS REVIEW";
    const isRestore = target === pageState.automaticClassification
      && Boolean(pageState.record?.corrected_classification);
    const persistedValue = isRestore ? null : target;
    if (target === previous && !isRestore) return;
    saveClassification(state, pageState, persistedValue);
  });
  retryButton.addEventListener("click", () => {
    if (pageState.pendingClassification !== undefined) {
      saveClassification(state, pageState, pageState.pendingClassification);
    }
  });

  card.append(title, preview, automatic, reviewStatus, selectorLabel, message, retryButton);
  state.pages.append(card);
  pageState.card = card;
  state.pageStates.set(pageNumber, pageState);
  if (record) {
    pageState.classification = effectiveClassification(record);
    pageState.automatic.textContent = `Automatic: ${record.auto_classification}`;
    pageState.reviewStatus.textContent = record.corrected_classification
      ? "Manually corrected · saved"
      : "Automatic · saved";
    addPageMessage(pageState, previewError || "", Boolean(previewError));
  } else {
    pageState.automatic.textContent = `Automatic: ${automaticClassification || "Analyzing…"}`;
    pageState.reviewStatus.textContent = "Saving automatic classification…";
    if (previewError) addPageMessage(pageState, previewError, true);
  }
  return pageState;
}

async function saveClassification(state, pageState, correctedClassification) {
  const record = pageState.record;
  const previous = pageState.classification;
  if (!record || !state.userId) {
    addPageMessage(pageState, "This page cannot be saved without a persisted record and authenticated admin session.", true);
    return;
  }

  pageState.pendingClassification = correctedClassification;
  pageState.select.disabled = true;
  pageState.retryButton.hidden = true;
  addPageMessage(pageState, "Saving classification…");
  setStatus(state, `Saving classification for page ${pageState.pageNumber}…`, "loading");

  try {
    const savedRecord = await saveOrderPageCorrection(record, correctedClassification, state.userId);
    if (state.disposed) return;
    applySavedRecord(state, pageState, savedRecord);
    setStatus(
      state,
      `Classification for page ${pageState.pageNumber} saved.`,
      state.analysisStatus === "failed" ? "partial" : "ready",
    );
  } catch (error) {
    console.error("Could not save PDF page classification.", error);
    if (state.disposed) return;
    try {
      const currentRows = await getOrderPageClassifications(state.orderId, state.storagePath);
      const currentRecord = currentRows.find((row) => row.page_number === pageState.pageNumber);
      const isConfirmed = currentRecord && (
        correctedClassification === null
          ? currentRecord.corrected_classification === null
          : currentRecord.corrected_classification === correctedClassification
      );
      if (isConfirmed && !state.disposed) {
        applySavedRecord(state, pageState, currentRecord);
        setStatus(state, `The saved classification for page ${pageState.pageNumber} was confirmed from the database.`, state.analysisStatus === "failed" ? "partial" : "ready");
        return;
      }
    } catch (refreshError) {
      console.error("Could not verify the saved PDF page classification after an update error.", refreshError);
    }
    if (state.disposed) return;
    pageState.select.value = previous || "NEEDS REVIEW";
    pageState.select.disabled = false;
    pageState.reviewStatus.textContent = "Save failed · previous saved value retained";
    pageState.pendingClassification = correctedClassification;
    pageState.retryButton.hidden = false;
    addPageMessage(
      pageState,
      "The correction was not saved. The previous classification remains active. Check the connection or permissions, then retry.",
      true,
    );
    setStatus(state, `Could not save the correction for page ${pageState.pageNumber}.`, "partial");
  }
}

async function renderPdfPage(pdf, pageNumber, shouldAnalyze) {
  const page = await pdf.getPage(pageNumber);
  const viewport = page.getViewport({ scale: 0.45 });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  try {
    const context = canvas.getContext("2d", { willReadFrequently: shouldAnalyze });
    if (!context) throw new Error("Canvas rendering is unavailable.");

    await page.render({ canvasContext: context, viewport }).promise;
    let classification = null;
    let analysisError = "";
    if (shouldAnalyze) {
      try {
        const { analyzeColorPixels } = await import("./color-detector.js");
        const { classifyPdfPage } = await import("./page-classifier.js");
        const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
        const colorResult = analyzeColorPixels(imageData);
        const pageResult = classifyPdfPage({
          colorClassification: colorResult.classification,
          width: viewport.width / 0.45,
          height: viewport.height / 0.45,
          imageData,
        });
        classification = pageResult.classification;
      } catch (error) {
        console.error(`Could not classify PDF page ${pageNumber}.`, error);
        classification = "NEEDS REVIEW";
        analysisError = "Automatic analysis failed; this page needs review.";
      }
    }

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.68));
    if (!blob) throw new Error(`Could not create a preview for page ${pageNumber}.`);
    return { classification, blob, analysisError };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    page.cleanup();
  }
}

function renderSavedRowsWithoutPdf(state) {
  if (!state.persistedRecords.size || state.pageStates.size) return;
  const records = Array.from(state.persistedRecords.values())
    .sort((left, right) => left.page_number - right.page_number);
  state.pageClassifications = Array(records.length).fill(null);
  state.pagePositionByNumber = new Map(records.map((record, index) => [record.page_number, index]));
  for (const record of records) {
    createPageCard(
      state,
      record.page_number,
      record,
      record.auto_classification,
      null,
      "The original document preview could not be loaded.",
    );
    const pageState = state.pageStates.get(record.page_number);
    applySavedRecord(
      state,
      pageState,
      record,
      "The original document preview could not be loaded.",
      false,
    );
    pageState.select.disabled = true;
    state.previewUnavailable = true;
  }
  renderFilePricing(state);
  publishOrderSummary(state.orderId);
}

function clearRenderedPages(state) {
  for (const url of state.objectUrls) URL.revokeObjectURL(url);
  state.objectUrls = [];
  state.pageStates.clear();
  state.pages.replaceChildren();
  state.pageClassifications = [];
  state.pagePositionByNumber = new Map();
  state.previewUnavailable = false;
}

async function analyzeDocument(state) {
  if (state.disposed || state.running) return;
  state.running = true;
  state.started = true;
  state.analysisStatus = "loading";
  state.retryButton.hidden = true;
  clearRenderedPages(state);
  state.persistedRecords.clear();
  renderFilePricing(state);
  publishOrderSummary(state.orderId);
  setStatus(state, "Loading saved page classifications…", "loading");
  let pdf = null;
  let docx = null;
  let renderPage;
  let pageCount = 0;
  let phase = "saved classifications";

  try {
    const rows = await getOrderPageClassifications(state.orderId, state.storagePath);
    if (state.disposed) return;
    state.persistedRecords = new Map(rows.map((row) => [row.page_number, row]));

    setStatus(state, "Loading document preview from private storage…", "loading");
    const file = await downloadOrderFile(state.storagePath);
    if (state.disposed) return;
    if (state.documentKind === "pdf") {
      phase = "PDF.js";
      const pdfjsLib = await loadPdfJs();
      phase = "private PDF";
      const bytes = new Uint8Array(await file.arrayBuffer());
      const loadingTask = pdfjsLib.getDocument({ data: bytes });
      pdf = await loadingTask.promise;
      pageCount = pdf.numPages;
      renderPage = (pageNumber, shouldAnalyze) => renderPdfPage(pdf, pageNumber, shouldAnalyze);
    } else {
      phase = "DOCX renderer";
      docx = await renderDocxPages(file, state.renderSource);
      pageCount = docx.pages.length;
      renderPage = async (pageNumber, shouldAnalyze) => {
        const rendered = await analyzeDocxPage(docx.pages[pageNumber - 1], shouldAnalyze);
        return { ...rendered, analysisError: rendered.warning };
      };
    }
    state.pageClassifications = Array(pageCount).fill(null);
    state.pagePositionByNumber = new Map(
      Array.from({ length: pageCount }, (_, index) => [index + 1, index]),
    );
    renderFilePricing(state);
    publishOrderSummary(state.orderId);

    phase = "document rendering";
    const newRows = [];
    const autoUpdates = [];
    const autoUpdateClassifications = new Map();
    const persistenceErrors = new Map();
    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
      if (state.disposed) return;
      setStatus(state, `Rendering and analyzing page ${pageNumber} of ${pageCount}…`, "loading");
      const existing = state.persistedRecords.get(pageNumber) || null;
      const needsAnalysis = !existing || !existing.corrected_classification;
      let rendered;
      try {
        rendered = await renderPage(pageNumber, needsAnalysis);
      } catch (error) {
        console.error(`Could not render ${state.documentKind.toUpperCase()} page ${pageNumber}.`, error);
        const pageState = createPageCard(
          state,
          pageNumber,
          existing,
          existing?.auto_classification || "NEEDS REVIEW",
          null,
          "This page could not be rendered. Its saved classification has not been changed.",
        );
        pageState.analysisWarning = "This page could not be rendered. Its saved classification has not been changed.";
        if (existing) {
          persistenceErrors.set(pageNumber, "The saved classification could not be re-verified because its preview failed.");
          applySavedRecord(state, pageState, existing, "Preview unavailable; saved classification retained.", false);
          pageState.select.disabled = true;
        } else {
          pageState.automatic.textContent = "Automatic: NEEDS REVIEW";
          pageState.reviewStatus.textContent = "Analysis failed · not saved";
          addPageMessage(pageState, "This page could not be rendered and has not been saved. Retry the document analysis.", true);
          newRows.push({ page_number: pageNumber, classification: "NEEDS REVIEW", pageState });
        }
        continue;
      }

      const automatic = existing?.auto_classification || rendered.classification || "NEEDS REVIEW";
      const pageState = createPageCard(
        state,
        pageNumber,
        existing,
        automatic,
        rendered.blob,
        rendered.analysisError,
      );
      pageState.analysisWarning = existing?.corrected_classification
        ? ""
        : rendered.analysisError;
      if (existing) {
        if (rendered.analysisError && !existing.corrected_classification) {
          persistenceErrors.set(pageNumber, "Automatic re-analysis failed; the saved classification was retained.");
        }
        applySavedRecord(
          state,
          pageState,
          existing,
          rendered.analysisError || "",
          false,
        );
        if (!existing.corrected_classification && !rendered.analysisError && rendered.classification
          && rendered.classification !== existing.auto_classification) {
          autoUpdates.push({ pageState, record: existing, classification: rendered.classification });
          autoUpdateClassifications.set(pageNumber, rendered.classification);
        }
      } else {
        pageState.automaticClassification = automatic;
        pageState.automatic.textContent = `Automatic: ${automatic}`;
        newRows.push({ page_number: pageNumber, classification: automatic, pageState });
      }
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }

    if (pdf) {
      pdf.cleanup();
      pdf = null;
    }

    const knownRecords = new Map(state.persistedRecords);
    for (const update of autoUpdates) {
      try {
        const updated = await refreshAutomaticPageClassification(update.record, update.classification);
        if (updated) knownRecords.set(updated.page_number, updated);
        else knownRecords.delete(update.record.page_number);
      } catch (error) {
        console.error(`Could not refresh automatic classification for page ${update.record.page_number}.`, error);
        persistenceErrors.set(update.record.page_number, "Could not save the refreshed automatic classification; the previous saved value is shown.");
      }
    }

    const insertRows = newRows.map(({ page_number, classification }) => ({
      order_id: state.orderId,
      storage_path: state.storagePath,
      page_number,
      auto_classification: classification,
    }));
    if (insertRows.length) {
      try {
        const inserted = await insertMissingOrderPageClassifications(insertRows);
        for (const record of inserted) knownRecords.set(record.page_number, record);
      } catch (error) {
        console.error("Could not save new automatic document page classifications.", error);
        for (const { page_number } of newRows) {
          persistenceErrors.set(page_number, "Automatic classification could not be saved. Retry to save it.");
        }
      }
    }

    let refreshedRecords = null;
    try {
      const refreshed = await getOrderPageClassifications(state.orderId, state.storagePath);
      refreshedRecords = new Map(refreshed.map((record) => [record.page_number, record]));
      for (const { page_number } of newRows) {
        if (refreshedRecords.has(page_number)) persistenceErrors.delete(page_number);
      }
      for (const [pageNumber, classification] of autoUpdateClassifications) {
        if (refreshedRecords.get(pageNumber)?.auto_classification === classification) {
          persistenceErrors.delete(pageNumber);
        }
      }
    } catch (error) {
      console.error("Could not refresh saved document page classifications.", error);
      for (let pageNumber = 1; pageNumber <= pdfPageCount(state); pageNumber += 1) {
        persistenceErrors.set(
          pageNumber,
          persistenceErrors.get(pageNumber) || "Could not confirm the latest saved classification. Retry to verify.",
        );
      }
    }

    if (state.disposed) return;
    for (const [pageNumber, pageState] of state.pageStates) {
      const record = refreshedRecords
        ? refreshedRecords.get(pageNumber) || null
        : knownRecords.get(pageNumber) || null;
      const warning = [pageState.analysisWarning, persistenceErrors.get(pageNumber)]
        .filter(Boolean)
        .join(" ");
      if (record) {
        applySavedRecord(state, pageState, record, warning, false);
        if (!refreshedRecords) pageState.select.disabled = true;
      } else {
        pageState.record = null;
        pageState.classification = null;
        pageState.select.disabled = true;
        pageState.reviewStatus.textContent = "Automatic classification not saved";
        const pricingIndex = state.pagePositionByNumber.get(pageNumber);
        if (pricingIndex !== undefined) state.pageClassifications[pricingIndex] = null;
        addPageMessage(
          pageState,
          warning || "Could not confirm a saved record for this page. Retry analysis before changing it.",
          true,
        );
        persistenceErrors.set(pageNumber, warning || "Classification was not confirmed in the database.");
      }
    }

    const hasErrors = persistenceErrors.size > 0;
    state.analysisStatus = hasErrors ? "failed" : "ready";
    state.retryButton.hidden = !hasErrors;
    setStatus(
      state,
      hasErrors
        ? "Document analysis completed, but some saved results need attention. Retry to verify or save them."
          : "Document analysis and saved classifications are up to date.",
      hasErrors ? "partial" : "ready",
    );
    state.started = true;
    renderFilePricing(state);
    publishOrderSummary(state.orderId);
  } catch (error) {
    console.error(`Could not load ${state.documentKind.toUpperCase()} page review.`, error);
    if (pdf) pdf.cleanup();
    if (state.disposed) return;
    state.analysisStatus = "failed";
    renderSavedRowsWithoutPdf(state);
    state.retryButton.hidden = false;
    state.started = false;
    if (docx) docx.cleanup();
    setStatus(state, `${reviewFailureMessage(error, phase)} Retry safely; saved manual corrections are preserved.`, "error");
    renderFilePricing(state);
    publishOrderSummary(state.orderId);
  } finally {
    docx?.cleanup();
    state.running = false;
  }
}

function pdfPageCount(state) {
  return state.pageClassifications.length || state.pageStates.size;
}

export function mountAdminPdfReview(container, order, userId) {
  const seenPaths = new Set();
  const documentItems = (order.items || []).filter((item) => {
    if ((!isPdf(item) && !isDocx(item)) || !item.storagePath || seenPaths.has(item.storagePath)) return false;
    seenPaths.add(item.storagePath);
    return true;
  });
  if (!documentItems.length) return () => {};

  const section = document.createElement("section");
  section.className = "admin-smart-printing-review";
  const heading = document.createElement("h4");
  heading.textContent = "Smart Printing Review";
  const intro = document.createElement("p");
  intro.textContent = "Review PDF and DOCX page classifications. This analysis does not calculate prices; choose catalog options and confirm final amounts with the customer. DOCX preview pagination can differ from Word.";
  section.append(heading, intro);

  const states = [];
  for (const item of documentItems) {
    const details = document.createElement("details");
    details.className = "admin-pdf-review-file admin-smart-document-review-file";
    details.dataset.storagePath = item.storagePath;

    const summary = document.createElement("summary");
    summary.textContent = `${isPdf(item) ? "PDF" : "DOCX"} · ${escapeText(item.fileName || item.storagePath)}`;
    const status = document.createElement("p");
    status.className = "admin-pdf-review-status";
    status.setAttribute("role", "status");
    status.textContent = `Expand to load this private ${isPdf(item) ? "PDF" : "DOCX"} and saved classifications.`;
    status.dataset.state = "unloaded";
    const summaryState = document.createElement("span");
    summaryState.className = "admin-pdf-review-summary-state";
    summaryState.textContent = "Not loaded";
    const pricing = document.createElement("div");
    pricing.className = "admin-pdf-file-pricing";
    pricing.dataset.filePricing = "";
    const retryButton = document.createElement("button");
    retryButton.type = "button";
    retryButton.className = "admin-pdf-review-retry";
    retryButton.textContent = "Retry analysis";
    retryButton.hidden = true;
    const pages = document.createElement("div");
    pages.className = "admin-pdf-review-pages";
    const renderSource = document.createElement("div");
    renderSource.className = "admin-docx-render-source";
    renderSource.setAttribute("aria-hidden", "true");

    details.append(summary, summaryState, status, pricing, retryButton, renderSource, pages);
    section.append(details);
    const state = {
      orderId: order.id,
      storagePath: item.storagePath,
      fileName: item.fileName || item.storagePath,
      documentKind: isPdf(item) ? "pdf" : "docx",
      userId,
      details,
      status,
      summaryState,
      filePricing: pricing,
      retryButton,
      pages,
      renderSource,
      pageStates: new Map(),
      pageClassifications: [],
      pagePositionByNumber: new Map(),
      persistedRecords: new Map(),
      objectUrls: [],
      analysisStatus: "unloaded",
      started: false,
      running: false,
      disposed: false,
      previewUnavailable: false,
    };
    retryButton.addEventListener("click", () => analyzeDocument(state));
    details.addEventListener("toggle", () => {
      if (details.open && !state.started) analyzeDocument(state);
    });
    states.push(state);
    registerState(state);
  }

  if (!states.length) return () => {};
  container.append(section);

  const cleanup = () => {
    for (const state of states) {
      state.disposed = true;
      for (const url of state.objectUrls) URL.revokeObjectURL(url);
      unregisterState(state);
    }
    section.remove();
  };
  mountedReviews.set(container, cleanup);
  return cleanup;
}

export function disposeAdminPdfReview(container) {
  mountedReviews.get(container)?.();
  mountedReviews.delete(container);
}
