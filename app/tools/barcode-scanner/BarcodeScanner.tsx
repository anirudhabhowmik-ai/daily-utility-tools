
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BrowserMultiFormatReader } from "@zxing/browser";
import { BarcodeFormat } from "@zxing/library";
import ToolShell from "../ToolShell";

type ScanRecord = {
  id: string;
  text: string;
  format: string;
  date: string;
};

const HISTORY_KEY = "toolsab-barcode-scanner-history-v1";

function getFormatName(format: BarcodeFormat) {
  const name = BarcodeFormat[format] || String(format);
  return name.replace(/_/g, " ");
}

function getContentType(value: string) {
  const text = value.trim();

  if (/^https?:\/\//i.test(text)) return "Website URL";
  if (/^mailto:/i.test(text)) return "Email address";
  if (/^tel:/i.test(text)) return "Phone number";
  if (/^WIFI:/i.test(text)) return "Wi-Fi information";
  if (/^BEGIN:VCARD/i.test(text)) return "Contact information";
  if (/^\d{8,14}$/.test(text)) return "Numeric code";
  return "Text or product data";
}

function isWebUrl(value: string) {
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

export default function BarcodeScanner() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const controlsRef = useRef<{ stop: () => void } | null>(null);
  const readerRef = useRef<BrowserMultiFormatReader | null>(null);
  const handledRef = useRef(false);
  const previewRef = useRef<string | null>(null);

  const [mode, setMode] = useState<"camera" | "upload">("camera");
  const [isScanning, setIsScanning] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [isDecoding, setIsDecoding] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [result, setResult] = useState("");
  const [format, setFormat] = useState("");
  const [history, setHistory] = useState<ScanRecord[]>([]);
  const [cameras, setCameras] = useState<{ deviceId: string; label: string }[]>([]);
  const [selectedCamera, setSelectedCamera] = useState("");
  const [previewUrl, setPreviewUrl] = useState("");

  useEffect(() => {
    try {
      const saved = localStorage.getItem(HISTORY_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) setHistory(parsed);
      }
    } catch {
      // Ignore invalid saved history.
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
    } catch {
      setNotice("Browser storage is unavailable. Your current result is still available.");
    }
  }, [history]);

  const stopCamera = useCallback(() => {
    try {
      controlsRef.current?.stop();
    } catch {
      // Camera may already be stopped.
    }

    controlsRef.current = null;
    setIsScanning(false);
  }, []);

  useEffect(() => {
    return () => {
      try {
        controlsRef.current?.stop();
      } catch {
        // Ignore cleanup errors.
      }

      if (previewRef.current) {
        URL.revokeObjectURL(previewRef.current);
      }
    };
  }, []);

  const saveResult = useCallback((text: string, barcodeFormat: string) => {
    const cleanText = text.trim();
    if (!cleanText) return;

    setResult(cleanText);
    setFormat(barcodeFormat);
    setNotice("Barcode scanned successfully.");

    setHistory((current) => {
      if (current.some((item) => item.text === cleanText && item.format === barcodeFormat)) {
        return current;
      }

      return [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          text: cleanText,
          format: barcodeFormat,
          date: new Date().toISOString(),
        },
        ...current,
      ].slice(0, 50);
    });
  }, []);

  const startCamera = async (requestedDeviceId?: string) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Camera access is not supported by this browser. Try uploading a barcode image.");
      return;
    }

    stopCamera();
    setError("");
    setNotice("");
    setIsStarting(true);
    handledRef.current = false;

    try {
      const devices = await navigator.mediaDevices.enumerateDevices();

      const availableCameras = devices
        .filter((device) => device.kind === "videoinput")
        .map((device, index) => ({
          deviceId: device.deviceId,
          label: device.label || `Camera ${index + 1}`,
        }));

      setCameras(availableCameras);

      const preferredCamera =
        requestedDeviceId ||
        selectedCamera ||
        availableCameras.find((camera) => /back|rear|environment/i.test(camera.label))?.deviceId ||
        availableCameras[0]?.deviceId;

      const reader = new BrowserMultiFormatReader();
      readerRef.current = reader;

      if (!videoRef.current) {
        throw new Error("Camera preview is not ready. Please try again.");
      }

      const controls = await reader.decodeFromVideoDevice(
        preferredCamera || undefined,
        videoRef.current,
        (decoded, _scanError) => {
          if (decoded && !handledRef.current) {
            handledRef.current = true;

            const decodedFormat = getFormatName(decoded.getBarcodeFormat());
            saveResult(decoded.getText(), decodedFormat);
            stopCamera();
          }
        }
      );

      controlsRef.current = controls;
      setIsScanning(true);

      if (preferredCamera) setSelectedCamera(preferredCamera);
    } catch (err) {
      const cameraError = err as Error;

      if (
        cameraError.name === "NotAllowedError" ||
        cameraError.name === "PermissionDeniedError"
      ) {
        setError("Camera permission was denied. Allow camera access in your browser settings.");
      } else if (
        cameraError.name === "NotFoundError" ||
        cameraError.name === "DevicesNotFoundError"
      ) {
        setError("No camera was found. You can upload a barcode image instead.");
      } else {
        setError(cameraError.message || "Unable to start the camera. Please try again.");
      }

      stopCamera();
    } finally {
      setIsStarting(false);
    }
  };

  const handleCameraChange = (deviceId: string) => {
    setSelectedCamera(deviceId);
    if (isScanning) {
      startCamera(deviceId);
    }
  };

  const scanImage = async (file?: File) => {
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      setNotice("Please select a valid image file.");
      return;
    }

    if (file.size > 15 * 1024 * 1024) {
      setNotice("Please select an image smaller than 15 MB.");
      return;
    }

    stopCamera();
    setResult("");
    setFormat("");
    setNotice("");
    setError("");
    setIsDecoding(true);

    if (previewRef.current) {
      URL.revokeObjectURL(previewRef.current);
    }

    const objectUrl = URL.createObjectURL(file);
    previewRef.current = objectUrl;
    setPreviewUrl(objectUrl);

    try {
      const reader = new BrowserMultiFormatReader();
      const decoded = await reader.decodeFromImageUrl(objectUrl);

      saveResult(
        decoded.getText(),
        getFormatName(decoded.getBarcodeFormat())
      );
    } catch {
      setNotice(
        "No supported barcode was detected. Try a sharper image with the complete barcode visible."
      );
    } finally {
      setIsDecoding(false);
    }
  };

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setNotice("Copied to clipboard.");
    } catch {
      setNotice("Unable to copy automatically. Please select the result and copy it.");
    }
  };

  const downloadText = (text: string) => {
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");

    anchor.href = url;
    anchor.download = "toolsab-barcode-result.txt";
    anchor.click();

    URL.revokeObjectURL(url);
  };

  const openWebsite = (url: string) => {
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const loadHistory = (item: ScanRecord) => {
    stopCamera();
    setResult(item.text);
    setFormat(item.format);
    setMode("upload");
    setNotice("Saved scan loaded.");
  };

  const clearHistory = () => {
    if (!history.length) return;
    setHistory([]);
    setNotice("Scan history cleared.");
  };

  const reset = () => {
    stopCamera();
    setResult("");
    setFormat("");
    setNotice("");
    setError("");
    setPreviewUrl("");

    if (previewRef.current) {
      URL.revokeObjectURL(previewRef.current);
      previewRef.current = null;
    }

    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  return (
    <ToolShell title="Barcode Scanner" onReset={reset} wide>
      <div className="bcs">
        <div className="bcs-intro">
          <div className="bcs-intro-icon">▥</div>
          <div className="bcs-intro-copy">
            <h2>Scan barcodes instantly</h2>
            <p>
              Read product barcodes and QR codes using your camera or an
              uploaded image.
            </p>
          </div>
          <span className="bcs-private"><i /> Browser-based</span>
        </div>

        <div className="bcs-tabs">
          <button
            type="button"
            className={mode === "camera" ? "active" : ""}
            onClick={() => {
              setMode("camera");
              setNotice("");
            }}
          >
            <span>⌖</span> Live camera
          </button>
          <button
            type="button"
            className={mode === "upload" ? "active" : ""}
            onClick={() => {
              stopCamera();
              setMode("upload");
              setNotice("");
            }}
          >
            <span>↑</span> Upload image
          </button>
        </div>

        <div className="bcs-grid">
          <section className="bcs-panel">
            <div className="bcs-panel-heading">
              <div>
                <h3>{mode === "camera" ? "Camera scanner" : "Scan from image"}</h3>
                <p>
                  {mode === "camera"
                    ? "Position the barcode inside the camera view."
                    : "Select an image containing a barcode."}
                </p>
              </div>
              <span className={`bcs-status ${isScanning ? "live" : ""}`}>
                <i /> {isScanning ? "Scanning" : isDecoding ? "Reading" : "Ready"}
              </span>
            </div>

            {mode === "camera" ? (
              <>
                <div className="bcs-camera">
                  <video
                    ref={videoRef}
                    autoPlay
                    muted
                    playsInline
                    className={isScanning ? "visible" : ""}
                  />

                  {!isScanning && (
                    <div className="bcs-camera-placeholder">
                      <div className="bcs-camera-symbol">▥</div>
                      <strong>Camera preview</strong>
                      <span>Start the camera to scan a barcode.</span>
                    </div>
                  )}

                  {isScanning && (
                    <div className="bcs-target" aria-hidden="true">
                      <span className="bcs-target-line" />
                    </div>
                  )}
                </div>

                {cameras.length > 1 && (
                  <div className="bcs-camera-select">
                    <label htmlFor="bcs-camera">Camera</label>
                    <select
                      id="bcs-camera"
                      value={selectedCamera}
                      onChange={(event) => handleCameraChange(event.target.value)}
                    >
                      {cameras.map((camera) => (
                        <option key={camera.deviceId} value={camera.deviceId}>
                          {camera.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {error && <div className="bcs-error">{error}</div>}

                <div className="bcs-actions">
                  {!isScanning ? (
                    <button
                      type="button"
                      className="bcs-primary"
                      onClick={() => startCamera()}
                      disabled={isStarting}
                    >
                      {isStarting ? "Starting camera…" : "Start camera"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="bcs-stop"
                      onClick={stopCamera}
                    >
                      Stop scanning
                    </button>
                  )}
                </div>

                <p className="bcs-hint">
                  Camera access requires permission. HTTPS is required on
                  deployed websites.
                </p>
              </>
            ) : (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif,image/bmp"
                  className="bcs-hidden"
                  onChange={(event) => scanImage(event.target.files?.[0])}
                />

                <button
                  type="button"
                  className="bcs-upload"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isDecoding}
                >
                  {previewUrl ? (
                    <img src={previewUrl} alt="Selected barcode image" />
                  ) : (
                    <>
                      <span className="bcs-upload-icon">↑</span>
                      <strong>
                        {isDecoding ? "Reading image…" : "Choose barcode image"}
                      </strong>
                      <span>PNG, JPG, JPEG, WebP, GIF or BMP · Max 15 MB</span>
                    </>
                  )}
                </button>

                <div className="bcs-actions">
                  <button
                    type="button"
                    className="bcs-primary"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isDecoding}
                  >
                    {isDecoding ? "Scanning image…" : "Select image"}
                  </button>
                </div>

                <p className="bcs-hint">
                  Image decoding happens locally in your browser. Your image
                  is not uploaded to a server.
                </p>
              </>
            )}
          </section>

          <section className="bcs-panel">
            <div className="bcs-panel-heading">
              <div>
                <h3>Decoded result</h3>
                <p>Your barcode information appears here.</p>
              </div>
              {result && <span className="bcs-done">✓ Scanned</span>}
            </div>

            {result ? (
              <div className="bcs-result">
                <div className="bcs-info-row">
                  <div className="bcs-info-icon">▤</div>
                  <div>
                    <small>Barcode format</small>
                    <strong>{format || "Barcode"}</strong>
                  </div>
                </div>

                <div className="bcs-info-row">
                  <div className="bcs-info-icon">Aa</div>
                  <div>
                    <small>Content type</small>
                    <strong>{getContentType(result)}</strong>
                  </div>
                </div>

                <div className="bcs-decoded">
                  <label>Decoded content</label>
                  <div>{result}</div>
                </div>

                {isWebUrl(result) && (
                  <div className="bcs-warning">
                    <strong>Check this link before opening</strong>
                    <span>
                      Only visit websites you recognize and trust.
                    </span>
                  </div>
                )}

                <div className="bcs-result-actions">
                  <button
                    type="button"
                    className="bcs-primary"
                    onClick={() => copyText(result)}
                  >
                    Copy result
                  </button>
                  <button
                    type="button"
                    className="bcs-secondary"
                    onClick={() => downloadText(result)}
                  >
                    Download TXT
                  </button>
                  {isWebUrl(result) && (
                    <button
                      type="button"
                      className="bcs-secondary"
                      onClick={() => openWebsite(result)}
                    >
                      Open website ↗
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="bcs-empty">
                <div className="bcs-empty-icon">▥</div>
                <strong>No barcode scanned yet</strong>
                <span>
                  Start your camera or upload an image to see the decoded
                  information.
                </span>
              </div>
            )}

            {notice && (
              <div className="bcs-notice" role="status">
                {notice}
              </div>
            )}
          </section>
        </div>

        <section className="bcs-history">
          <div className="bcs-history-heading">
            <div>
              <h3>Recent scans</h3>
              <p>Your latest 50 scans are saved in this browser.</p>
            </div>
            <button
              type="button"
              className="bcs-clear"
              disabled={!history.length}
              onClick={clearHistory}
            >
              Clear history
            </button>
          </div>

          {history.length ? (
            <div className="bcs-history-list">
              {history.map((item) => (
                <div className="bcs-history-item" key={item.id}>
                  <div className="bcs-history-icon">▥</div>
                  <button
                    type="button"
                    className="bcs-history-info"
                    onClick={() => loadHistory(item)}
                    title="Load this scan"
                  >
                    <strong>{item.text}</strong>
                    <span>
                      {item.format} · {new Date(item.date).toLocaleString()}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="bcs-history-copy"
                    onClick={() => copyText(item.text)}
                  >
                    Copy
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="bcs-history-empty">
              Your recent scans will appear here.
            </div>
          )}
        </section>

        <div className="bcs-privacy">
          <span>✓</span>
          <div>
            <strong>Private browser-based scanning</strong>
            <p>
              Barcode decoding happens on your device. Your scan history is
              saved locally in this browser.
            </p>
          </div>
        </div>
      </div>

      <style jsx global>{`
        .bcs { width: 100%; color: #20242d; font-family: inherit; }
        .bcs * { box-sizing: border-box; }
        .bcs-intro {
          display: flex; align-items: center; gap: 15px;
          padding: 19px 20px; margin-bottom: 20px;
          border: 1px solid #eceef2; border-radius: 15px; background: #fff;
        }
        .bcs-intro-icon {
          display: grid; place-items: center; flex: 0 0 48px;
          width: 48px; height: 48px; border-radius: 13px;
          background: #fff0e9; color: #ff5a1f; font-size: 28px;
        }
        .bcs-intro-copy { min-width: 0; }
        .bcs-intro h2 { margin: 0 0 5px; font-size: 18px; font-weight: 750; }
        .bcs-intro p, .bcs-panel-heading p, .bcs-history-heading p {
          margin: 0; color: #747b88; font-size: 13px; line-height: 1.55;
        }
        .bcs-private {
          margin-left: auto; white-space: nowrap;
          color: #25845b; font-size: 12px; font-weight: 700;
        }
        .bcs-private i, .bcs-status i {
          display: inline-block; width: 7px; height: 7px;
          margin-right: 5px; border-radius: 50%; background: #25a56d;
        }
        .bcs-tabs {
          display: flex; gap: 7px; padding: 5px; margin-bottom: 17px;
          border: 1px solid #eceef2; border-radius: 12px; background: #f7f8fa;
        }
        .bcs-tabs button {
          flex: 1; min-height: 43px; border: 0; border-radius: 9px;
          background: transparent; color: #687080; font: inherit;
          font-size: 13px; font-weight: 700; cursor: pointer;
        }
        .bcs-tabs button.active {
          background: #fff; color: #ff5a1f; box-shadow: 0 1px 4px #1b263510;
        }
        .bcs-tabs button span { margin-right: 6px; font-size: 17px; }
        .bcs-grid {
          display: grid; grid-template-columns: minmax(0, 1.05fr) minmax(0, .95fr);
          gap: 17px;
        }
        .bcs-panel, .bcs-history {
          min-width: 0; padding: 18px; border: 1px solid #e9ebef;
          border-radius: 15px; background: #fff;
        }
        .bcs-panel-heading, .bcs-history-heading {
          display: flex; align-items: flex-start; justify-content: space-between;
          gap: 12px; margin-bottom: 15px;
        }
        .bcs-panel-heading h3, .bcs-history-heading h3 {
          margin: 0 0 5px; font-size: 15px; font-weight: 750;
        }
        .bcs-status, .bcs-done {
          flex: 0 0 auto; padding: 6px 9px; border-radius: 20px;
          background: #f1f2f5; color: #6d7481; font-size: 11px; font-weight: 700;
        }
        .bcs-status.live, .bcs-done { background: #e8f8ef; color: #25845b; }
        .bcs-camera {
          position: relative; display: grid; place-items: center;
          overflow: hidden; width: 100%; min-height: 280px;
          aspect-ratio: 4 / 3; border-radius: 12px; background: #151a22;
        }
        .bcs-camera video {
          display: none; width: 100%; height: 100%;
          max-height: 390px; object-fit: cover;
        }
        .bcs-camera video.visible { display: block; }
        .bcs-camera-placeholder {
          display: flex; flex-direction: column; align-items: center;
          gap: 9px; padding: 20px; color: #fff; text-align: center;
        }
        .bcs-camera-symbol {
          display: grid; place-items: center; width: 64px; height: 64px;
          margin-bottom: 5px; border: 1px solid #ffffff35;
          border-radius: 18px; color: #ff8b60; font-size: 37px;
        }
        .bcs-camera-placeholder strong { font-size: 14px; }
        .bcs-camera-placeholder span { color: #aeb5c1; font-size: 12px; }
        .bcs-target {
          position: absolute; top: 50%; left: 8%; width: 84%; height: 90px;
          transform: translateY(-50%); border: 1px solid #ff713d70;
          border-radius: 8px; pointer-events: none;
        }
        .bcs-target-line {
          position: absolute; top: 50%; left: 0; width: 100%; height: 2px;
          background: #ff713d; box-shadow: 0 0 10px #ff713d;
          animation: bcs-scan 1.8s ease-in-out infinite alternate;
        }
        @keyframes bcs-scan {
          from { transform: translateY(-37px); }
          to { transform: translateY(37px); }
        }
        .bcs-camera-select {
          display: flex; align-items: center; gap: 9px; margin-top: 13px;
        }
        .bcs-camera-select label { color: #5f6673; font-size: 12px; font-weight: 700; }
        .bcs-camera-select select {
          flex: 1; min-width: 0; height: 36px; padding: 0 9px;
          border: 1px solid #e1e4e9; border-radius: 8px;
          background: #fff; color: #333; font: inherit; font-size: 12px;
        }
        .bcs-actions { display: flex; gap: 9px; margin-top: 14px; }
        .bcs-primary, .bcs-stop, .bcs-secondary {
          display: inline-flex; align-items: center; justify-content: center;
          min-height: 42px; padding: 0 16px; border: 1px solid transparent;
          border-radius: 9px; font: inherit; font-size: 12px;
          font-weight: 750; cursor: pointer; transition: .15s ease;
        }
        .bcs-primary { background: #ff5a1f; color: #fff; }
        .bcs-primary:hover { background: #e94a12; }
        .bcs-stop { background: #fff0ed; color: #c83d26; border-color: #ffd9d0; }
        .bcs-secondary { background: #fff; color: #414957; border-color: #e2e5ea; }
        .bcs-primary:disabled, .bcs-upload:disabled, .bcs-clear:disabled {
          opacity: .55; cursor: not-allowed;
        }
        .bcs-hint {
          margin: 11px 0 0; color: #858c98; font-size: 11px; line-height: 1.55;
        }
        .bcs-error {
          margin-top: 12px; padding: 10px 12px; border: 1px solid #ffd7cf;
          border-radius: 9px; background: #fff5f2; color: #b63f2b;
          font-size: 12px; line-height: 1.5;
        }
        .bcs-hidden { display: none; }
        .bcs-upload {
          display: flex; flex-direction: column; align-items: center;
          justify-content: center; gap: 11px; width: 100%; min-height: 280px;
          padding: 20px; overflow: hidden; border: 1.5px dashed #d7dbe2;
          border-radius: 12px; background: #fafbfc; color: #303744; cursor: pointer;
        }
        .bcs-upload:hover { border-color: #ff8b60; background: #fffaf7; }
        .bcs-upload img {
          display: block; max-width: 100%; max-height: 250px;
          object-fit: contain; border-radius: 8px;
        }
        .bcs-upload strong { font-size: 14px; }
        .bcs-upload > span:last-child { color: #818896; font-size: 11px; }
        .bcs-upload-icon {
          display: grid; place-items: center; width: 55px; height: 55px;
          border-radius: 15px; background: #fff0e9; color: #ff5a1f; font-size: 30px;
        }
        .bcs-result { display: flex; flex-direction: column; gap: 11px; }
        .bcs-info-row {
          display: flex; align-items: center; gap: 10px; padding: 10px;
          border: 1px solid #edf0f3; border-radius: 10px; background: #fafbfc;
        }
        .bcs-info-icon {
          display: grid; place-items: center; flex: 0 0 36px; height: 36px;
          border-radius: 9px; background: #fff0e9; color: #ff5a1f; font-size: 18px;
        }
        .bcs-info-row small, .bcs-info-row strong { display: block; }
        .bcs-info-row small { margin-bottom: 3px; color: #818896; font-size: 10px; }
        .bcs-info-row strong { font-size: 12px; }
        .bcs-decoded {
          min-height: 105px; padding: 12px; border: 1px solid #e8ebef;
          border-radius: 10px; background: #fff;
        }
        .bcs-decoded label {
          display: block; margin-bottom: 9px; color: #818896;
          font-size: 10px; font-weight: 750; letter-spacing: .05em;
          text-transform: uppercase;
        }
        .bcs-decoded div {
          overflow-wrap: anywhere; white-space: pre-wrap;
          color: #303744; font-size: 12px; line-height: 1.65;
        }
        .bcs-warning {
          display: flex; flex-direction: column; gap: 4px; padding: 10px 12px;
          border: 1px solid #f5dfb5; border-radius: 9px;
          background: #fffaf0; color: #865b16; font-size: 11px; line-height: 1.5;
        }
        .bcs-warning strong { font-size: 11px; }
        .bcs-result-actions { display: flex; flex-wrap: wrap; gap: 8px; }
        .bcs-result-actions button { flex: 1; }
        .bcs-empty {
          display: flex; flex-direction: column; align-items: center;
          justify-content: center; min-height: 280px; padding: 25px; text-align: center;
        }
        .bcs-empty-icon {
          display: grid; place-items: center; width: 62px; height: 62px;
          margin-bottom: 14px; border-radius: 18px; background: #f4f5f7;
          color: #a1a7b1; font-size: 35px;
        }
        .bcs-empty strong { margin-bottom: 7px; font-size: 13px; }
        .bcs-empty span { max-width: 260px; color: #858c98; font-size: 12px; line-height: 1.6; }
        .bcs-notice {
          margin-top: 12px; padding: 9px 11px; border-radius: 8px;
          background: #f1f7f3; color: #28734e; font-size: 11px; line-height: 1.5;
        }
        .bcs-history { margin-top: 18px; }
        .bcs-history-heading { align-items: center; }
        .bcs-clear, .bcs-history-copy {
          padding: 8px 10px; border: 1px solid #e4e6eb; border-radius: 8px;
          background: #fff; color: #555e6c; font: inherit;
          font-size: 11px; font-weight: 700; cursor: pointer;
        }
        .bcs-history-list { display: flex; flex-direction: column; }
        .bcs-history-item {
          display: flex; align-items: center; gap: 11px; min-width: 0;
          padding: 11px 0; border-top: 1px solid #f0f1f3;
        }
        .bcs-history-icon {
          display: grid; place-items: center; flex: 0 0 36px; height: 36px;
          border-radius: 9px; background: #fff0e9; color: #ff5a1f; font-size: 19px;
        }
        .bcs-history-info {
          display: flex; flex: 1; flex-direction: column; min-width: 0;
          gap: 4px; padding: 0; border: 0; background: transparent;
          text-align: left; cursor: pointer;
        }
        .bcs-history-info strong {
          overflow: hidden; color: #303744; font-size: 12px;
          font-weight: 650; text-overflow: ellipsis; white-space: nowrap;
        }
        .bcs-history-info span { color: #89909b; font-size: 10px; }
        .bcs-history-empty {
          padding: 23px 10px; border-top: 1px solid #f0f1f3;
          color: #8a919d; font-size: 12px; text-align: center;
        }
        .bcs-privacy {
          display: flex; align-items: flex-start; gap: 11px;
          margin-top: 17px; padding: 14px 16px;
          border: 1px solid #dcefe4; border-radius: 12px; background: #f5fbf7;
        }
        .bcs-privacy > span {
          display: grid; place-items: center; flex: 0 0 25px; height: 25px;
          border-radius: 50%; background: #dff3e7; color: #25845b;
          font-size: 13px; font-weight: 800;
        }
        .bcs-privacy strong { color: #286c4d; font-size: 12px; }
        .bcs-privacy p {
          margin: 4px 0 0; color: #648170; font-size: 11px; line-height: 1.5;
        }
        @media (max-width: 760px) {
          .bcs-grid { grid-template-columns: 1fr; }
          .bcs-private { display: none; }
        }
        @media (max-width: 480px) {
          .bcs-intro { align-items: flex-start; padding: 14px; }
          .bcs-intro-icon { width: 40px; height: 40px; flex-basis: 40px; }
          .bcs-intro h2 { font-size: 15px; }
          .bcs-intro p { font-size: 11px; }
          .bcs-panel, .bcs-history { padding: 13px; }
          .bcs-camera, .bcs-upload, .bcs-empty { min-height: 230px; }
          .bcs-result-actions { flex-direction: column; }
          .bcs-result-actions button { width: 100%; }
        }
      `}</style>
    </ToolShell>
  );
}
