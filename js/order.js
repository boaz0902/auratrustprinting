import { businessInfo, fileTypeCategories, orderLimits } from "./config.js";
import {
  getPdfPreviewSummaries,
  mountPdfPreview,
  releasePdfPreview
} from "./pdf-preview.js";
import {
  getDocxPreviewSummaries,
  isDocxFile,
  mountDocxPreview,
  releaseDocxPreview
} from "./docx-preview.js";
import { pageClassificationLabels, summarizePageClassifications } from "./print-pricing.js";
import {
  createQuoteOrder,
  ensureAnonymousCustomer,
  getPublicPriceData,
  requireSupabase,
  uploadOrderFile
} from "./supabase.js";

const currency = new Intl.NumberFormat("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const files = [];
const submissionOrderId = crypto.randomUUID();
const supportedExtensions = new Set(Object.values(fileTypeCategories).flat());
let services = [];
let submitting = false;

function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function extension(name) {
  const dot = name.lastIndexOf(".");
  return dot < 0 ? "" : name.slice(dot + 1).toLowerCase();
}

function categoryForFile(name) {
  const ext = extension(name);
  for (const [category, extensions] of Object.entries(fileTypeCategories)) {
    if (extensions.includes(ext)) return category;
  }
  return "Design / other";
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.ceil(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function setStep(step) {
  const stepNames = ["upload and review files", "print options", "your details", "submission complete"];
  document.querySelectorAll("[data-panel]").forEach((panel) => {
    panel.hidden = Number(panel.dataset.panel) !== step;
  });
  document.querySelectorAll(".wizard-progress li").forEach((item) => {
    const active = Number(item.dataset.step) === step;
    item.classList.toggle("active", Number(item.dataset.step) <= step);
    if (active) item.setAttribute("aria-current", "step");
    else item.removeAttribute("aria-current");
  });
  const progressBar = document.querySelector("#progress-bar");
  progressBar.style.width = `${(step / 4) * 100}%`;
  progressBar.setAttribute("aria-valuenow", String(step));
  document.querySelector(".wizard-progress").setAttribute("aria-label", `Step ${step} of 4: ${stepNames[step - 1]}`);
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function releaseFileResources(entry) {
  releasePdfPreview(entry.id);
  releaseDocxPreview(entry.id);
  if (entry.previewUrl) URL.revokeObjectURL(entry.previewUrl);
  entry.previewUrl = null;
}

function validateFile(file) {
  const fileExtension = extension(file.name);
  if (!fileExtension || !supportedExtensions.has(fileExtension)) {
    return `"${file.name}" has an unsupported file format. Choose a supported document, image, or design file.`;
  }
  if (!file.size) return `"${file.name}" is empty. Choose a file with content.`;
  if (file.size > orderLimits.maxFileSizeMB * 1024 * 1024) {
    return `"${file.name}" is larger than ${orderLimits.maxFileSizeMB} MB. Choose a smaller file.`;
  }
  return "";
}

function isPdfFile(file) {
  return String(file.type || "").toLowerCase() === "application/pdf" || /\.pdf$/i.test(file.name);
}

function appendPrintingSummaryLine(container, text, className = "") {
  const line = document.createElement("p");
  if (className) line.className = className;
  line.textContent = text;
  container.append(line);
}

function renderPrintingSummary() {
  const section = document.querySelector("#printing-summary");
  const lines = document.querySelector("#printing-summary-lines");
  const note = document.querySelector("#printing-summary-note");
  section.hidden = files.length === 0;
  lines.replaceChildren();
  note.textContent = "";
  if (section.hidden) return;

  const analyzedFiles = files.filter((entry) => isPdfFile(entry.file) || isDocxFile(entry.file));
  const unsupportedFileCount = files.length - analyzedFiles.length;
  if (!analyzedFiles.length) {
    appendPrintingSummaryLine(lines, "No PDF or DOCX pages are available for automatic page analysis.");
    note.textContent = "Page analysis is a visual aid, not a price quote. Choose catalog options for pricing; staff confirms the final amount.";
    return;
  }

  const summary = summarizePageClassifications([
    ...getPdfPreviewSummaries(),
    ...getDocxPreviewSummaries()
  ]);
  Object.entries(pageClassificationLabels).forEach(([classification, label]) => {
    const count = summary.counts[classification];
    if (count) appendPrintingSummaryLine(lines, `${label}: ${count}`);
  });
  if (summary.pagesPendingAnalysis > 0) {
    appendPrintingSummaryLine(lines, `Pages still analyzing: ${summary.pagesPendingAnalysis}`);
  }
  if (summary.filesPendingAnalysis > 0) {
    appendPrintingSummaryLine(lines, `PDF files being analyzed: ${summary.filesPendingAnalysis}`);
  }
  if (summary.filesNeedingManualReview > 0) {
    appendPrintingSummaryLine(lines, `PDF files needing manual review: ${summary.filesNeedingManualReview}`);
  }

  note.textContent = "Page analysis is a visual aid, not a price quote. Choose a catalog service and specifications to see posted rates; staff confirms the final price.";
  if (unsupportedFileCount > 0) note.textContent += " Non-PDF/DOCX files are not included in this analysis.";
}

function renderFileList() {
  const list = document.querySelector("#file-list");
  list.innerHTML = files.map((entry) => {
    const ext = extension(entry.file.name) || "file";
    return `<article class="upload-file" data-upload-file="${escapeHtml(entry.id)}">
      <span class="file-icon" aria-hidden="true">${escapeHtml(ext.slice(0, 5).toUpperCase())}</span>
      <div class="file-meta"><strong>${escapeHtml(entry.file.name)}</strong><span>${formatSize(entry.file.size)}</span></div>
      <span class="extension-badge">.${escapeHtml(ext)}</span>
      <button type="button" class="remove-file" data-remove-file="${escapeHtml(entry.id)}" aria-label="Remove ${escapeHtml(entry.file.name)}">Remove</button>
      <div class="pdf-preview-host" data-pdf-preview="${escapeHtml(entry.id)}"></div>
    </article>`;
  }).join("");
  files.forEach((entry) => {
    const previewHost = list.querySelector(`[data-pdf-preview="${CSS.escape(entry.id)}"]`);
    if (!previewHost) return;
    if (isPdfFile(entry.file)) mountPdfPreview(entry, previewHost);
    else if (isDocxFile(entry.file)) mountDocxPreview(entry, previewHost);
  });
  renderPrintingSummary();
  document.querySelector("#file-count").textContent = `${files.length} / ${orderLimits.maxFiles} file${files.length === 1 ? "" : "s"}`;
  document.querySelector("#upload-next").disabled = files.length === 0;
  document.querySelector("#upload-limits").textContent =
      `Up to ${orderLimits.maxFiles} supported files, ${orderLimits.maxFileSizeMB} MB each and ${orderLimits.maxTotalSizeMB} MB total.`;
}

document.addEventListener("pdf-print-pricing-change", renderPrintingSummary);
document.addEventListener("docx-print-pricing-change", renderPrintingSummary);

function addFiles(selectedFiles) {
  const error = document.querySelector("#upload-error");
  error.textContent = "";
  const messages = [];
  let totalSize = files.reduce((total, entry) => total + entry.file.size, 0);
  for (const file of selectedFiles) {
    if (files.length >= orderLimits.maxFiles) {
      messages.push(`You have reached the ${orderLimits.maxFiles}-file limit. Remove a file before adding another.`);
      break;
    }
    const problem = validateFile(file);
    if (problem) {
      messages.push(problem);
      continue;
    }
    if (files.some((entry) => entry.file.name === file.name && entry.file.size === file.size)) continue;
    if (totalSize + file.size > orderLimits.maxTotalSizeMB * 1024 * 1024) {
      messages.push(`These files exceed the ${orderLimits.maxTotalSizeMB} MB total limit. Remove a file or choose smaller files.`);
      continue;
    }
    files.push({
      id: crypto.randomUUID(),
      file,
      previewUrl: null,
      pages: "",
      notes: "",
      selections: []
    });
    totalSize += file.size;
  }
  if (messages.length) error.textContent = messages.join(" ");
  renderFileList();
}

const dropZone = document.querySelector("#drop-zone");
const fileInput = document.querySelector("#file-input");
fileInput.accept = [...supportedExtensions].map((fileExtension) => `.${fileExtension}`).join(",");
document.querySelector("#browse-files").addEventListener("click", () => fileInput.click());
dropZone.addEventListener("click", () => fileInput.click());
dropZone.addEventListener("keydown", (event) => {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    fileInput.click();
  }
});
["dragenter", "dragover"].forEach((name) => dropZone.addEventListener(name, (event) => {
  event.preventDefault();
  dropZone.classList.add("is-dragging");
}));
["dragleave", "drop"].forEach((name) => dropZone.addEventListener(name, (event) => {
  event.preventDefault();
  dropZone.classList.remove("is-dragging");
}));
dropZone.addEventListener("drop", (event) => addFiles(event.dataTransfer.files));
fileInput.addEventListener("change", () => {
  addFiles(fileInput.files);
  fileInput.value = "";
});
document.querySelector("#file-list").addEventListener("click", (event) => {
  const button = event.target.closest("[data-remove-file]");
  if (!button) return;
  event.preventDefault();
  event.stopPropagation();
  const index = files.findIndex((entry) => entry.id === button.dataset.removeFile);
  if (index < 0) return;
  releaseFileResources(files[index]);
  files.splice(index, 1);
  renderFileList();
});

function serviceVariants(service) {
  const variants = Array.isArray(service.variants) ? service.variants : [];
  return variants.length ? variants : [{ label: service.unit || "Standard", price: service.price, unit: service.unit }];
}

function priceValue(value) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function findService(id) {
  return services.find((service) => String(service.id) === String(id));
}

function variantUnit(variant, service) {
  return variant.unit || service.unit || "unit";
}

function variantPriceText(variant, service) {
  const label = String(variant.priceLabel || "").trim();
  if (label) return label;
  const price = priceValue(variant.price);
  if (price === null) return "Price depends on specifications — staff will confirm";
  const unit = variantUnit(variant, service).replace(/^per\s+/i, "");
  return `${formatAmount(price)}${unit ? ` / ${unit}` : ""}`;
}

function minimumQuantity(variant) {
  const value = Number(variant.minimumQuantity);
  return Number.isInteger(value) && value > 0 ? value : 1;
}

function selectionFromControls(card) {
  const check = card.querySelector("[data-service-check]");
  if (!check.checked) return null;
  const service = findService(check.dataset.serviceCheck);
  if (!service) return null;
  const variantIndex = Number(card.querySelector("[data-variant]").value);
  const variant = serviceVariants(service)[variantIndex];
  if (!variant) return null;
  const quantity = Number(card.querySelector("[data-quantity]").value);
  const minQuantity = minimumQuantity(variant);
  const quantityValid = Number.isInteger(quantity) && quantity >= minQuantity && quantity <= 500;
  const entry = files.find((item) => item.id === card.dataset.fileId);
  const enteredPages = entry && entry.pages !== "" ? Number(entry.pages) : null;
  const pages = Number.isInteger(enteredPages) && enteredPages >= 1 && enteredPages <= 10000 ? enteredPages : null;
  const unit = variantUnit(variant, service);
  const perPage = /page/i.test(service.unit || "");
  const unitPrice = priceValue(variant.price);
  const lineTotal = !quantityValid || unitPrice === null || (perPage && !pages)
    ? null
    : unitPrice * quantity * (perPage ? pages : 1);
  return {
    serviceId: service.id,
    serviceName: service.name,
    optionLabel: variant.label,
    unit,
    quantity,
    minimumQuantity: minQuantity,
    quantityValid,
    pages,
    unitPrice,
    lineTotal,
    needsPageCount: perPage && !pages
  };
}

function calculateEstimate(entry) {
  const selections = entry.selections;
  const incomplete = selections.some((selection) => selection.lineTotal === null || !selection.quantityValid);
  const total = selections.reduce((sum, selection) => sum + (selection.lineTotal || 0), 0);
  return { total, incomplete, hasSelections: selections.length > 0 };
}

function formatAmount(value) {
  return `₱${currency.format(value)}`;
}

function updateFileEstimate(fileId) {
  const entry = files.find((item) => item.id === fileId);
  const card = document.querySelector(`[data-file-card="${CSS.escape(fileId)}"]`);
  if (!entry || !card) return;
  card.querySelectorAll("[data-service-option]").forEach((option) => {
    const check = option.querySelector("[data-service-check]");
    const select = option.querySelector("[data-variant]");
    const input = option.querySelector("[data-quantity]");
    const service = findService(check.dataset.serviceCheck);
    const variant = service && serviceVariants(service)[Number(select.value)];
    if (!variant) return;
    const min = minimumQuantity(variant);
    const quantity = Number(input.value);
    const invalid = check.checked && (!Number.isInteger(quantity) || quantity < min || quantity > 500);
    const message = invalid ? `Enter a whole quantity from ${min} to 500.` : "";
    input.min = String(min);
    input.setCustomValidity(message);
    input.setAttribute("aria-invalid", String(Boolean(message)));
    const error = option.querySelector("[data-quantity-error]");
    error.textContent = message;
    error.hidden = !message;
  });
  entry.selections = [...card.querySelectorAll("[data-service-option]")].map(selectionFromControls).filter(Boolean);
  const estimate = calculateEstimate(entry);
  const total = card.querySelector("[data-file-estimate]");
  const hasInvalidQuantity = entry.selections.some((selection) => !selection.quantityValid);
  const label = hasInvalidQuantity
    ? "Please correct the minimum quantity for each selected option"
    : !estimate.hasSelections
    ? "No services selected · you can leave a note"
    : estimate.incomplete
      ? estimate.total > 0 ? `${formatAmount(estimate.total)} known subtotal · Staff will quote remaining items` : "Staff will quote the selected options"
      : formatAmount(estimate.total);
  total.textContent = label;
  card.querySelectorAll("[data-unit-price]").forEach((element) => {
    const service = findService(element.dataset.serviceId);
    const option = element.closest("[data-service-option]");
    const optionIndex = Number(option.querySelector("[data-variant]").value);
    const variant = service && serviceVariants(service)[optionIndex];
    element.textContent = service && variant ? variantPriceText(variant, service) : "Staff will confirm the price";
  });
}

function renderServiceGuide() {
  const list = document.querySelector("#service-guide-list");
  const empty = document.querySelector("#service-guide-empty");
  if (!services.length) {
    list.innerHTML = "";
    empty.hidden = false;
    return;
  }
  empty.hidden = true;
  list.innerHTML = files.map((entry) => {
    const category = categoryForFile(entry.file.name);
    const grouped = new Map();
    services.forEach((service) => {
      const group = service.category || "Other services";
      if (!grouped.has(group)) grouped.set(group, []);
      grouped.get(group).push(service);
    });
    const perFile = [...grouped.entries()].map(([groupName, groupServices]) => {
      const groupHasSelection = groupServices.some((service) =>
        entry.selections.some((selection) => String(selection.serviceId) === String(service.id)));
      const options = groupServices.map((service) => {
        const variants = serviceVariants(service);
        const selected = entry.selections.find((item) => String(item.serviceId) === String(service.id));
        const selectedIndex = selected ? variants.findIndex((item) => item.label === selected.optionLabel) : 0;
        const variantOptions = variants.map((variant, index) => {
          const min = minimumQuantity(variant);
          const quantityNote = min > 1 ? ` · min ${min}` : "";
          return `<option value="${index}" ${index === Math.max(0, selectedIndex) ? "selected" : ""}>${escapeHtml(variant.label)} · ${escapeHtml(variantPriceText(variant, service))}${quantityNote}</option>`;
        }).join("");
        const selectedVariant = variants[Math.max(0, selectedIndex)];
        const unitPrice = variantPriceText(selectedVariant, service);
        const minQuantity = minimumQuantity(selectedVariant);
        const selectedQuantity = selected?.quantity ?? minQuantity;
        return `<div class="service-option" data-service-option data-file-id="${escapeHtml(entry.id)}">
          <label class="service-option-name"><input type="checkbox" data-service-check="${escapeHtml(service.id)}" ${selected ? "checked" : ""}><span><strong>${escapeHtml(service.name)}</strong><small>${escapeHtml(service.description || service.category || "Available service")}</small><span class="unit-price" data-unit-price data-service-id="${escapeHtml(service.id)}">${escapeHtml(unitPrice)}</span></span></label>
          <div class="service-option-controls">
            <label><span>Option / finish</span><select data-variant aria-label="${escapeHtml(service.name)} option">${variantOptions}</select></label>
            <label><span>Quantity</span><input data-quantity type="number" min="${minQuantity}" max="500" value="${escapeHtml(selectedQuantity)}" inputmode="numeric" aria-label="${escapeHtml(service.name)} quantity"></label>
            <small class="field-error" data-quantity-error hidden></small>
          </div>
        </div>`;
      }).join("");
      return `<details class="service-category-accordion" ${groupHasSelection ? "open" : ""}>
        <summary><span>${escapeHtml(groupName)}</span><small>${groupServices.length} service${groupServices.length === 1 ? "" : "s"}</small></summary>
        <div class="service-category-options">${options}</div>
      </details>`;
    }).join("");
    const estimate = calculateEstimate(entry);
    const initialTotal = !entry.selections.length
      ? "No services selected · you can leave a note"
      : estimate.incomplete
        ? estimate.total > 0 ? `${formatAmount(estimate.total)} known subtotal · Staff will quote remaining items` : "Staff will quote the selected options"
        : formatAmount(estimate.total);
    return `<article class="service-file-card" data-file-card="${escapeHtml(entry.id)}">
      <div class="service-file-heading"><span class="file-icon" aria-hidden="true">${escapeHtml((extension(entry.file.name) || "FILE").slice(0, 5).toUpperCase())}</span><div><h3>${escapeHtml(entry.file.name)}</h3><span>${escapeHtml(category)} file</span></div></div>
      <p class="service-category-note">Choose from the full service catalog. If a service needs a separate design or reference file, upload it above and add a note.</p>
      <label class="order-field page-count-field"><span>Number of pages <small>(optional, if known)</small></span><input data-page-count="${escapeHtml(entry.id)}" type="number" min="1" max="10000" value="${escapeHtml(entry.pages)}" inputmode="numeric" placeholder="Leave blank if unsure"></label>
      <div class="service-category-list">${perFile || '<p class="step-copy">No published services are available. Staff will review your file and quote you.</p>'}</div>
      <label class="order-field"><span>Notes for this file <small>(optional)</small></span><textarea data-file-notes="${escapeHtml(entry.id)}" rows="2" maxlength="500" placeholder="Print preferences or instructions">${escapeHtml(entry.notes)}</textarea></label>
      <div class="file-estimate"><span>Estimated total <small>Estimated. Final price confirmed by our staff.</small></span><strong data-file-estimate>${escapeHtml(initialTotal)}</strong></div>
    </article>`;
  }).join("");
  list.querySelectorAll("[data-file-card]").forEach((card) => updateFileEstimate(card.dataset.fileCard));
}

document.querySelector("#service-guide-list").addEventListener("change", (event) => {
  const card = event.target.closest("[data-file-card]");
  if (!card) return;
  if (event.target.matches("[data-page-count]")) {
    const entry = files.find((item) => item.id === event.target.dataset.pageCount);
    if (entry) entry.pages = event.target.value;
  }
  updateFileEstimate(card.dataset.fileCard);
});
document.querySelector("#service-guide-list").addEventListener("input", (event) => {
  const card = event.target.closest("[data-file-card]");
  if (!card) return;
  if (event.target.matches("[data-file-notes]")) {
    const entry = files.find((item) => item.id === event.target.dataset.fileNotes);
    if (entry) entry.notes = event.target.value;
  }
  if (event.target.matches("[data-page-count]")) {
    const entry = files.find((item) => item.id === event.target.dataset.pageCount);
    if (entry) entry.pages = event.target.value;
  }
  if (event.target.matches("[data-page-count],[data-quantity]")) updateFileEstimate(card.dataset.fileCard);
});

function validateServiceQuantities() {
  let firstInvalidInput = null;
  document.querySelectorAll("[data-file-card]").forEach((card) => {
    updateFileEstimate(card.dataset.fileCard);
    card.querySelectorAll("[data-service-option]").forEach((option) => {
      const check = option.querySelector("[data-service-check]");
      const quantity = option.querySelector("[data-quantity]");
      if (check.checked && !quantity.validity.valid && !firstInvalidInput) firstInvalidInput = quantity;
    });
  });
  const error = document.querySelector("#service-guide-error");
  if (firstInvalidInput) {
    error.textContent = "Please correct the quantity for each selected service. Minimum quantities are shown beside the options.";
    return firstInvalidInput;
  }
  error.textContent = "";
  return null;
}

function allSelections() {
  return files.flatMap((entry) => entry.selections.map((selection) => ({ entry, selection })));
}

function calculateOrderEstimate() {
  const selections = allSelections();
  const incomplete = selections.some(({ selection }) => selection.lineTotal === null || !selection.quantityValid);
  const total = selections.reduce((sum, { selection }) => sum + (selection.lineTotal || 0), 0);
  return { total, incomplete, hasSelections: selections.length > 0 };
}

function renderReview(form) {
  const data = new FormData(form);
  const estimate = calculateOrderEstimate();
  const fileHtml = files.map((entry) => {
    const options = entry.selections.length
      ? entry.selections.map((selection) => `<li>${escapeHtml(selection.serviceName)} · ${escapeHtml(selection.optionLabel)} · ${selection.quantity} ${escapeHtml(selection.unit)}${selection.pages ? ` · ${selection.pages} pages` : ""} · ${selection.lineTotal === null ? "Staff will quote" : formatAmount(selection.lineTotal)}</li>`).join("")
      : "<li>No service selected — staff quote requested</li>";
    return `<article class="review-file"><strong>${escapeHtml(entry.file.name)}</strong><ul>${options}</ul>${entry.notes ? `<p>File note: ${escapeHtml(entry.notes)}</p>` : ""}</article>`;
  }).join("");
  const totalText = !estimate.hasSelections
    ? "Staff quote requested"
    : estimate.incomplete
      ? estimate.total > 0 ? `${formatAmount(estimate.total)} known subtotal · Staff will quote remaining items` : "Staff will quote the selected options"
      : formatAmount(estimate.total);
  const customerDetails = [
    data.get("customerName"),
    data.get("mobile"),
    data.get("pickupOrDelivery"),
    data.get("contactHandle") ? `Messenger: ${data.get("contactHandle")}` : "",
    data.get("deliveryAddress"),
    data.get("deliveryBarangay") ? `Barangay ${data.get("deliveryBarangay")}` : "",
    data.get("deliveryLandmark") ? `Landmark: ${data.get("deliveryLandmark")}` : "",
    data.get("preferredPickupDate") ? `Preferred date: ${data.get("preferredPickupDate")}` : ""
  ].filter(Boolean).join(" · ");
  document.querySelector("#review-summary").innerHTML = `
    <div class="review-summary-section"><h4>Files and services</h4>${fileHtml}</div>
    ${data.get("customerNotes") ? `<div class="review-summary-section"><h4>Special instructions</h4><p>${escapeHtml(data.get("customerNotes"))}</p></div>` : ""}
    <div class="review-summary-total"><span>Estimated total</span><strong>${escapeHtml(totalText)}</strong></div>
    <p class="review-customer">${escapeHtml(customerDetails)}</p>`;
}

const detailsForm = document.querySelector("#customer-details-form");
function setFulfillment(value, showDialog = true) {
  const deliveryFields = document.querySelector("#delivery-fields");
  const pickupField = detailsForm.querySelector("[data-pickup-field]");
  const note = document.querySelector("#fulfillment-note");
  deliveryFields.hidden = value !== "Delivery";
  pickupField.hidden = value !== "Pickup";
  ["deliveryAddress", "deliveryBarangay", "deliveryLandmark"].forEach((name) => {
    detailsForm.elements[name].required = value === "Delivery";
    if (value !== "Delivery") {
      detailsForm.elements[name].value = "";
      detailsForm.elements[name].setCustomValidity("");
      detailsForm.elements[name].removeAttribute("aria-invalid");
      const error = detailsForm.querySelector(`[data-field-error="${name}"]`);
      error.textContent = "";
      error.hidden = true;
    }
  });
  if (value !== "Pickup") detailsForm.elements.preferredPickupDate.value = "";
  note.textContent = value === "Delivery"
    ? "Orders over ₱300 qualify for free delivery. For orders of ₱300 or less, our staff will confirm the delivery fee based on your location."
    : value === "Pickup"
      ? "Pickup is from our shop. Please check the pickup details before travelling."
      : "";

  if (showDialog && value) {
    const dialog = document.querySelector("#fulfillment-dialog");
    const heading = document.querySelector("#fulfillment-dialog-title");
    const copy = document.querySelector("#fulfillment-dialog-copy");
    copy.replaceChildren();
    if (value === "Pickup") {
      heading.textContent = "Pickup from our shop";
      const address = String(businessInfo.address || "").trim();
      const hasConfiguredAddress = address && !/add your|example|000 000/i.test(address);
      const addressLine = document.createElement("p");
      addressLine.className = "fulfillment-address";
      addressLine.textContent = hasConfiguredAddress
        ? address
        : "Our shop address has not been added yet. Please message AuraTrust to confirm the pickup location before travelling.";
      const instructions = document.createElement("p");
      instructions.textContent = String(businessInfo.pickupInstructions || "").trim()
        || "Please contact us to confirm your collection time. We’ll let you know when your order is ready.";
      const contactPrompt = document.createElement("p");
      contactPrompt.textContent = "Add your name and mobile number in the form so we can confirm your order.";
      copy.append(addressLine, instructions, contactPrompt);
      const directionsUrl = String(businessInfo.directionsUrl || "").trim();
      if (directionsUrl) {
        try {
          const parsedUrl = new URL(directionsUrl);
          if (parsedUrl.protocol === "https:" || parsedUrl.protocol === "http:") {
            const link = document.createElement("a");
            link.href = parsedUrl.href;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            link.textContent = "Open map and directions ↗";
            copy.append(link);
          }
        } catch (error) {
          console.error("The configured pickup directions URL is invalid.", error);
        }
      }
    } else {
      heading.textContent = "Delivery and payment";
      const details = document.createElement("div");
      details.innerHTML = "<p><strong>A 50% down payment is required for delivery orders.</strong></p><p>First, our staff will review your files and requested services, then contact you to confirm the final quotation and any delivery fee.</p><p>After you agree to the quote, our staff will send you AuraTrust’s official GCash number for the down payment. <strong>Do not send payment now.</strong> You do not need to upload a payment screenshot or enter a transaction reference with this request.</p><p>After you pay, our staff will manually confirm it and proceed with your order.</p><p>Orders over ₱300 qualify for free delivery. For orders of ₱300 or less, the delivery fee depends on your location and will be confirmed by our staff.</p><p>Add your name, mobile number, complete address, barangay, and landmark below. Messenger details are optional.</p>";
      copy.append(details);
    }
    dialog.showModal();
  }
}

document.querySelector("#fulfillment-dialog").addEventListener("click", (event) => {
  if (event.target.closest("[data-close-fulfillment]")) {
    document.querySelector("#fulfillment-dialog").close();
  }
});
document.querySelector("#fulfillment-dialog").addEventListener("click", (event) => {
  if (event.target === event.currentTarget) event.currentTarget.close();
});
detailsForm.addEventListener("change", (event) => {
  if (event.target.name === "pickupOrDelivery") {
    setFulfillment(event.target.value);
  }
  renderReview(detailsForm);
  if (event.target.name && event.target.hasAttribute("required")) validateDetailsField(event.target);
});
detailsForm.addEventListener("input", (event) => {
  renderReview(detailsForm);
  if (event.target.name && event.target.hasAttribute("required")) validateDetailsField(event.target);
});

function normalizePhilippineMobile(value) {
  let digits = value.replace(/\D/g, "");
  if (digits.startsWith("63")) digits = `0${digits.slice(2)}`;
  else if (digits.length === 10 && digits.startsWith("9")) digits = `0${digits}`;
  return digits;
}

function validPhilippineMobile(value) {
  return /^09\d{9}$/.test(normalizePhilippineMobile(value));
}

function validateDetailsField(field) {
  if (!field) return;
  const fieldName = field.name || (field[0] && field[0].name);
  if (!fieldName) return;
  const value = fieldName === "pickupOrDelivery"
    ? detailsForm.elements.pickupOrDelivery.value
    : field.value;
  const messages = {
    customerName: field.value.trim().length >= 2 ? "" : "Enter your name using at least 2 characters.",
    mobile: validPhilippineMobile(field.value) ? "" : "Enter a valid Philippine mobile number, such as 09XXXXXXXXX or +639XXXXXXXXX.",
    pickupOrDelivery: value ? "" : "Choose pickup or delivery.",
    deliveryAddress: value.trim().length >= 5 ? "" : "Enter your complete delivery address.",
    deliveryBarangay: value.trim().length >= 2 ? "" : "Enter your barangay.",
    deliveryLandmark: value.trim().length >= 2 ? "" : "Enter a nearby landmark.",
    consent: field.checked ? "" : "Please agree before submitting your order."
  };
  const message = messages[fieldName];
  if (message === undefined) return;
  const control = fieldName === "pickupOrDelivery"
    ? detailsForm.querySelector('input[name="pickupOrDelivery"]')
    : field;
  control.setCustomValidity(message);
  control.setAttribute("aria-invalid", String(Boolean(message)));
  const error = detailsForm.querySelector(`[data-field-error="${fieldName}"]`);
  error.textContent = message;
  error.hidden = !message;
}

document.querySelector("#upload-next").addEventListener("click", () => {
  renderServiceGuide();
  setStep(2);
});
document.querySelector("#services-back").addEventListener("click", () => setStep(1));
document.querySelector("#services-next").addEventListener("click", () => {
  const invalidQuantity = validateServiceQuantities();
  if (invalidQuantity) {
    invalidQuantity.focus();
    return;
  }
  renderReview(detailsForm);
  setStep(3);
});
document.querySelector("#details-back").addEventListener("click", () => {
  renderServiceGuide();
  setStep(2);
});

function userFacingUploadError(error) {
  const message = String(error?.message || "");
  if (/quota|storage.*limit|exceed.*limit|payload too large|entity too large|maximum allowed size/i.test(message)) {
    return "AuraTrust’s available file storage limit was reached. Please try again later or contact us to send your files another way.";
  }
  if (/bucket.*not found/i.test(message)) return "File storage is not ready yet. Please contact AuraTrust and try again later.";
  return "We couldn’t upload your files. Check your connection and try again; your request has not been submitted.";
}

function buildOrderItems(uploadedFiles) {
  return files.map((entry, index) => ({
    fileName: entry.file.name,
    fileType: entry.file.type || "application/octet-stream",
    extension: extension(entry.file.name),
    size: entry.file.size,
    storagePath: uploadedFiles[index].path,
    pages: Number.isInteger(Number(entry.pages)) && Number(entry.pages) >= 1 && Number(entry.pages) <= 10000
      ? Number(entry.pages)
      : null,
    notes: entry.notes,
    selections: entry.selections.map((selection) => ({
      serviceId: selection.serviceId,
      serviceName: selection.serviceName,
      optionLabel: selection.optionLabel,
      unit: selection.unit,
      quantity: selection.quantity,
      pages: selection.pages,
      unitPrice: selection.unitPrice,
      estimatedTotal: selection.lineTotal
    }))
  }));
}

document.querySelector("#customer-details-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (submitting) return;
  const invalidQuantity = validateServiceQuantities();
  if (invalidQuantity) {
    setStep(2);
    invalidQuantity.focus();
    return;
  }
  const form = event.currentTarget;
  const values = new FormData(form);
  ["customerName", "mobile", "pickupOrDelivery", "consent"]
    .forEach((name) => validateDetailsField(form.elements[name]));
  if (values.get("pickupOrDelivery") === "Delivery") {
    ["deliveryAddress", "deliveryBarangay", "deliveryLandmark"]
      .forEach((name) => validateDetailsField(form.elements[name]));
  }
  if (!form.reportValidity()) return;
  if (values.get("website")) {
    document.querySelector("#details-error").textContent = "We couldn’t submit this request. Please review the form and try again.";
    return;
  }
  if (!files.length) {
    setStep(1);
    document.querySelector("#upload-error").textContent = "Add at least one file before sending your request.";
    return;
  }
  const button = document.querySelector("#submit-order");
  const error = document.querySelector("#details-error");
  submitting = true;
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  button.textContent = "Submitting your order…";
  error.textContent = "";
  let uploaded = [];
  let orderWriteStarted = false;
  try {
    const user = await ensureAnonymousCustomer();
    const orderId = submissionOrderId;
    for (const entry of files) {
      uploaded.push(await uploadOrderFile(user.id, orderId, entry.file, `${entry.id}-${entry.file.name}`));
    }
    const estimate = calculateOrderEstimate();
    orderWriteStarted = true;
    const order = await createQuoteOrder({
      id: orderId,
      customerId: user.id,
      customerName: String(values.get("customerName")).trim(),
      mobile: normalizePhilippineMobile(String(values.get("mobile"))),
      contactMethod: null,
      contactHandle: String(values.get("contactHandle") || "").trim() || null,
      pickupOrDelivery: String(values.get("pickupOrDelivery")),
      deliveryAddress: values.get("pickupOrDelivery") === "Delivery" ? String(values.get("deliveryAddress") || "").trim() : null,
      deliveryBarangay: values.get("pickupOrDelivery") === "Delivery" ? String(values.get("deliveryBarangay") || "").trim() : null,
      deliveryLandmark: values.get("pickupOrDelivery") === "Delivery" ? String(values.get("deliveryLandmark") || "").trim() : null,
      website: String(values.get("website") || ""),
      preferredPickupDate: values.get("pickupOrDelivery") === "Pickup"
        ? String(values.get("preferredPickupDate") || "") || null
        : null,
      customerNotes: String(values.get("customerNotes") || "").trim() || null,
      estimatedTotal: estimate.hasSelections && !estimate.incomplete ? estimate.total : null,
      termsAcceptedAt: new Date().toISOString(),
      items: buildOrderItems(uploaded)
    });
    document.querySelector("#confirmed-number").textContent = order.order_number;
    document.querySelector("#track-order-link").href = `track.html?order=${encodeURIComponent(order.order_number)}`;
    setStep(4);
  } catch (problem) {
    console.error("Unable to submit quote request.", problem);
    const serverRejected = orderWriteStarted && problem?.code === "P0001";
    if (uploaded.length && (!orderWriteStarted || serverRejected)) {
      try {
        await requireSupabase().storage.from("order-files").remove(uploaded.map((file) => file.path));
      } catch (cleanupError) {
        console.error("Unable to clean up files from the failed quote request.", cleanupError);
      }
    }
    error.textContent = serverRejected
      ? String(problem.message || "The order details were rejected. Review the form and try again.")
      : orderWriteStarted
        ? "We couldn’t confirm the request was saved. You can retry safely; this form reuses the same request reference."
        : userFacingUploadError(problem);
  } finally {
    submitting = false;
    button.disabled = false;
    button.removeAttribute("aria-busy");
    button.innerHTML = 'Submit my order <span aria-hidden="true">→</span>';
  }
});

const menuToggle = document.querySelector(".menu-toggle");
const navLinks = document.querySelector("#primary-nav");
menuToggle?.addEventListener("click", () => {
  const expanded = menuToggle.getAttribute("aria-expanded") === "true";
  menuToggle.setAttribute("aria-expanded", String(!expanded));
  navLinks?.classList.toggle("is-open", !expanded);
});
navLinks?.addEventListener("click", (event) => {
  if (!event.target.closest("a")) return;
  menuToggle?.setAttribute("aria-expanded", "false");
  navLinks.classList.remove("is-open");
});

const pickupDateMin = new Date();
pickupDateMin.setMinutes(pickupDateMin.getMinutes() - pickupDateMin.getTimezoneOffset());
detailsForm.elements.preferredPickupDate.min = pickupDateMin.toISOString().slice(0, 10);
document.querySelector("#upload-limits").textContent =
  `Up to ${orderLimits.maxFiles} supported files, ${orderLimits.maxFileSizeMB} MB each and ${orderLimits.maxTotalSizeMB} MB total.`;
getPublicPriceData().then(({ services: availableServices }) => {
  services = availableServices;
  if (!services.length) document.querySelector("#service-guide-error").textContent =
    "No published services are available right now. You can still submit a custom job for a staff quote.";
  if (!document.querySelector('[data-panel="2"]').hidden) renderServiceGuide();
}).catch((error) => {
  console.error("Unable to load current service prices.", error);
  document.querySelector("#service-guide-error").textContent =
    "The price list is temporarily unavailable. You can still submit a custom job for a staff quote.";
  if (!document.querySelector('[data-panel="2"]').hidden) renderServiceGuide();
});
renderFileList();
