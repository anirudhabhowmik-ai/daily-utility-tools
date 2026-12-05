type LameEncoder = {
  encodeBuffer(left: Int16Array, right?: Int16Array): Uint8Array;
  flush(): Uint8Array;
};

type LameApi = {
  Mp3Encoder: new (channels: number, sampleRate: number, bitrate: number) => LameEncoder;
};

type WindowWithLame = Window & { lamejs?: LameApi };

const supportedSampleRates = [8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000];
let lamePromise: Promise<LameApi> | null = null;

export function loadMp3Encoder(): Promise<LameApi> {
  const existingApi = (window as WindowWithLame).lamejs;
  if (existingApi) return Promise.resolve(existingApi);
  if (lamePromise) return lamePromise;

  lamePromise = new Promise<LameApi>((resolve, reject) => {
    let script = document.querySelector<HTMLScriptElement>('script[data-toolsab-lamejs="true"]');
    const handleLoad = () => {
      script!.dataset.loaded = "true";
      const api = (window as WindowWithLame).lamejs;
      if (api) resolve(api);
      else reject(new Error("The MP3 encoder loaded without its expected browser API."));
    };
    const handleError = () => {
      script?.remove();
      reject(new Error("Could not load the MP3 encoder. Check your connection and try again."));
    };

    if (!script) {
      script = document.createElement("script");
      script.src = "https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js";
      script.async = true;
      script.dataset.toolsabLamejs = "true";
      script.addEventListener("load", handleLoad, { once: true });
      script.addEventListener("error", handleError, { once: true });
      document.head.appendChild(script);
    } else if (script.dataset.loaded === "true") {
      handleLoad();
    } else {
      script.addEventListener("load", handleLoad, { once: true });
      script.addEventListener("error", handleError, { once: true });
    }
  }).catch((error: unknown) => {
    lamePromise = null;
    throw error;
  });

  return lamePromise;
}

async function normalizeSampleRate(buffer: AudioBuffer): Promise<AudioBuffer> {
  if (supportedSampleRates.includes(buffer.sampleRate)) return buffer;
  if (typeof OfflineAudioContext === "undefined") {
    throw new Error("This audio sample rate is not supported by the MP3 encoder in this browser.");
  }

  const targetSampleRate = buffer.sampleRate < 32000 ? 22050 : 44100;
  const channels = buffer.numberOfChannels === 1 ? 1 : 2;
  const frameCount = Math.ceil(buffer.duration * targetSampleRate);
  const context = new OfflineAudioContext(channels, frameCount, targetSampleRate);
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(context.destination);
  source.start();
  return context.startRendering();
}

function toPcm16(samples: Float32Array, start: number, length: number): Int16Array {
  const pcm = new Int16Array(length);
  for (let index = 0; index < length; index += 1) {
    const sample = Math.max(-1, Math.min(1, samples[start + index]));
    pcm[index] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  return pcm;
}

export async function encodeMp3(
  input: AudioBuffer,
  startSeconds: number,
  endSeconds: number,
  bitrate: number,
  onProgress: (progress: number) => void,
  isCancelled: () => boolean = () => false,
): Promise<Blob> {
  if (!Number.isInteger(bitrate) || bitrate < 32 || bitrate > 320) {
    throw new Error("Choose an MP3 bitrate from 32 to 320 kbps.");
  }
  if (!Number.isFinite(startSeconds) || !Number.isFinite(endSeconds) || startSeconds < 0 || endSeconds <= startSeconds) {
    throw new Error("Choose a valid audio selection before exporting.");
  }

  const [api, buffer] = await Promise.all([loadMp3Encoder(), normalizeSampleRate(input)]);
  const sampleRate = buffer.sampleRate;
  const firstFrame = Math.max(0, Math.floor(startSeconds * sampleRate));
  const lastFrame = Math.min(buffer.length, Math.ceil(endSeconds * sampleRate));
  const frameCount = lastFrame - firstFrame;
  const channelCount = Math.min(2, buffer.numberOfChannels);
  if (frameCount < 1 || channelCount < 1) throw new Error("Choose a clip that contains audio samples.");

  const encoder = new api.Mp3Encoder(channelCount, sampleRate, bitrate);
  const leftSamples = buffer.getChannelData(0);
  const rightSamples = channelCount > 1 ? buffer.getChannelData(1) : null;
  const encodedParts: ArrayBuffer[] = [];
  const chunkSize = 1152;
  const totalChunks = Math.ceil(frameCount / chunkSize);

  const keepPart = (encoded: Uint8Array) => {
    if (!encoded.length) return;
    const part = new ArrayBuffer(encoded.length);
    new Uint8Array(part).set(encoded);
    encodedParts.push(part);
  };

  onProgress(0);
  for (let chunk = 0; chunk < totalChunks; chunk += 1) {
    if (isCancelled()) throw new Error("MP3 encoding canceled.");
    const offset = firstFrame + chunk * chunkSize;
    const length = Math.min(chunkSize, lastFrame - offset);
    const left = toPcm16(leftSamples, offset, length);
    const encoded = rightSamples
      ? encoder.encodeBuffer(left, toPcm16(rightSamples, offset, length))
      : encoder.encodeBuffer(left);
    keepPart(encoded);

    if (chunk % 24 === 0 || chunk === totalChunks - 1) {
      onProgress(Math.round(((chunk + 1) / totalChunks) * 100));
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    }
  }

  if (isCancelled()) throw new Error("MP3 encoding canceled.");
  keepPart(encoder.flush());
  return new Blob(encodedParts, { type: "audio/mpeg" });
}
