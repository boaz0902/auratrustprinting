export const pageClassificationThresholds = Object.freeze({
  paperDimensionTolerance: 0.03,
  printableMarginFraction: 0.04,
  gridColumns: 20,
  gridRows: 28,
  minimumBackgroundDifference: 24,
  minimumCellDensity: 0.015,
  minimumContentPixelsPerCell: 4,
  halfPageMinimumCoverage: 0.32,
  halfPageMaximumCoverage: 0.68,
  fullPageMinimumCoverage: 0.72
});

const PAPER_DIMENSIONS = {
  A4: { short: 595.28, long: 841.89 },
  A5: { short: 419.53, long: 595.28 }
};

function dimensionError(width, height, paper) {
  const [shortSide, longSide] = [width, height].sort((a, b) => a - b);
  return Math.max(
    Math.abs(shortSide - paper.short) / paper.short,
    Math.abs(longSide - paper.long) / paper.long
  );
}

export function identifyPaperSize(width, height) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;

  let closestSize = null;
  let closestError = Infinity;
  Object.entries(PAPER_DIMENSIONS).forEach(([name, dimensions]) => {
    const error = dimensionError(width, height, dimensions);
    if (error < closestError) {
      closestSize = name;
      closestError = error;
    }
  });

  return closestError <= pageClassificationThresholds.paperDimensionTolerance
    ? closestSize
    : null;
}

export function calculateContentCoverage(imageData) {
  const { data, width, height } = imageData || {};
  if (!data || !width || !height || data.length !== width * height * 4) {
    throw new TypeError("Content coverage requires valid RGBA ImageData.");
  }

  const thresholds = pageClassificationThresholds;
  const marginX = Math.floor(width * thresholds.printableMarginFraction);
  const marginY = Math.floor(height * thresholds.printableMarginFraction);
  const printableWidth = width - marginX * 2;
  const printableHeight = height - marginY * 2;
  const cellWidth = printableWidth / thresholds.gridColumns;
  const cellHeight = printableHeight / thresholds.gridRows;
  const cellArea = cellWidth * cellHeight;
  const minimumCellPixels = Math.max(
    thresholds.minimumContentPixelsPerCell,
    Math.ceil(cellArea * thresholds.minimumCellDensity)
  );
  const cellContentCounts = new Uint32Array(thresholds.gridColumns * thresholds.gridRows);

  for (let y = marginY; y < height - marginY; y += 1) {
    const gridRow = Math.min(
      thresholds.gridRows - 1,
      Math.floor((y - marginY) / cellHeight)
    );
    for (let x = marginX; x < width - marginX; x += 1) {
      const offset = (y * width + x) * 4;
      if (data[offset + 3] < 16) continue;

      const distanceFromWhite = 255 - Math.min(data[offset], data[offset + 1], data[offset + 2]);
      if (distanceFromWhite < thresholds.minimumBackgroundDifference) continue;

      const gridColumn = Math.min(
        thresholds.gridColumns - 1,
        Math.floor((x - marginX) / cellWidth)
      );
      cellContentCounts[gridRow * thresholds.gridColumns + gridColumn] += 1;
    }
  }

  let occupiedCells = 0;
  cellContentCounts.forEach((contentPixels) => {
    if (contentPixels >= minimumCellPixels) occupiedCells += 1;
  });

  const totalCells = thresholds.gridColumns * thresholds.gridRows;
  return {
    occupiedCells,
    totalCells,
    coverage: occupiedCells / totalCells
  };
}

export function classifyPdfPage({ colorClassification, width, height, imageData }) {
  const paperSize = identifyPaperSize(width, height);
  if (colorClassification === "BLACK & WHITE") {
    return { classification: "BLACK & WHITE", paperSize, contentCoverage: null };
  }
  if (colorClassification !== "COLOR") {
    return { classification: "NEEDS REVIEW", paperSize, contentCoverage: null };
  }
  if (!paperSize) {
    return { classification: "NEEDS REVIEW", paperSize: null, contentCoverage: null };
  }

  const { coverage } = calculateContentCoverage(imageData);
  if (paperSize === "A5") {
    return { classification: "HALF-PAGE COLOR", paperSize, contentCoverage: coverage };
  }
  if (
    coverage >= pageClassificationThresholds.halfPageMinimumCoverage
    && coverage <= pageClassificationThresholds.halfPageMaximumCoverage
  ) {
    return { classification: "HALF-PAGE COLOR", paperSize, contentCoverage: coverage };
  }
  if (coverage >= pageClassificationThresholds.fullPageMinimumCoverage) {
    return { classification: "FULL-PAGE COLOR", paperSize, contentCoverage: coverage };
  }
  return { classification: "NEEDS REVIEW", paperSize, contentCoverage: coverage };
}
