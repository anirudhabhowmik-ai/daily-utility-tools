"use client";

import { useEffect, useMemo, useState } from "react";
import ToolShell from "../ToolShell";
// gifenc has no bundled type declarations.
// @ts-ignore
import { GIFEncoder, quantize, applyPalette } from "gifenc";

type ImageToolName =
  | "Image Resizer"
  | "Image Compressor"
  | "Image Cropper"
  | "Passport Photo Maker"
  | "Image Color Picker"
  | "Image to Base64"
  | "Image Converter"
  | "Photo Editor"
  | "Image Rotator"
  | "Watermark Image"
  | "GIF Compressor"
  | "Photo Collage Maker";

type ImageFormat = "image/png" | "image/jpeg" | "image/webp";
type ImageResult = { blob: Blob; name: string; width: number; height: number };
type DecoderTrack = { frameCount: number };
type DecodedFrame = { image: CanvasImageSource & { duration?: number; close?: () => void } };
type GifDecoder = {
  tracks: { ready: Promise<void>; selectedTrack: DecoderTrack | null };
  decode: (options: { frameIndex: number; completeFramesOnly?: boolean }) => Promise<DecodedFrame>;
  close: () => void;
};
type GifDecoderConstructor = new (options: { data: BufferSource; type: string }) => GifDecoder;

const MIME_EXTENSION: Record<ImageFormat, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

const imageTitles: Record<ImageToolName, string> = {
  "Image Resizer": "Resize dimensions, preserve aspect ratio, and export in a format that fits your workflow.",
  "Image Compressor": "Reduce image file size with quality and dimension controls, then compare the result before downloading.",
  "Image Cropper": "Crop by exact pixel coordinates or a common aspect ratio, then inspect and download the result.",
  "Passport Photo Maker": "Prepare a correctly proportioned photo or print sheet. Check your destination's current photo rules before submitting.",
  "Image Color Picker": "Sample pixels from an image and copy exact HEX, RGB, and HSL color values.",
  "Image to Base64": "Encode an image as a data URL or decode an image data URL back into a downloadable file.",
  "Image Converter": "Convert supported images between PNG, JPEG, and WebP with optional quality and size settings.",
  "Photo Editor": "Adjust brightness, contrast, saturation, warmth, and sharpness before exporting a copy.",
  "Image Rotator": "Rotate images by 90-degree increments and flip them horizontally or vertically.",
  "Watermark Image": "Add a custom text watermark with position, color, size, opacity, and tiling controls.",
  "GIF Compressor": "Re-encode animated GIF frames with a smaller palette and dimensions where supported by your browser.",
  "Photo Collage Maker": "Arrange multiple photos into a customizable grid and export a single image.",
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function outputName(name: string, extension: string): string {
  const stem = name.replace(/\.[^.]+$/, "") || "image";
  return `${stem}-toolsab.${extension}`;
}

function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function copyText(value: string): Promise<void> {
  if (!navigator.clipboard?.writeText) throw new Error("Clipboard access is unavailable. Select and copy the result manually.");
  await navigator.clipboard.writeText(value);
}

async function canvasBlob(canvas: HTMLCanvasElement, type: ImageFormat, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Your browser could not export this image format."));
    }, type, quality);
  });
}

async function openImage(file: File): Promise<ImageBitmap> {
  if (file.size > 100 * 1024 * 1024) throw new Error("Choose an image smaller than 100 MB.");
  try {
    return await createImageBitmap(file);
  } catch {
    throw new Error("This browser could not open that image. Try PNG, JPEG, WebP, or convert HEIC/HEIF first.");
  }
}

function validDimensions(width: number, height: number): void {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 12000 || height > 12000 || width * height > 60000000) {
    throw new Error("Output dimensions must be between 1 and 12,000 pixels, with no more than 60 million pixels total.");
  }
}

