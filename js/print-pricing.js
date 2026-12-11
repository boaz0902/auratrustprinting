export const pageClassificationLabels = Object.freeze({
  "FULL-PAGE COLOR": "Full-page color",
  "HALF-PAGE COLOR": "Half-page color",
  "BLACK & WHITE": "Black & white"
});

const trackedClassifications = [...Object.keys(pageClassificationLabels), "NEEDS REVIEW"];

export function summarizePageClassifications(files) {
  const counts = Object.fromEntries(trackedClassifications.map((label) => [label, 0]));
  const fileSummaries = [];
  let pagesPendingAnalysis = 0;
  let filesPendingAnalysis = 0;
  let filesNeedingManualReview = 0;
  let pagesAnalyzed = 0;

  files.forEach((file) => {
    const fileCounts = Object.fromEntries(trackedClassifications.map((label) => [label, 0]));
    let filePendingPages = 0;

    file.classifications.forEach((classification) => {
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
    fileSummaries.push({
      fileId: file.fileId,
      fileName: file.fileName,
      analysisStatus: file.analysisStatus,
      counts: fileCounts,
      pagesPendingAnalysis: filePendingPages
    });
  });

  return {
    files: fileSummaries,
    counts,
    pagesAnalyzed,
    pagesNeedingReview: counts["NEEDS REVIEW"],
    pagesPendingAnalysis,
    filesPendingAnalysis,
    filesNeedingManualReview
  };
}
