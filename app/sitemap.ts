import type { MetadataRoute } from "next";

const BASE_URL = "https://toolsab.com";

// Main website pages
const mainPages = ["/", "/about", "/contact", "/privacy-policy"];

// All standalone tools from the homepage
const standaloneTools = [
  // Astronomy & Night Sky
  "/tools/star-counter",

  // Device Tests & Internet Tools
  "/tools/keyboard-tester",
  "/tools/mouse-tester",
  "/tools/webcam-test",
  "/tools/microphone-test",
  "/tools/speaker-test",
  "/tools/dead-pixel-test",
  "/tools/cps-test",
  "/tools/internet-speed-test",
  "/tools/gamepad-tester",
  "/tools/refresh-rate-test",
  "/tools/touch-screen-test",

  // Everyday Tools
  "/tools/age-calculator",
  "/tools/dice-roller",
  "/tools/random-decision-maker",
  "/tools/coin-flip",
  "/tools/random-team-generator",
  "/tools/random-number-generator",
  "/tools/random-name-generator",
  "/tools/username-generator",
  "/tools/custom-lottery-builder",
  "/tools/online-alarm-clock",
  "/tools/new-year-countdown",

  // Converters & Calculators
  "/tools/currency-converter",
  "/tools/unit-converter",
  "/tools/roman-numerals-converter",
  "/tools/number-to-words-converter",
  "/tools/country-time-finder",
  "/tools/date-time-converter",
  "/tools/gst-calculator",
  "/tools/sip-calculator",
  "/tools/percentage-calculator",
  "/tools/emi-calculator",
  "/tools/scientific-calculator",

  // AI & Image Tools
  "/tools/ai-old-photo-restorer",
  "/tools/pencil-sketch",
  "/tools/photo-to-cartoon",
  "/tools/photo-to-gif",
  "/tools/heic-to-jpg-png-webp-converter",
  "/tools/image-resizer",
  "/tools/image-compressor",
  "/tools/image-cropper",
  "/tools/passport-photo-maker",
  "/tools/image-color-picker",
  "/tools/image-to-base64",
  "/tools/image-converter",
  "/tools/photo-editor",
  "/tools/image-rotator",
  "/tools/watermark-image",
  "/tools/gif-compressor",
  "/tools/photo-collage-maker",
  "/tools/background-remover",
  "/tools/image-to-text-ocr",
  "/tools/image-upscaler",
  "/tools/exif-metadata-viewer",
  "/tools/image-metadata-remover",
  "/tools/image-color-palette-generator",

  // Media Tools
  "/tools/screen-recorder",
  "/tools/voice-recorder",
  "/tools/mp4-to-mp3-converter",
  "/tools/video-compressor",
  "/tools/mp3-cutter",
  "/tools/video-trimmer",
  "/tools/video-speed-changer",
  "/tools/mute-video",
  "/tools/rotate-video",
  "/tools/audio-joiner",
  "/tools/audio-volume-booster",
  "/tools/audio-speed-changer",

  // Text & Writing
  "/tools/fancy-text-generator",
  "/tools/word-character-counter",
  "/tools/lorem-ipsum-generator",
  "/tools/remove-duplicate-lines",
  "/tools/random-quote-generator",
  "/tools/case-converter",
  "/tools/morse-code-translator",
  "/tools/text-to-speech",
  "/tools/online-notepad",

  // Brain Games
  "/tools/reaction-speed-test",
  "/tools/number-memory-test",
  "/tools/visual-memory-test",
  "/tools/sequence-memory-test",
  "/tools/typing-speed-test",
  "/tools/word-memory-test",
  "/tools/color-blindness-test",
  "/tools/focus-test",
  "/tools/mental-math-challenge",

  // Stress Relief Games
  "/tools/stress-relief-punch-game",
  "/tools/roast-my-profile",

  // Student Productivity
  "/tools/study-stopwatch",
  "/tools/pomodoro-study-timer",
  "/tools/smart-study-planner",
  "/tools/exam-countdown-tracker",
  "/tools/study-habit-tracker",
  "/tools/flashcard-maker",
  "/tools/spaced-repetition-planner",
  "/tools/custom-quiz-maker",
  "/tools/syllabus-progress-tracker",
  "/tools/vocabulary-builder",
  "/tools/cornell-notes-generator",
  "/tools/mind-map-maker",
  "/tools/printable-notebook-generator",
  "/tools/calligraphy-practice-sheet-generator",
  "/tools/essay-outline-builder",
  "/tools/reading-progress-tracker",
  "/tools/random-study-topic-picker",
  "/tools/study-break-reminder",
  "/tools/lecture-note-organizer",
  "/tools/distraction-log-tracker",
  "/tools/study-group-session-planner",

  // Home Improvement
  "/tools/board-and-batten",
  "/tools/board-feet-calculator",
  "/tools/french-drain-gravel-calculator",
  "/tools/epoxy-floor-coating-calculator",
  "/tools/stair-carpet-calculator",
  "/tools/pattern-aware-tile-calculator",
  "/tools/pvc-panel-calculator",
  "/tools/will-it-fit",

  // Privacy Tools
  "/tools/offline-image-redactor",
  "/tools/local-only-password-generator",

  // Developer Tools
  "/tools/jwt-decoder",
  "/tools/llm-token-cost-calculator",
  "/tools/favicon-generator",
  "/tools/json-formatter",
  "/tools/regex-tester",
  "/tools/xml-formatter",
  "/tools/base64-decoder",
  "/tools/base64-encoder",
  "/tools/uuid-generator",
  "/tools/json-validator",
  "/tools/url-encoder-decoder",
  "/tools/yaml-to-json",
  "/tools/sql-formatter",
  "/tools/css-minifier",
  "/tools/html-formatter",
  "/tools/markdown-to-html",
  "/tools/json-to-csv",
  "/tools/text-to-binary-converter",
  "/tools/xml-to-json-converter",
  "/tools/csv-to-json-converter",
  "/tools/html-entity-decoder",
  "/tools/css-gradient-generator",
  "/tools/cron-expression-builder",
  "/tools/placeholder-image-generator",
  "/tools/sha256-checksum-generator",

  // File & Data Tools
  "/tools/csv-viewer-editor",
  "/tools/csv-merger",
  "/tools/csv-splitter",
  "/tools/zip-extractor",
  "/tools/zip-creator",

  // Additional Developer & Design Tools
  "/tools/font-viewer",
  "/tools/hex-viewer",

  // Creators
  "/tools/photo-to-coloring-page-converter",
  "/tools/photo-to-pixel-art-converter",
  "/tools/ascii-art-generator",
  "/tools/fake-chat-generator",
  "/tools/greeting-card-generator",
  "/tools/youtube-tags-generator",

  // Business
  "/tools/freelancer-scope-guard",
  "/tools/stamp-generator",
  "/tools/barcode-generator",
  "/tools/qr-code-generator",
  "/tools/wifi-qr-code-generator",
  "/tools/vcard-qr-generator",
  "/tools/bulk-qr-code-generator",
  "/tools/bulk-barcode-generator",
  "/tools/qr-code-scanner",
  "/tools/barcode-scanner",

  // Pets
  "/tools/exotic-pet-nutrition-calculator",
];

export default function sitemap(): MetadataRoute.Sitemap {
  const allPages = [...mainPages, ...standaloneTools];

  // Remove duplicate paths.
  const uniquePages = [...new Set(allPages)];

  return uniquePages.map((path) => ({
    url: `${BASE_URL}${path}`,
    changeFrequency: "monthly",
    priority: path === "/" ? 1 : path.startsWith("/tools/") ? 0.8 : 0.6,
  }));
}