export const printPricing = Object.freeze({
  "FULL-PAGE COLOR": Object.freeze({ label: "Full-page Color", unitPrice: 20 }),
  "HALF-PAGE COLOR": Object.freeze({ label: "Half-page Color", unitPrice: 5 }),
  "BLACK & WHITE": Object.freeze({ label: "Black & White", unitPrice: 3 })
});

const pricedClassifications = Object.keys(printPricing);

export function calculatePrintingSummary(files) {
  const counts = Object.fromEntries([
    ...pricedClassifications.map((classification) => [classification, 0]),
    ["NEEDS REVIEW", 0]
  ]);
  const fileSummaries = [];
  let pagesPendingAnalysis = 0;
  let filesPendingAnalysis = 0;
  let filesNeedingManualReview = 0;
  let pagesAnalyzed = 0;

  files.forEach((file) => {
    const fileCounts = Object.fromEntries(Object.keys(counts).map((classification) => [classification, 0]));
    let filePendingPages = 0;

    file.classifications.forEach((classification) => {
      if (classification == null) {
        filePendingPages += 1;
        return;
      }
      if (!Object.hasOwn(counts, classification)) {
        filePendingPages += 1;
        return;
      }
      fileCounts[classification] += 1;
      counts[classification] += 1;
      pagesAnalyzed += 1;
    });

    if (file.analysisStatus === "loading" && file.classifications.length === 0) {
      filesPendingAnalysis += 1;
    }
    if (file.analysisStatus === "failed") filesNeedingManualReview += 1;
    pagesPendingAnalysis += filePendingPages;

    const categorySubtotals = Object.fromEntries(pricedClassifications.map((classification) => [
      classification,
      fileCounts[classification] * printPricing[classification].unitPrice
    ]));
    const subtotal = Object.values(categorySubtotals).reduce((total, value) => total + value, 0);
    fileSummaries.push({
      fileId: file.fileId,
      fileName: file.fileName,
      analysisStatus: file.analysisStatus,
      counts: fileCounts,
      categorySubtotals,
      subtotal,
      hasPricedPages: pricedClassifications.some((classification) => fileCounts[classification] > 0),
      pagesPendingAnalysis: filePendingPages
    });
  });

  const categorySubtotals = Object.fromEntries(pricedClassifications.map((classification) => [
    classification,
    counts[classification] * printPricing[classification].unitPrice
  ]));
  const subtotal = Object.values(categorySubtotals).reduce((total, value) => total + value, 0);
  const pagesNeedingReview = counts["NEEDS REVIEW"];

  return {
    files: fileSummaries,
    counts,
    categorySubtotals,
    subtotal,
    hasPricedPages: pricedClassifications.some((classification) => counts[classification] > 0),
    pagesAnalyzed,
    pagesNeedingReview,
    pagesPendingAnalysis,
    filesPendingAnalysis,
    filesNeedingManualReview
  };
}

export function formatPrintPrice(amount) {
  return `₱${new Intl.NumberFormat("en-PH", { maximumFractionDigits: 0 }).format(amount)}`;
}
