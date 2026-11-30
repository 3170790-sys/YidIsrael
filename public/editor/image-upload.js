async function portableImage(file) {
  const url = URL.createObjectURL(file);
  const picture = new Image();
  try {
    picture.src = url;
    await picture.decode();
    const factor = Math.min(1, 1600 / Math.max(picture.naturalWidth, picture.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(picture.naturalWidth * factor));
    canvas.height = Math.max(1, Math.round(picture.naturalHeight * factor));
    const context = canvas.getContext("2d");
    context.drawImage(picture, 0, 0, canvas.width, canvas.height);
    const encode = (type, quality) => new Promise(resolve => canvas.toBlob(resolve, type, quality));
    const webp = await encode("image/webp", .85);
    if (webp?.type === "image/webp" && webp.size <= 1024 * 1024) return webp;
    if (file.type === "image/png") {
      const png = await encode("image/png");
      if (png && png.size <= 1024 * 1024) return png;
    }
    context.globalCompositeOperation = "destination-over";
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    const jpeg = await encode("image/jpeg", .8);
    if (jpeg && jpeg.size <= 1024 * 1024) return jpeg;
    return encode("image/jpeg", .62);
  } finally {
    URL.revokeObjectURL(url);
  }
}
