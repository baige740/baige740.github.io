async function renderBlob(file, kind) {
  const image = await createImageBitmap(file, { imageOrientation: "from-image" });
  const maxBytes = kind === "background" ? 650 * 1024 : 520 * 1024;
  let maxSide = kind === "background" ? 1920 : 1600;
  let quality = kind === "background" ? 0.74 : 0.82;
  let output = null;
  let width = 0;
  let height = 0;
  try {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const sourceWidth = image.width;
      const sourceHeight = image.height;
      if (!sourceWidth || !sourceHeight) throw new Error("图片尺寸无效。");
      const scale = Math.min(1, maxSide / Math.max(sourceWidth, sourceHeight));
      width = Math.max(1, Math.round(sourceWidth * scale));
      height = Math.max(1, Math.round(sourceHeight * scale));
      const canvas = new OffscreenCanvas(width, height);
      const context = canvas.getContext("2d", { alpha: false });
      context.fillStyle = "#fffefb";
      context.fillRect(0, 0, width, height);
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
      context.drawImage(image, 0, 0, width, height);
      output = await canvas.convertToBlob({ type: "image/webp", quality });
      if (output.size <= maxBytes) break;
      maxSide = Math.max(720, Math.round(maxSide * 0.82));
      quality = Math.max(0.58, quality - 0.07);
    }
  } finally {
    image.close?.();
  }
  if (!output) throw new Error("图片压缩失败，请重试。");
  return {
    blob: output,
    width,
    height,
    mime: output.type || "image/webp",
  };
}

self.addEventListener("message", async event => {
  const { requestId, file, kind } = event.data || {};
  if (!requestId || !(file instanceof Blob)) return;
  try {
    const result = await renderBlob(file, kind);
    self.postMessage({ requestId, result });
  } catch (error) {
    self.postMessage({
      requestId,
      error: error instanceof Error ? error.message : "图片处理失败。",
    });
  }
});