function createCanvas(width: number, height: number): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } {
  validDimensions(width, height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Your browser could not create an image canvas.");
  return { canvas, context };
}

function hslFromRgb(r: number, g: number, b: number): string {
  const red = r / 255;
  const green = g / 255;
  const blue = b / 255;
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const delta = max - min;
  let hue = 0;
  if (delta) {
    if (max === red) hue = ((green - blue) / delta) % 6;
    else if (max === green) hue = (blue - red) / delta + 2;
    else hue = (red - green) / delta + 4;
  }
  hue = Math.round(hue * 60);
  if (hue < 0) hue += 360;
  const lightness = (max + min) / 2;
  const saturation = delta === 0 ? 0 : delta / (1 - Math.abs(2 * lightness - 1));
  return `hsl(${hue} ${Math.round(saturation * 100)}% ${Math.round(lightness * 100)}%)`;
}

async function compressAnimatedGif(
  file: File,
  maxDimension: number,
  colors: number,
  onProgress: (progress: number) => void,
): Promise<{ blob: Blob; width: number; height: number }> {
  const decoderConstructor = (window as Window & { ImageDecoder?: GifDecoderConstructor }).ImageDecoder;
  if (!decoderConstructor) {
    throw new Error("Animated GIF compression requires the WebCodecs ImageDecoder API, which this browser does not support. Try a current Chromium-based browser.");
  }
  const decoder = new decoderConstructor({ data: await file.arrayBuffer(), type: "image/gif" });
  try {
    await decoder.tracks.ready;
    const frameCount = decoder.tracks.selectedTrack?.frameCount ?? 0;
    if (frameCount < 1) throw new Error("No animation frames were found in this GIF.");
    if (frameCount > 300) throw new Error("This GIF has more than 300 frames. Choose a shorter animation to avoid excessive memory use.");

    let first = await decoder.decode({ frameIndex: 0, completeFramesOnly: true });
    const firstFrame = first.image;
    const sourceWidth = Number((firstFrame as { displayWidth?: number; codedWidth?: number }).displayWidth ?? (firstFrame as { codedWidth?: number }).codedWidth);
    const sourceHeight = Number((firstFrame as { displayHeight?: number; codedHeight?: number }).displayHeight ?? (firstFrame as { codedHeight?: number }).codedHeight);
    if (!sourceWidth || !sourceHeight) {
      firstFrame.close?.();
      throw new Error("The browser could not read this GIF's frame dimensions.");
    }
    const scale = Math.min(1, maxDimension / Math.max(sourceWidth, sourceHeight));
    const width = Math.max(1, Math.round(sourceWidth * scale));
    const height = Math.max(1, Math.round(sourceHeight * scale));
    validDimensions(width, height);
    const gif = GIFEncoder();
    const { canvas, context } = createCanvas(width, height);

    for (let frameIndex = 0; frameIndex < frameCount; frameIndex++) {
      const frame = frameIndex === 0 ? first : await decoder.decode({ frameIndex, completeFramesOnly: true });
      context.clearRect(0, 0, width, height);
      context.drawImage(frame.image, 0, 0, width, height);
      const pixels = context.getImageData(0, 0, width, height).data;
      const palette = quantize(pixels, colors);
      const indexed = applyPalette(pixels, palette);
      const delayMs = Math.max(20, Math.round((frame.image.duration ?? 100000) / 1000));
      gif.writeFrame(indexed, width, height, { palette, delay: delayMs, repeat: 0, dispose: 1 });
      frame.image.close?.();
      onProgress(Math.round(((frameIndex + 1) / frameCount) * 100));
      if (frameIndex % 4 === 3) await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    }
    gif.finish();
    return { blob: new Blob([gif.bytes()], { type: "image/gif" }), width, height };
  } finally {
    decoder.close();
  }
}

export default function ImageTools({ toolName }: { toolName: ImageToolName }) {
  const [file, setFile] = useState<File | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [sourceUrl, setSourceUrl] = useState("");
  const [output, setOutput] = useState<ImageResult | null>(null);
  const [outputUrl, setOutputUrl] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [working, setWorking] = useState(false);
  const [progress, setProgress] = useState(0);
  const [width, setWidth] = useState("1200");
  const [height, setHeight] = useState("800");
  const [keepRatio, setKeepRatio] = useState(true);
  const [format, setFormat] = useState<ImageFormat>("image/webp");
  const [quality, setQuality] = useState(82);
  const [maxDimension, setMaxDimension] = useState(1920);
  const [targetKB, setTargetKB] = useState("");
  const [cropX, setCropX] = useState("0");
  const [cropY, setCropY] = useState("0");
  const [cropWidth, setCropWidth] = useState("800");
  const [cropHeight, setCropHeight] = useState("800");
  const [cropRatio, setCropRatio] = useState("free");
  const [rotation, setRotation] = useState(0);
  const [flipX, setFlipX] = useState(false);
  const [flipY, setFlipY] = useState(false);
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [saturation, setSaturation] = useState(100);
  const [warmth, setWarmth] = useState(0);
  const [sharpness, setSharpness] = useState(0);
  const [watermark, setWatermark] = useState("© Your name");
  const [watermarkColor, setWatermarkColor] = useState("#ffffff");
  const [watermarkSize, setWatermarkSize] = useState(48);
  const [watermarkOpacity, setWatermarkOpacity] = useState(72);
  const [watermarkPosition, setWatermarkPosition] = useState("bottom-right");
  const [tileWatermark, setTileWatermark] = useState(false);
  const [passportPreset, setPassportPreset] = useState("35x45");
  const [passportBackground, setPassportBackground] = useState("#ffffff");
  const [passportSheet, setPassportSheet] = useState(false);
  const [sample, setSample] = useState("");
  const [base64Text, setBase64Text] = useState("");
  const [base64Mode, setBase64Mode] = useState<"encode" | "decode">("encode");
  const [collageColumns, setCollageColumns] = useState(2);
  const [collageGap, setCollageGap] = useState(16);
  const [collageBackground, setCollageBackground] = useState("#ffffff");
  const [gifColors, setGifColors] = useState(128);

  useEffect(() => {
    if (!file) {
      setSourceUrl("");
      return;
    }
    const url = URL.createObjectURL(file);
    setSourceUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    if (!output) {
      setOutputUrl("");
      return;
    }
    const url = URL.createObjectURL(output.blob);
    setOutputUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [output]);

  const inputSummary = useMemo(() => {
    if (!file) return "Choose an image to begin.";
    return `${file.name} · ${formatBytes(file.size)}`;
  }, [file]);

  function reset() {
    setFile(null);
    setFiles([]);
    setOutput(null);
    setError("");
    setMessage("");
    setProgress(0);
    setWidth("1200");
    setHeight("800");
    setKeepRatio(true);
    setFormat("image/webp");
    setQuality(82);
    setMaxDimension(1920);
    setTargetKB("");
    setCropX("0");
    setCropY("0");
    setCropWidth("800");
    setCropHeight("800");
    setCropRatio("free");
    setRotation(0);
    setFlipX(false);
    setFlipY(false);
    setBrightness(100);
    setContrast(100);
    setSaturation(100);
    setWarmth(0);
    setSharpness(0);
    setWatermark("© Your name");
    setWatermarkColor("#ffffff");
    setWatermarkSize(48);
    setWatermarkOpacity(72);
    setWatermarkPosition("bottom-right");
    setTileWatermark(false);
    setPassportPreset("35x45");
    setPassportBackground("#ffffff");
    setPassportSheet(false);
    setSample("");
    setBase64Text("");
    setBase64Mode("encode");
    setCollageColumns(2);
    setCollageGap(16);
    setCollageBackground("#ffffff");
    setGifColors(128);
  }

  async function processImage() {
    setError("");
    setMessage("");
    setOutput(null);
    setProgress(0);
    if (toolName === "Photo Collage Maker") {
      await processCollage();
      return;
    }
    if (!file && !(toolName === "Image to Base64" && base64Mode === "decode")) {
      setError("Choose an image first.");
      return;
    }
    if (toolName === "Image to Base64") {
      await processBase64();
      return;
    }
    if (toolName === "Image Color Picker") {
      setError("Click a pixel in the image preview to sample its color.");
      return;
    }
    if (!file) return;

    let resultSize = 0;
    setWorking(true);
    try {
      if (toolName === "Image Compressor" && targetKB.trim() && (!Number.isFinite(Number(targetKB)) || Number(targetKB) <= 0)) {
        throw new Error("Target file size must be a positive number of kilobytes, or leave it blank.");
      }
      if (["Image Compressor", "Image Converter", "GIF Compressor"].includes(toolName) &&
          (!Number.isInteger(maxDimension) || maxDimension < 1 || maxDimension > 12000)) {
        throw new Error("Maximum image dimension must be a whole number between 1 and 12,000 pixels.");
      }
      if (toolName === "Watermark Image" && (!Number.isInteger(watermarkSize) || watermarkSize < 12 || watermarkSize > 300)) {
        throw new Error("Watermark font size must be between 12 and 300 pixels.");
      }
      if (toolName === "GIF Compressor") {
        const result = await compressAnimatedGif(file, maxDimension, gifColors, setProgress);
        resultSize = result.blob.size;
        setOutput({ ...result, name: outputName(file.name, "gif") });
      } else {
        const bitmap = await openImage(file);
        let canvas: HTMLCanvasElement;
        let resultWidth = bitmap.width;
        let resultHeight = bitmap.height;

        if (toolName === "Image Cropper") {
          const cropValues = [cropX, cropY, cropWidth, cropHeight].map(Number);
          if (cropValues.some((value) => !Number.isInteger(value)) || cropValues[0] < 0 || cropValues[1] < 0 || cropValues[2] < 1 || cropValues[3] < 1) {
            throw new Error("Crop position must be zero or greater and crop dimensions must be positive whole pixels.");
          }
          const x = Math.max(0, Math.min(bitmap.width - 1, cropValues[0]));
          const y = Math.max(0, Math.min(bitmap.height - 1, cropValues[1]));
          const maxWidth = bitmap.width - x;
          const maxHeight = bitmap.height - y;
          let cropW = Math.max(1, Math.min(maxWidth, cropValues[2]));
          let cropH = Math.max(1, Math.min(maxHeight, cropValues[3]));
          if (cropRatio !== "free") {
            const [ratioWidth, ratioHeight] = cropRatio.split(":").map(Number);
            const ratio = ratioWidth / ratioHeight;
            if (cropW / cropH > ratio) cropW = Math.max(1, Math.round(cropH * ratio));
            else cropH = Math.max(1, Math.round(cropW / ratio));
          }
          resultWidth = cropW;
          resultHeight = cropH;
          ({ canvas } = createCanvas(cropW, cropH));
          const context = canvas.getContext("2d");
          if (!context) throw new Error("Your browser could not create an image canvas.");
          context.drawImage(bitmap, x, y, cropW, cropH, 0, 0, cropW, cropH);
        } else if (toolName === "Passport Photo Maker") {
          const [photoWidth, photoHeight] = passportPreset.split("x").map(Number);
          const ratio = photoWidth / photoHeight;
          const targetWidth = 600;
          const targetHeight = Math.round(targetWidth / ratio);
          const sourceRatio = bitmap.width / bitmap.height;
          let sx = 0;
          let sy = 0;
          let sw = bitmap.width;
          let sh = bitmap.height;
          if (sourceRatio > ratio) {
            sw = bitmap.height * ratio;
            sx = (bitmap.width - sw) / 2;
          } else {
            sh = bitmap.width / ratio;
            sy = (bitmap.height - sh) / 2;
          }
          ({ canvas } = createCanvas(targetWidth, targetHeight));
          const context = canvas.getContext("2d");
          if (!context) throw new Error("Your browser could not create an image canvas.");
          context.fillStyle = passportBackground;
          context.fillRect(0, 0, targetWidth, targetHeight);
          context.drawImage(bitmap, sx, sy, sw, sh, 0, 0, targetWidth, targetHeight);
          resultWidth = targetWidth;
          resultHeight = targetHeight;
          if (passportSheet) {
            const sheet = createCanvas(targetWidth * 2, targetHeight * 3);
            sheet.context.fillStyle = "#ffffff";
            sheet.context.fillRect(0, 0, targetWidth * 2, targetHeight * 3);
            for (let row = 0; row < 3; row++) {
              for (let col = 0; col < 2; col++) {
                sheet.context.drawImage(canvas, col * targetWidth, row * targetHeight);
              }
            }
            canvas = sheet.canvas;
            resultWidth = targetWidth * 2;
            resultHeight = targetHeight * 3;
          }
        } else if (toolName === "Image Rotator") {
          const sideways = rotation % 180 !== 0;
          resultWidth = sideways ? bitmap.height : bitmap.width;
          resultHeight = sideways ? bitmap.width : bitmap.height;
          ({ canvas } = createCanvas(resultWidth, resultHeight));
          const context = canvas.getContext("2d");
          if (!context) throw new Error("Your browser could not create an image canvas.");
          context.translate(resultWidth / 2, resultHeight / 2);
          context.rotate((rotation * Math.PI) / 180);
          context.scale(flipX ? -1 : 1, flipY ? -1 : 1);
          context.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);
        } else {
          if (toolName === "Image Resizer") {
            const requestedWidth = Number(width);
            const requestedHeight = Number(height);
            if (!Number.isFinite(requestedWidth) || !Number.isFinite(requestedHeight) ||
                requestedWidth < 1 || requestedHeight < 1 || requestedWidth > 12000 || requestedHeight > 12000) {
              throw new Error("Image dimensions must be between 1 and 12,000 pixels.");
            }
            resultWidth = Math.round(requestedWidth);
            resultHeight = Math.round(requestedHeight);
          } else {
            const scalingTool = toolName === "Image Compressor" || toolName === "GIF Compressor" || toolName === "Image Converter";
            if (scalingTool) {
              const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
              resultWidth = Math.max(1, Math.round(bitmap.width * scale));
              resultHeight = Math.max(1, Math.round(bitmap.height * scale));
            }
          }
          ({ canvas } = createCanvas(resultWidth, resultHeight));
          const context = canvas.getContext("2d");
          if (!context) throw new Error("Your browser could not create an image canvas.");

          if (toolName === "Photo Editor") {
            context.filter = `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturation}%) sepia(${Math.max(0, warmth)}%)`;
          } else if (format === "image/jpeg") {
            context.fillStyle = "#ffffff";
            context.fillRect(0, 0, resultWidth, resultHeight);
          }
          context.drawImage(bitmap, 0, 0, resultWidth, resultHeight);

          if (toolName === "Photo Editor" && warmth < 0) {
            context.save();
            context.globalAlpha = Math.min(0.35, Math.abs(warmth) / 200);
            context.fillStyle = "#2c79ba";
            context.fillRect(0, 0, resultWidth, resultHeight);
            context.restore();
          }
          if (toolName === "Photo Editor" && sharpness > 0) {
            const pixels = context.getImageData(0, 0, resultWidth, resultHeight);
            const source = new Uint8ClampedArray(pixels.data);
            const amount = sharpness / 100;
            for (let y = 1; y < resultHeight - 1; y++) {
              for (let x = 1; x < resultWidth - 1; x++) {
                const index = (y * resultWidth + x) * 4;
                for (let channel = 0; channel < 3; channel++) {
                  const center = source[index + channel];
                  const neighbors =
                    source[index - 4 + channel] +
                    source[index + 4 + channel] +
                    source[index - resultWidth * 4 + channel] +
                    source[index + resultWidth * 4 + channel];
                  pixels.data[index + channel] = Math.max(0, Math.min(255, center + amount * (4 * center - neighbors)));
                }
              }
            }
            context.putImageData(pixels, 0, 0);
          }
          if (toolName === "Watermark Image" && watermark.trim()) {
            context.save();
            context.globalAlpha = watermarkOpacity / 100;
            context.fillStyle = watermarkColor;
            context.font = `700 ${watermarkSize}px system-ui, sans-serif`;
            context.textBaseline = "middle";
            if (tileWatermark) {
              context.textAlign = "center";
              for (let y = watermarkSize; y < resultHeight; y += watermarkSize * 2.4) {
                for (let x = watermarkSize; x < resultWidth; x += Math.max(watermarkSize * 5, context.measureText(watermark).width + 30)) {
                  context.fillText(watermark, x, y);
                }
              }
            } else {
              const positions: Record<string, [number, number, CanvasTextAlign]> = {
                "top-left": [24, watermarkSize, "left"],
                "top-right": [resultWidth - 24, watermarkSize, "right"],
                center: [resultWidth / 2, resultHeight / 2, "center"],
                "bottom-left": [24, resultHeight - watermarkSize, "left"],
                "bottom-right": [resultWidth - 24, resultHeight - watermarkSize, "right"],
              };
              const [x, y, align] = positions[watermarkPosition] ?? positions["bottom-right"];
              context.textAlign = align;
              context.shadowColor = "rgba(0,0,0,.45)";
              context.shadowBlur = 4;
              context.fillText(watermark, x, y, resultWidth - 48);
            }
            context.restore();
          }
        }

        bitmap.close();
        const mime = toolName === "Image Rotator" || toolName === "Image Cropper" || toolName === "Passport Photo Maker" || toolName === "Photo Editor" || toolName === "Watermark Image"
          ? format
          : format;
        let blob = await canvasBlob(canvas, mime, quality / 100);
        if (toolName === "Image Compressor" && Number(targetKB) > 0 && mime !== "image/png") {
          const targetBytes = Number(targetKB) * 1024;
          for (let attempt = 0; blob.size > targetBytes && attempt < 6; attempt++) {
            const nextQuality = Math.max(28, quality - (attempt + 1) * 9) / 100;
            blob = await canvasBlob(canvas, mime, nextQuality);
          }
        }
        resultSize = blob.size;
        setOutput({
          blob,
          name: outputName(file.name, MIME_EXTENSION[mime]),
          width: resultWidth,
          height: resultHeight,
        });
      }
      const targetBytes = Number(targetKB) * 1024;
      setMessage(toolName === "Image Compressor" && targetKB.trim() && resultSize > targetBytes
        ? `The smallest result at the selected quality is ${formatBytes(resultSize)}, above your requested target.`
        : "Your file is ready. Review it, then download your copy.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The image could not be processed.");
    } finally {
      setWorking(false);
      setProgress(0);
    }
  }

  async function processBase64() {
    setWorking(true);
    try {
      if (base64Mode === "decode") {
        const value = base64Text.trim();
        if (!value.startsWith("data:image/") || !value.includes(";base64,")) {
          throw new Error("Paste a complete image data URL beginning with data:image/...;base64,.");
        }
        const response = await fetch(value);
        if (!response.ok) throw new Error("The pasted image data could not be decoded.");
        const blob = await response.blob();
        if (!blob.type.startsWith("image/")) throw new Error("The data URL does not contain an image.");
        const bitmap = await createImageBitmap(blob);
        const extension = blob.type === "image/jpeg" ? "jpg" : blob.type.split("/")[1]?.split("+")[0] || "img";
        setOutput({ blob, name: `decoded-image.${extension}`, width: bitmap.width, height: bitmap.height });
        bitmap.close();
        setMessage("Image decoded. Download it from the preview.");
      } else if (file) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        let binary = "";
        for (let offset = 0; offset < bytes.length; offset += 0x8000) {
          binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)));
        }
        const encoded = btoa(binary);
        setBase64Text(`data:${file.type || "application/octet-stream"};base64,${encoded}`);
        setMessage("Image encoded as a data URL.");
      } else {
        throw new Error("Choose an image to encode.");
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Base64 conversion failed.");
    } finally {
      setWorking(false);
    }
  }

  async function processCollage() {
    if (files.length < 2) {
      setError("Choose at least two images for a collage.");
      return;
    }
    setWorking(true);
    setError("");
    setMessage("");
    setOutput(null);
    try {
      const bitmaps = await Promise.all(files.map(openImage));
      const columns = Math.max(1, Math.min(6, collageColumns));
      const rows = Math.ceil(bitmaps.length / columns);
      const cellWidth = 600;
      const cellHeight = 450;
      const gap = Math.max(0, Math.min(60, collageGap));
      const canvasWidth = columns * cellWidth + (columns + 1) * gap;
      const canvasHeight = rows * cellHeight + (rows + 1) * gap;
      const { canvas, context } = createCanvas(canvasWidth, canvasHeight);
      context.fillStyle = collageBackground;
      context.fillRect(0, 0, canvasWidth, canvasHeight);
      bitmaps.forEach((bitmap, index) => {
        const x = gap + (index % columns) * cellWidth;
        const y = gap + Math.floor(index / columns) * cellHeight;
        const scale = Math.max(cellWidth / bitmap.width, cellHeight / bitmap.height);
        const drawWidth = bitmap.width * scale;
        const drawHeight = bitmap.height * scale;
        context.save();
        context.beginPath();
        context.rect(x, y, cellWidth, cellHeight);
        context.clip();
        context.drawImage(bitmap, x + (cellWidth - drawWidth) / 2, y + (cellHeight - drawHeight) / 2, drawWidth, drawHeight);
        context.restore();
        bitmap.close();
      });
      const blob = await canvasBlob(canvas, format, quality / 100);
      setOutput({ blob, name: "photo-collage." + MIME_EXTENSION[format], width: canvasWidth, height: canvasHeight });
      setMessage("Your collage is ready to download.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The collage could not be created.");
    } finally {
      setWorking(false);
    }
  }

  async function sampleColor(event: React.MouseEvent<HTMLCanvasElement>) {
    const canvas = event.currentTarget;
    const rect = canvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(canvas.width - 1, Math.floor(((event.clientX - rect.left) / rect.width) * canvas.width)));
    const y = Math.max(0, Math.min(canvas.height - 1, Math.floor(((event.clientY - rect.top) / rect.height) * canvas.height)));
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return;
    const [red, green, blue] = context.getImageData(x, y, 1, 1).data;
    const hex = `#${[red, green, blue].map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
    setSample(`${hex.toUpperCase()} · rgb(${red}, ${green}, ${blue}) · ${hslFromRgb(red, green, blue)}`);
  }

  const accept = toolName === "GIF Compressor" ? "image/gif,.gif" : "image/*";
  const hasPreview = file && sourceUrl;

  return (
    <ToolShell title={toolName} onReset={reset} wide>
      <div className="suite-workspace">
        <div className="suite-workspace-intro">
          <div>
            <span className="suite-eyebrow">IMAGE STUDIO · PRIVATE BY DESIGN</span>
            <p>{imageTitles[toolName]}</p>
          </div>
          <span className="suite-local-badge">Files stay in your browser</span>
        </div>

        <div className="suite-grid">
          <section className="suite-card">
            <h3>{toolName === "Photo Collage Maker" ? "Choose your photos" : "Source image"}</h3>
            {toolName === "Photo Collage Maker" ? (
              <>
                <label className="suite-drop">
                  <span className="suite-drop-icon" aria-hidden="true">＋</span>
                  <strong>{files.length ? `${files.length} photos selected` : "Select 2–20 images"}</strong>
                  <small>Images are arranged into a grid and processed locally.</small>
                  <input type="file" accept="image/*" multiple onChange={(event) => {
                    const selected = Array.from(event.currentTarget.files ?? []).slice(0, 20);
                    setFiles(selected);
                    setError("");
                    setOutput(null);
                  }} />
                </label>
                {files.length > 0 && <p className="suite-muted">{files.map((item) => item.name).join(" · ")}</p>}
              </>
            ) : toolName === "Image to Base64" && base64Mode === "decode" ? (
              <label className="suite-field">
                <span>Image data URL</span>
                <textarea className="tool-input suite-code-input" value={base64Text} onChange={(event) => setBase64Text(event.target.value)} placeholder="data:image/png;base64,..." rows={7} />
              </label>
            ) : toolName !== "Image to Base64" || base64Mode === "encode" ? (
              <>
                <label className="suite-drop">
                  <span className="suite-drop-icon" aria-hidden="true">＋</span>
                  <strong>{file?.name ?? "Choose or drop an image"}</strong>
                  <small>{file ? inputSummary : "PNG, JPEG, WebP, GIF or other browser-supported image · up to 100 MB"}</small>
                  <input type="file" accept={accept} onChange={(event) => {
                    const selected = event.currentTarget.files?.[0] ?? null;
                    setFile(selected);
                    setOutput(null);
                    setError("");
                    setMessage("");
                    if (selected) {
                      void createImageBitmap(selected).then((bitmap) => {
                        setWidth(String(bitmap.width));
                        setHeight(String(bitmap.height));
                        setCropWidth(String(bitmap.width));
                        setCropHeight(String(bitmap.height));
                        bitmap.close();
                      }).catch((caught: unknown) => {
                        setError(caught instanceof Error ? `Image preview is unavailable: ${caught.message}` : "The selected file could not be previewed.");
                      });
                    }
                  }} />
                </label>
                {hasPreview && (
                  <div className="suite-image-preview">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={sourceUrl} alt={`Source image: ${file.name}`} />
                    <span>{file.name} · {formatBytes(file.size)}</span>
                  </div>
                )}
              </>
            ) : (
              <p className="suite-muted">Select an image file to encode it.</p>
            )}

            {toolName === "Image Color Picker" && hasPreview && (
              <div className="suite-color-sampler">
                <p className="suite-muted">Click the image to sample a pixel. Exact source pixels are preserved.</p>
                <canvas
                  width={1200}
                  height={800}
                  className="suite-sample-canvas"
                  ref={(canvas) => {
                    if (!canvas || !sourceUrl) return;
                    const image = new Image();
                    image.onload = () => {
                      canvas.width = image.naturalWidth;
                      canvas.height = image.naturalHeight;
                      canvas.getContext("2d")?.drawImage(image, 0, 0);
                    };
                    image.src = sourceUrl;
                  }}
                  onClick={(event) => void sampleColor(event)}
                  aria-label="Click to sample a color from the image"
                />
                {sample && (
                  <div className="suite-color-result">
                    <span style={{ background: sample.split(" · ")[0] }} />
                    <code>{sample}</code>
                    <button type="button" className="tool-secondary-button" onClick={() => void copyText(sample.split(" · ")[0]).then(() => setMessage("HEX color copied.")).catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Could not copy color."))}>Copy HEX</button>
                  </div>
                )}
              </div>
            )}
          </section>

          <section className="suite-card">
            <h3>Settings</h3>
            {(toolName === "Image Resizer" || toolName === "Image Compressor" || toolName === "Image Converter" || toolName === "GIF Compressor") && (
              <>
                {(toolName === "Image Resizer" || toolName === "Image Compressor" || toolName === "GIF Compressor" || toolName === "Image Converter") && (
                  <label className="suite-field">
                    <span>{toolName === "Image Resizer" ? "Maximum width" : "Maximum longest edge (pixels)"}</span>
                    <input className="tool-input" type="number" min="1" max="12000" value={toolName === "Image Resizer" ? width : maxDimension} onChange={(event) => {
                      if (toolName === "Image Resizer") {
                        setWidth(event.target.value);
                        if (keepRatio && file) {
                          const nextWidth = Number(event.target.value);
                          const sourceWidth = Number(width);
                          const sourceHeight = Number(height);
                          if (nextWidth > 0 && sourceWidth > 0 && sourceHeight > 0) {
                            setHeight(String(Math.round(nextWidth * sourceHeight / sourceWidth)));
                          }
                        }
                      } else setMaxDimension(Number(event.target.value));
                    }} />
                  </label>
                )}
                {toolName === "Image Resizer" && (
                  <>
                    <label className="suite-field">
                      <span>Height (pixels)</span>
                      <input className="tool-input" type="number" min="1" max="12000" value={height} onChange={(event) => {
                        setHeight(event.target.value);
                        if (keepRatio && file) {
                          const nextHeight = Number(event.target.value);
                          const sourceWidth = Number(width);
                          const sourceHeight = Number(height);
                          if (nextHeight > 0 && sourceWidth > 0 && sourceHeight > 0) {
                            setWidth(String(Math.round(nextHeight * sourceWidth / sourceHeight)));
                          }
                        }
                      }} />
                    </label>
                    <label className="suite-check"><input type="checkbox" checked={keepRatio} onChange={(event) => setKeepRatio(event.target.checked)} /> Keep the current aspect ratio</label>
                  </>
                )}
                {toolName === "Image Compressor" && (
                  <>
                    <label className="suite-field">
                      <span>Target file size (KB, optional)</span>
                      <input className="tool-input" type="number" min="1" max="100000" value={targetKB} onChange={(event) => setTargetKB(event.target.value)} placeholder="Leave blank for quality-based compression" />
                    </label>
                    <label className="suite-field">
                      <span>Quality <b>{quality}%</b></span>
                      <input type="range" min="20" max="100" value={quality} onChange={(event) => setQuality(Number(event.target.value))} />
                    </label>
                  </>
                )}
                {toolName === "GIF Compressor" && (
                  <label className="suite-field">
                    <span>Palette colors</span>
                    <select className="tool-input" value={gifColors} onChange={(event) => setGifColors(Number(event.target.value))}>
                      {[32, 64, 128, 256].map((colors) => <option key={colors} value={colors}>{colors} colors</option>)}
                    </select>
                  </label>
                )}
                {toolName !== "GIF Compressor" && (
                  <label className="suite-field">
                    <span>Output format</span>
                    <select className="tool-input" value={format} onChange={(event) => setFormat(event.target.value as ImageFormat)}>
                      <option value="image/webp">WebP · smaller, modern</option>
                      <option value="image/jpeg">JPEG · widely compatible</option>
                      <option value="image/png">PNG · lossless</option>
                    </select>
                  </label>
                )}
                {format !== "image/png" && toolName !== "GIF Compressor" && (
                  <label className="suite-field">
                    <span>Quality <b>{quality}%</b></span>
                    <input type="range" min="20" max="100" value={quality} onChange={(event) => setQuality(Number(event.target.value))} />
                  </label>
                )}
              </>
            )}

            {toolName === "Image Cropper" && (
              <>
                <label className="suite-field">
                  <span>Crop aspect ratio</span>
                  <select className="tool-input" value={cropRatio} onChange={(event) => setCropRatio(event.target.value)}>
                    <option value="free">Free crop</option><option value="1:1">Square · 1:1</option><option value="4:3">Classic · 4:3</option><option value="16:9">Widescreen · 16:9</option><option value="3:2">Photo · 3:2</option>
                  </select>
                </label>
                <div className="suite-two-fields">
                  {[
                    ["Left", cropX, setCropX], ["Top", cropY, setCropY],
                    ["Width", cropWidth, setCropWidth], ["Height", cropHeight, setCropHeight],
                  ].map(([label, value, setter]) => (
                    <label className="suite-field" key={String(label)}>
                      <span>{String(label)} (px)</span>
                      <input className="tool-input" type="number" min="0" value={String(value)} onChange={(event) => (setter as (value: string) => void)(event.target.value)} />
                    </label>
                  ))}
                </div>
                <p className="suite-muted">Enter crop coordinates relative to the image's top-left corner. Cropping is clamped to the image bounds.</p>
              </>
            )}

            {toolName === "Passport Photo Maker" && (
              <>
                <label className="suite-field"><span>Photo size preset</span>
                  <select className="tool-input" value={passportPreset} onChange={(event) => setPassportPreset(event.target.value)}>
                    <option value="35x45">35 × 45 mm · common passport size</option><option value="2x2">2 × 2 in · common US format</option><option value="50x50">50 × 50 mm · square format</option>
                  </select>
                </label>
                <label className="suite-field"><span>Background color</span><input className="tool-input" type="color" value={passportBackground} onChange={(event) => setPassportBackground(event.target.value)} /></label>
                <label className="suite-check"><input type="checkbox" checked={passportSheet} onChange={(event) => setPassportSheet(event.target.checked)} /> Create a 2 × 3 print sheet</label>
                <p className="suite-muted">This tool center-crops and sizes your photo. It does not verify face position, shadows, or official government requirements.</p>
                <label className="suite-field"><span>Output format</span><select className="tool-input" value={format} onChange={(event) => setFormat(event.target.value as ImageFormat)}><option value="image/jpeg">JPEG</option><option value="image/png">PNG</option><option value="image/webp">WebP</option></select></label>
              </>
            )}

            {toolName === "Photo Editor" && (
              <>
                {[
                  ["Brightness", brightness, setBrightness, 0, 200],
                  ["Contrast", contrast, setContrast, 0, 200],
                  ["Saturation", saturation, setSaturation, 0, 200],
                  ["Warmth / tint", warmth, setWarmth, -100, 100],
                  ["Sharpen", sharpness, setSharpness, 0, 100],
                ].map(([label, value, setter, min, max]) => (
                  <label className="suite-field" key={String(label)}>
                    <span>{String(label)} <b>{Number(value)}</b></span>
                    <input type="range" min={Number(min)} max={Number(max)} value={Number(value)} onChange={(event) => (setter as (value: number) => void)(Number(event.target.value))} />
                  </label>
                ))}
                <label className="suite-field"><span>Export format</span><select className="tool-input" value={format} onChange={(event) => setFormat(event.target.value as ImageFormat)}><option value="image/jpeg">JPEG</option><option value="image/webp">WebP</option><option value="image/png">PNG</option></select></label>
              </>
            )}

            {toolName === "Image Rotator" && (
              <>
                <label className="suite-field"><span>Rotation</span><select className="tool-input" value={rotation} onChange={(event) => setRotation(Number(event.target.value))}><option value={0}>No rotation</option><option value={90}>90° clockwise</option><option value={180}>180°</option><option value={270}>90° counterclockwise</option></select></label>
                <label className="suite-check"><input type="checkbox" checked={flipX} onChange={(event) => setFlipX(event.target.checked)} /> Flip horizontally</label>
                <label className="suite-check"><input type="checkbox" checked={flipY} onChange={(event) => setFlipY(event.target.checked)} /> Flip vertically</label>
                <label className="suite-field"><span>Output format</span><select className="tool-input" value={format} onChange={(event) => setFormat(event.target.value as ImageFormat)}><option value="image/jpeg">JPEG</option><option value="image/png">PNG</option><option value="image/webp">WebP</option></select></label>
              </>
            )}

            {toolName === "Watermark Image" && (
              <>
                <label className="suite-field"><span>Watermark text</span><input className="tool-input" maxLength={100} value={watermark} onChange={(event) => setWatermark(event.target.value)} /></label>
                <div className="suite-two-fields">
                  <label className="suite-field"><span>Text color</span><input className="tool-input" type="color" value={watermarkColor} onChange={(event) => setWatermarkColor(event.target.value)} /></label>
                  <label className="suite-field"><span>Font size</span><input className="tool-input" type="number" min="12" max="300" value={watermarkSize} onChange={(event) => setWatermarkSize(Number(event.target.value))} /></label>
                  <label className="suite-field"><span>Opacity · {watermarkOpacity}%</span><input type="range" min="10" max="100" value={watermarkOpacity} onChange={(event) => setWatermarkOpacity(Number(event.target.value))} /></label>
                  <label className="suite-field"><span>Position</span><select className="tool-input" value={watermarkPosition} onChange={(event) => setWatermarkPosition(event.target.value)}>{["top-left", "top-right", "center", "bottom-left", "bottom-right"].map((position) => <option key={position} value={position}>{position.replace("-", " ")}</option>)}</select></label>
                </div>
                <label className="suite-check"><input type="checkbox" checked={tileWatermark} onChange={(event) => setTileWatermark(event.target.checked)} /> Repeat as a tiled watermark</label>
                <label className="suite-field"><span>Output format</span><select className="tool-input" value={format} onChange={(event) => setFormat(event.target.value as ImageFormat)}><option value="image/jpeg">JPEG</option><option value="image/png">PNG</option><option value="image/webp">WebP</option></select></label>
              </>
            )}

            {toolName === "Image Color Picker" && <p className="suite-muted">Upload a file, then click anywhere on the preview to read the exact pixel color.</p>}

            {toolName === "Image to Base64" && (
              <>
                <div className="suite-segment">
                  <button type="button" className={base64Mode === "encode" ? "is-active" : ""} onClick={() => setBase64Mode("encode")}>Encode image</button>
                  <button type="button" className={base64Mode === "decode" ? "is-active" : ""} onClick={() => setBase64Mode("decode")}>Decode data URL</button>
                </div>
                <p className="suite-muted">Large images create very long strings. Encoding happens locally in your browser.</p>
              </>
            )}

            {toolName === "Photo Collage Maker" && (
              <>
                <label className="suite-field"><span>Columns</span><input className="tool-input" type="number" min="1" max="6" value={collageColumns} onChange={(event) => setCollageColumns(Math.max(1, Math.min(6, Number(event.target.value))))} /></label>
                <label className="suite-field"><span>Space between photos</span><input className="tool-input" type="number" min="0" max="60" value={collageGap} onChange={(event) => setCollageGap(Math.max(0, Math.min(60, Number(event.target.value))))} /></label>
                <label className="suite-field"><span>Canvas background</span><input className="tool-input" type="color" value={collageBackground} onChange={(event) => setCollageBackground(event.target.value)} /></label>
                <label className="suite-field"><span>Export format</span><select className="tool-input" value={format} onChange={(event) => setFormat(event.target.value as ImageFormat)}><option value="image/jpeg">JPEG</option><option value="image/webp">WebP</option><option value="image/png">PNG</option></select></label>
              </>
            )}

            {toolName === "GIF Compressor" && (
              <p className="suite-muted">Animated GIF support depends on the browser's WebCodecs ImageDecoder API. Frame delays and looping are retained as closely as possible.</p>
            )}

            {toolName === "Image to Base64" && base64Mode === "encode" && base64Text && (
              <>
                <label className="suite-field"><span>Data URL · {base64Text.length.toLocaleString()} characters</span><textarea className="tool-input suite-code-input" readOnly value={base64Text} rows={7} /></label>
                <div className="suite-actions">
                  <button type="button" className="tool-secondary-button" onClick={() => void copyText(base64Text).then(() => setMessage("Data URL copied.")).catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Could not copy."))}>Copy data URL</button>
                  <button type="button" className="tool-secondary-button" onClick={() => downloadBlob(new Blob([base64Text], { type: "text/plain;charset=utf-8" }), "image-data-url.txt")}>Download text</button>
                </div>
              </>
            )}
          </section>
        </div>

        <div className="suite-actions suite-main-actions">
          {toolName !== "Image Color Picker" && (
            <button type="button" className="btn" onClick={() => void processImage()} disabled={working}>
              {working ? (toolName === "GIF Compressor" ? `Compressing ${progress}%` : "Processing…") : toolName === "GIF Compressor" ? "Compress animated GIF" : "Process image"}
            </button>
          )}
          {output && <button type="button" className="tool-secondary-button" onClick={() => downloadBlob(output.blob, output.name)}>Download {output.name}</button>}
        </div>

        {(error || message) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || message}</p>}

        {output && outputUrl && (
          <section className="suite-output">
            <div className="suite-output-heading">
              <div><span className="suite-eyebrow">READY TO SAVE</span><h3>Preview your result</h3></div>
              <strong>{formatBytes(output.blob.size)} · {output.width} × {output.height}px</strong>
            </div>
            <div className="suite-output-preview">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={outputUrl} alt="Processed image preview" />
            </div>
            <div className="suite-actions">
              <button type="button" className="btn" onClick={() => downloadBlob(output.blob, output.name)}>Download image</button>
              {file && toolName === "Image Compressor" && <span className="suite-muted">{formatBytes(file.size)} → {formatBytes(output.blob.size)} ({Math.max(0, Math.round((1 - output.blob.size / file.size) * 100))}% smaller)</span>}
            </div>
          </section>
        )}

        {toolName === "Photo Collage Maker" && files.length > 0 && (
          <section className="suite-collage-preview" aria-label="Selected photos">
            {files.map((item) => <span key={`${item.name}-${item.lastModified}`}>{item.name}</span>)}
          </section>
        )}
      </div>
      <style jsx global>{`
        .suite-workspace{display:grid;gap:18px;min-width:0}
        .suite-workspace-intro,.suite-output-heading{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}
        .suite-eyebrow{display:block;color:var(--accent);font-size:10px;font-weight:800;letter-spacing:.11em}
        .suite-workspace-intro p{max-width:760px;margin:6px 0 0;color:var(--text-muted);font-size:13px;line-height:1.55}
        .suite-local-badge{border:1px solid rgba(255,90,31,.2);border-radius:999px;padding:7px 10px;color:#a84424;background:#fff6f1;font-size:11px;font-weight:700}
        .suite-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
        .suite-card,.suite-output{min-width:0;padding:18px;border:1px solid #e6eaf0;border-radius:16px;background:linear-gradient(145deg,#fff,#fbfcfe);box-shadow:0 6px 18px rgba(23,32,51,.035)}
        .suite-card h3,.suite-output h3{margin:0 0 14px;color:#172033;font-size:15px;letter-spacing:-.02em}
        .suite-drop{position:relative;display:grid;justify-items:center;gap:7px;padding:24px 16px;border:1.5px dashed #cfd6e1;border-radius:14px;background:#fbfcfe;text-align:center;cursor:pointer}
        .suite-drop:hover{border-color:var(--accent);background:#fff8f4}
        .suite-drop input{position:absolute;width:1px;height:1px;opacity:0}
        .suite-drop:focus-within{outline:2px solid var(--accent);outline-offset:3px}
        .suite-drop-icon{display:grid;place-items:center;width:40px;height:40px;border-radius:12px;color:var(--accent);background:#fff0e8;font-size:24px}
        .suite-drop strong{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px}
        .suite-drop small,.suite-muted{color:var(--text-muted);font-size:11px;line-height:1.5}
        .suite-image-preview,.suite-output-preview{display:grid;justify-items:center;gap:8px;margin-top:14px}
        .suite-image-preview img,.suite-output-preview img{display:block;max-width:100%;max-height:420px;object-fit:contain;border:1px solid #e7ebf1;border-radius:12px;background:repeating-conic-gradient(#f4f6f9 0% 25%,#fff 0% 50%) 50%/20px 20px}
        .suite-image-preview span{max-width:100%;overflow-wrap:anywhere;color:var(--text-muted);font-size:11px}
        .suite-field{display:grid;gap:6px;margin:0 0 12px;color:#303b50;font-size:12px;font-weight:700}
        .suite-field b{float:right;color:var(--accent)}
        .suite-field .tool-input{width:100%;min-width:0}
        .suite-field input[type=range]{width:100%;accent-color:var(--accent)}
        .suite-field input[type=color]{height:44px;padding:4px}
        .suite-two-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 12px}
        .suite-check{display:flex;align-items:center;gap:8px;margin:10px 0;color:#39465c;font-size:12px}
        .suite-check input{accent-color:var(--accent)}
        .suite-segment{display:flex;gap:6px;margin:0 0 14px}
        .suite-segment button{flex:1;min-height:38px;border:1px solid #e1e6ed;border-radius:9px;background:#fff;font-size:11px;cursor:pointer}
        .suite-segment button.is-active{border-color:var(--accent);color:#a84424;background:#fff4ee;font-weight:700}
        .suite-code-input{font-family:ui-monospace,SFMono-Regular,Consolas,monospace!important;font-size:11px!important;overflow-wrap:anywhere;resize:vertical}
        .suite-sample-canvas{display:block;width:100%;max-height:360px;object-fit:contain;border:1px solid #e4e9f0;border-radius:12px;cursor:crosshair}
        .suite-color-result{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:12px}
        .suite-color-result>span{width:28px;height:28px;border:1px solid #ccd3de;border-radius:8px}
        .suite-color-result code{flex:1;min-width:150px;font-size:11px}
        .suite-actions{display:flex;align-items:center;gap:9px;flex-wrap:wrap}
        .suite-main-actions{padding:0 2px}
        .suite-message{margin:0;padding:11px 13px;border:1px solid rgba(255,90,31,.2);border-radius:11px;color:#8f3a18;background:#fff7f2;font-size:12px}
        .suite-message.is-error{border-color:#f0c4c0;color:#a3261c;background:#fff5f4}
        .suite-output{display:grid;gap:12px}
        .suite-output-heading{align-items:flex-end}
        .suite-output-heading h3{margin:5px 0 0}
        .suite-output-heading>strong{color:var(--text-muted);font-size:11px}
        .suite-collage-preview{display:flex;gap:7px;flex-wrap:wrap}
        .suite-collage-preview span{padding:5px 8px;border-radius:999px;background:#f3f5f8;color:#4b5565;font-size:10px}
        @media(max-width:720px){.suite-grid{grid-template-columns:1fr}.suite-card,.suite-output{padding:14px}.suite-output-heading{align-items:flex-start}}
      `}</style>
    </ToolShell>
  );
}
