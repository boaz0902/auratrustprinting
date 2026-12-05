export const colorDetectionThresholds = Object.freeze({
  minimumChroma: 20,
  minimumSaturation: 0.1,
  minimumReviewPixels: 10,
  minimumReviewPercentage: 0.01,
  minimumColorPixels: 40,
  minimumColorPercentage: 0.15
});

export function analyzeColorPixels(imageData) {
  const { data, width, height } = imageData || {};
  if (!data || !width || !height || data.length !== width * height * 4) {
    throw new TypeError("Color analysis requires valid RGBA ImageData.");
  }

  let meaningfulColorPixels = 0;
  let visiblePixels = 0;
  const thresholds = colorDetectionThresholds;

  for (let offset = 0; offset < data.length; offset += 4) {
    if (data[offset + 3] < 16) continue;
    visiblePixels += 1;

    const red = data[offset];
    const green = data[offset + 1];
    const blue = data[offset + 2];
    const maximum = Math.max(red, green, blue);
    const minimum = Math.min(red, green, blue);
    const chroma = maximum - minimum;
    const saturation = maximum === 0 ? 0 : chroma / maximum;

    if (chroma >= thresholds.minimumChroma && saturation >= thresholds.minimumSaturation) {
      meaningfulColorPixels += 1;
    }
  }

  const colorPixelPercentage = visiblePixels
    ? (meaningfulColorPixels / visiblePixels) * 100
    : 0;
  let classification = "NEEDS REVIEW";

  if (
    meaningfulColorPixels >= thresholds.minimumColorPixels
    && colorPixelPercentage >= thresholds.minimumColorPercentage
  ) {
    classification = "COLOR";
  } else if (
    meaningfulColorPixels < thresholds.minimumReviewPixels
    || colorPixelPercentage < thresholds.minimumReviewPercentage
  ) {
    classification = "BLACK & WHITE";
  }

  return {
    classification,
    meaningfulColorPixels,
    visiblePixels,
    colorPixelPercentage
  };
}
