
"use client";

import { useEffect, useRef, useState } from "react";
import SpeedTest from "@cloudflare/speedtest";
import ToolShell from "../ToolShell";

type SpeedResults = {
  download: number | null;
  upload: number | null;
  ping: number | null;
  jitter: number | null;
};

type TestStatus = "idle" | "running" | "finished" | "stopped";

const initialResults: SpeedResults = {
  download: null,
  upload: null,
  ping: null,
  jitter: null,
};

function toMbps(value: number | null | undefined): number | null {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < 0
  ) {
    return null;
  }

  return value / 1_000_000;
}

function formatSpeed(value: number | null) {
  return value === null ? "—" : value.toFixed(2);
}

function formatLatency(value: number | null) {
  return value === null ? "—" : `${value.toFixed(1)} ms`;
}

export default function InternetSpeedTest() {
  const engineRef = useRef<InstanceType<typeof SpeedTest> | null>(null);
  const mountedRef = useRef(true);

  const [status, setStatus] = useState<TestStatus>("idle");
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState("Ready to test your connection");
  const [results, setResults] = useState<SpeedResults>(initialResults);
  const [error, setError] = useState("");
  const [completedMeasurements, setCompletedMeasurements] = useState(0);

  const updateResults = (engine: InstanceType<typeof SpeedTest>) => {
    const current = engine.results;

    const download = toMbps(current.getDownloadBandwidth());
    const upload = toMbps(current.getUploadBandwidth());
    const ping = current.getUnloadedLatency();
    const jitter = current.getUnloadedJitter();

    if (!mountedRef.current) return;

    setResults({
      download,
      upload,
      ping:
        typeof ping === "number" && Number.isFinite(ping)
          ? ping
          : null,
      jitter:
        typeof jitter === "number" && Number.isFinite(jitter)
          ? jitter
          : null,
    });
  };

  const startTest = () => {
    if (engineRef.current?.isRunning) return;

    setError("");
    setResults(initialResults);
    setProgress(0);
    setCompletedMeasurements(0);
    setStage("Connecting to the test server...");
    setStatus("running");

    try {
      const engine = new SpeedTest({
        autoStart: false,
        abortTestDuration: 45000,
        measureDownloadLoadedLatency: true,
        measureUploadLoadedLatency: true,
      });

      engineRef.current = engine;

      engine.onRunningChange = (running) => {
        if (!mountedRef.current) return;

        if (running) {
          setStatus("running");
        }
      };

      engine.onResultsChange = ({ type }) => {
        if (!mountedRef.current) return;

        setCompletedMeasurements((count) => count + 1);
        setProgress((current) => Math.min(current + 4, 95));

        if (type === "latency") {
          setStage("Measuring connection latency...");
        } else if (type === "download") {
          setStage("Testing download speed...");
        } else if (type === "upload") {
          setStage("Testing upload speed...");
        }

        updateResults(engine);
      };

      engine.onFinish = (finalResults) => {
        if (!mountedRef.current) return;

        updateResults(engine);
        setProgress(100);
        setStatus("finished");
        setStage("Speed test completed");
        engineRef.current = null;

        const hasResult =
          finalResults.getDownloadBandwidth() !== undefined ||
          finalResults.getUploadBandwidth() !== undefined;

        if (!hasResult) {
          setError(
            "The test finished, but no usable speed measurements were returned. Please try again."
          );
        }
      };

      engine.onError = (message) => {
        if (!mountedRef.current) return;

        setError(
          `A measurement could not be completed: ${message}`
        );
      };

      engine.play();
    } catch {
      setStatus("idle");
      setStage("Unable to start the speed test");
      setError(
        "The speed test could not start. Please refresh the page and try again."
      );
      engineRef.current = null;
    }
  };

  const stopTest = () => {
    const engine = engineRef.current;

    if (engine) {
      engine.pause();
      updateResults(engine);
      engineRef.current = null;
    }

    setStatus("stopped");
    setStage("Test stopped");
  };

  const resetTest = () => {
    engineRef.current?.pause();
    engineRef.current = null;

    setStatus("idle");
    setProgress(0);
    setStage("Ready to test your connection");
    setResults(initialResults);
    setError("");
    setCompletedMeasurements(0);
  };

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
      engineRef.current?.pause();
      engineRef.current = null;
    };
  }, []);

  const isRunning = status === "running";
  const hasResults =
    results.download !== null ||
    results.upload !== null ||
    results.ping !== null;

  return (
    <ToolShell
      title="Internet Speed Test"
      onReset={resetTest}
      wide
    >
      <div className="speed-test">
        <div className="speed-heading">
          <h2>Check Your Internet Speed</h2>
          <p>
            Measure your download speed, upload speed, ping and
            connection stability directly from your browser.
          </p>
        </div>

        <section className="speed-main-panel">
          <div className="speed-gauge">
            <div className="speed-gauge-inner">
              <span className="speed-gauge-label">
                {isRunning ? "TESTING" : status === "finished" ? "COMPLETE" : "READY"}
              </span>

              <strong>
                {results.download !== null
                  ? formatSpeed(results.download)
                  : "—"}
              </strong>

              <span className="speed-gauge-unit">Mbps</span>
              <span className="speed-gauge-caption">
                Download speed
              </span>
            </div>
          </div>

          <div className="speed-progress-area">
            <div className="speed-progress-label">
              <span>{stage}</span>
              <strong>{progress}%</strong>
            </div>

            <div
              className="speed-progress-track"
              role="progressbar"
              aria-label="Speed test progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress}
            >
              <div
                className="speed-progress-fill"
                style={{ width: `${progress}%` }}
              />
            </div>

            <div className="speed-actions">
              {!isRunning ? (
                <button
                  type="button"
                  className="speed-start-button"
                  onClick={startTest}
                >
                  {status === "finished" || status === "stopped"
                    ? "Test Again"
                    : "Start Speed Test"}
                </button>
              ) : (
                <button
                  type="button"
                  className="speed-stop-button"
                  onClick={stopTest}
                >
                  Stop Test
                </button>
              )}
            </div>

            {isRunning && (
              <p className="speed-running-note">
                Keep this tab open while the test is running.
              </p>
            )}
          </div>
        </section>

        <section className="speed-metrics">
          <div className="speed-metric-card">
            <div className="speed-metric-icon download-icon">↓</div>
            <span>Download</span>
            <strong>{formatSpeed(results.download)}</strong>
            <small>Mbps</small>
          </div>

          <div className="speed-metric-card">
            <div className="speed-metric-icon upload-icon">↑</div>
            <span>Upload</span>
            <strong>{formatSpeed(results.upload)}</strong>
            <small>Mbps</small>
          </div>

          <div className="speed-metric-card">
            <div className="speed-metric-icon ping-icon">◷</div>
            <span>Ping</span>
            <strong>{formatLatency(results.ping)}</strong>
            <small>Idle latency</small>
          </div>

          <div className="speed-metric-card">
            <div className="speed-metric-icon jitter-icon">⌁</div>
            <span>Jitter</span>
            <strong>{formatLatency(results.jitter)}</strong>
            <small>Latency variation</small>
          </div>
        </section>

        {error && (
          <div className="speed-error" role="status">
            {error}
          </div>
        )}

        {status === "finished" && hasResults && (
          <div className="speed-success" role="status">
            Your test is complete. Results are estimates of your
            connection to Cloudflare's test network.
          </div>
        )}

        {status === "stopped" && hasResults && (
          <div className="speed-info" role="status">
            Test stopped. The measurements collected so far are shown above.
          </div>
        )}

        <section className="speed-details">
          <h3>Understanding Your Results</h3>

          <div className="speed-detail-grid">
            <div>
              <strong>Download speed</strong>
              <p>
                How quickly data is received from the internet.
                Higher download speeds help with streaming, browsing
                and downloading files.
              </p>
            </div>

            <div>
              <strong>Upload speed</strong>
              <p>
                How quickly data is sent to the internet. It matters
                when uploading files, sharing video and making calls.
              </p>
            </div>

            <div>
              <strong>Ping</strong>
              <p>
                The round-trip response time to the test server.
                Lower latency is generally better for gaming and
                real-time communication.
              </p>
            </div>

            <div>
              <strong>Jitter</strong>
              <p>
                The variation in latency measurements. Lower jitter
                generally means a more consistent connection.
              </p>
            </div>
          </div>
        </section>

        <div className="speed-privacy-note">
          <strong>How this test works:</strong> Your browser exchanges
          measurement requests and test data with Cloudflare's speed-test
          network. Cloudflare may collect measurement results to calculate
          aggregated internet connection insights. This tool does not
          upload your personal files.
        </div>

        <p className="speed-footnote">
          Measurements depend on your ISP, Wi-Fi signal, device,
          browser, VPN, network traffic and the test server location.
          Results may differ from other speed-test services.
        </p>
      </div>

      <style jsx>{`
        .speed-test {
          display: flex;
          flex-direction: column;
          gap: 22px;
          color: var(--foreground, #202124);
        }

        .speed-heading h2 {
          margin: 0 0 8px;
          font-size: 22px;
          font-weight: 750;
        }

        .speed-heading p {
          margin: 0;
          color: var(--muted-foreground, #687078);
          font-size: 14px;
          line-height: 1.6;
        }

        .speed-main-panel {
          display: grid;
          grid-template-columns: 220px minmax(0, 1fr);
          gap: 28px;
          align-items: center;
          padding: 24px;
          border: 1px solid var(--border, #e5e7eb);
          border-radius: 16px;
          background: var(--muted, #f8f8f8);
        }

        .speed-gauge {
          width: 190px;
          height: 190px;
          margin: auto;
          display: grid;
          place-items: center;
          border-radius: 50%;
          background: conic-gradient(
            #ff5a1f 0deg,
            #ff5a1f ${progress * 3.6}deg,
            #dfe3e8 ${progress * 3.6}deg,
            #dfe3e8 360deg
          );
        }

        .speed-gauge-inner {
          width: 166px;
          height: 166px;
          display: flex;
          flex-direction: column;
          justify-content: center;
          align-items: center;
          border-radius: 50%;
          background: var(--background, #fff);
        }

        .speed-gauge-label {
          color: var(--muted-foreground, #687078);
          font-size: 10px;
          font-weight: 800;
          letter-spacing: 1.5px;
        }

        .speed-gauge-inner strong {
          margin-top: 5px;
          font-size: 38px;
          line-height: 1.2;
          font-variant-numeric: tabular-nums;
        }

        .speed-gauge-unit {
          font-size: 13px;
          font-weight: 700;
        }

        .speed-gauge-caption {
          margin-top: 5px;
          color: var(--muted-foreground, #687078);
          font-size: 11px;
        }

        .speed-progress-area {
          display: flex;
          flex-direction: column;
          gap: 14px;
          min-width: 0;
        }

        .speed-progress-label {
          display: flex;
          justify-content: space-between;
          gap: 12px;
          font-size: 13px;
        }

        .speed-progress-label span {
          color: var(--muted-foreground, #687078);
        }

        .speed-progress-track {
          height: 9px;
          overflow: hidden;
          border-radius: 20px;
          background: var(--border, #e5e7eb);
        }

        .speed-progress-fill {
          height: 100%;
          border-radius: inherit;
          background: #ff5a1f;
          transition: width 250ms ease;
        }

        .speed-actions {
          display: flex;
          justify-content: flex-start;
          margin-top: 4px;
        }

        .speed-start-button,
        .speed-stop-button {
          min-height: 46px;
          min-width: 190px;
          padding: 0 24px;
          border: 0;
          border-radius: 9px;
          color: white;
          font-size: 14px;
          font-weight: 750;
          cursor: pointer;
        }

        .speed-start-button {
          background: #ff5a1f;
        }

        .speed-start-button:hover {
          background: #e94c14;
        }

        .speed-stop-button {
          background: #dc2626;
        }

        .speed-running-note {
          margin: 0;
          color: var(--muted-foreground, #687078);
          font-size: 12px;
        }

        .speed-metrics {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 12px;
        }

        .speed-metric-card {
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          gap: 7px;
          min-width: 0;
          padding: 17px;
          border: 1px solid var(--border, #e5e7eb);
          border-radius: 12px;
        }

        .speed-metric-icon {
          width: 32px;
          height: 32px;
          display: grid;
          place-items: center;
          border-radius: 9px;
          font-size: 20px;
          font-weight: 800;
          background: var(--muted, #f2f3f5);
        }

        .download-icon {
          color: #2563eb;
        }

        .upload-icon {
          color: #059669;
        }

        .ping-icon {
          color: #d97706;
        }

        .jitter-icon {
          color: #7c3aed;
        }

        .speed-metric-card > span {
          color: var(--muted-foreground, #687078);
          font-size: 12px;
          font-weight: 650;
        }

        .speed-metric-card > strong {
          font-size: clamp(17px, 2vw, 23px);
          line-height: 1.3;
          overflow-wrap: anywhere;
          font-variant-numeric: tabular-nums;
        }

        .speed-metric-card > small {
          color: var(--muted-foreground, #687078);
          font-size: 11px;
        }

        .speed-error,
        .speed-success,
        .speed-info {
          padding: 13px 15px;
          border-radius: 9px;
          font-size: 13px;
          line-height: 1.6;
        }

        .speed-error {
          color: #b91c1c;
          background: #fef2f2;
          border: 1px solid #fecaca;
        }

        .speed-success {
          color: #166534;
          background: #f0fdf4;
          border: 1px solid #bbf7d0;
        }

        .speed-info {
          color: #1d4ed8;
          background: #eff6ff;
          border: 1px solid #bfdbfe;
        }

        .speed-details {
          display: flex;
          flex-direction: column;
          gap: 15px;
        }

        .speed-details h3 {
          margin: 0;
          font-size: 18px;
          font-weight: 750;
        }

        .speed-detail-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 14px;
        }

        .speed-detail-grid > div {
          padding: 15px;
          border: 1px solid var(--border, #e5e7eb);
          border-radius: 10px;
        }

        .speed-detail-grid strong {
          font-size: 14px;
        }

        .speed-detail-grid p {
          margin: 7px 0 0;
          color: var(--muted-foreground, #687078);
          font-size: 13px;
          line-height: 1.6;
        }

        .speed-privacy-note {
          padding: 14px 16px;
          border: 1px solid var(--border, #e5e7eb);
          border-radius: 10px;
          color: var(--muted-foreground, #687078);
          font-size: 13px;
          line-height: 1.65;
        }

        .speed-privacy-note strong {
          color: var(--foreground, #202124);
        }

        .speed-footnote {
          margin: 0;
          color: var(--muted-foreground, #687078);
          font-size: 12px;
          line-height: 1.6;
        }

        @media (max-width: 700px) {
          .speed-main-panel {
            grid-template-columns: 1fr;
            gap: 22px;
            padding: 18px;
          }

          .speed-gauge {
            width: 170px;
            height: 170px;
          }

          .speed-gauge-inner {
            width: 148px;
            height: 148px;
          }

          .speed-metrics {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
        }

        @media (max-width: 430px) {
          .speed-detail-grid {
            grid-template-columns: 1fr;
          }

          .speed-start-button,
          .speed-stop-button {
            width: 100%;
          }

          .speed-heading h2 {
            font-size: 19px;
          }
        }
      `}</style>
    </ToolShell>
  );
}
