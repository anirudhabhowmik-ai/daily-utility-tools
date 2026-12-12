import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "ToolsAB | Premium Privacy-First Web Utilities",
  description:
    "Explore fast, free web utilities. Most tools work in your browser; PDF conversions use a processing service.",
  alternates: { canonical: "/" },
};

type Tool = {
  title: string;
  category: string;
  href: string;
};

const allTools: Tool[] = [
  // Astronomy & Night Sky
  {
    title: "Star Counter",
    category: "Astronomy & Night Sky",
    href: "/tools/star-counter",
  },

  // Device Tests
  {
    title: "Internet Speed Test",
    category: "Device Tests",
    href: "/tools/internet-speed-test",
  },
  {
    title: "Keyboard Tester",
    category: "Device Tests",
    href: "/tools/keyboard-tester",
  },
  {
    title: "Mouse Tester",
    category: "Device Tests",
    href: "/tools/mouse-tester",
  },
  {
    title: "Webcam Test",
    category: "Device Tests",
    href: "/tools/webcam-test",
  },
  {
    title: "Microphone Test",
    category: "Device Tests",
    href: "/tools/microphone-test",
  },
  {
    title: "Speaker Test",
    category: "Device Tests",
    href: "/tools/speaker-test",
  },
  {
    title: "Dead Pixel Test",
    category: "Device Tests",
    href: "/tools/dead-pixel-test",
  },
  {
    title: "CPS Test",
    category: "Device Tests",
    href: "/tools/cps-test",
  },
  {
    title: "Gamepad Tester",
    category: "Device Tests",
    href: "/tools/gamepad-tester",
  },
  {
    title: "Monitor Refresh Rate Test",
    category: "Device Tests",
    href: "/tools/refresh-rate-test",
  },
  {
    title: "Touch Screen Test",
    category: "Device Tests",
    href: "/tools/touch-screen-test",
  },

  // Everyday Tools
  {
    title: "Age Calculator",
    category: "Everyday Tools",
    href: "/tools/age-calculator",
  },
  {
    title: "Dice Roller",
    category: "Everyday Tools",
    href: "/tools/dice-roller",
  },
  {
    title: "Random Decision Maker",
    category: "Everyday Tools",
    href: "/tools/random-decision-maker",
  },
  {
    title: "Coin Flip",
    category: "Everyday Tools",
    href: "/tools/coin-flip",
  },
  {
    title: "Random Team Generator",
    category: "Everyday Tools",
    href: "/tools/random-team-generator",
  },
  {
    title: "Random Number Generator",
    category: "Everyday Tools",
    href: "/tools/random-number-generator",
  },
  {
    title: "Random Name Generator",
    category: "Everyday Tools",
    href: "/tools/random-name-generator",
  },
  {
    title: "Username Generator",
    category: "Everyday Tools",
    href: "/tools/username-generator",
  },
  {
    title: "Custom Lottery Builder",
    category: "Everyday Tools",
    href: "/tools/custom-lottery-builder",
  },
  {
    title: "Online Alarm Clock",
    category: "Everyday Tools",
    href: "/tools/online-alarm-clock",
  },
  {
    title: "New Year Countdown",
    category: "Everyday Tools",
    href: "/tools/new-year-countdown",
  },

  // Converters & Calculators
  {
    title: "Currency Converter",
    category: "Converters & Calculators",
    href: "/tools/currency-converter",
  },
  {
    title: "Unit Converter",
    category: "Converters & Calculators",
    href: "/tools/unit-converter",
  },
  {
    title: "Roman Numerals Converter",
    category: "Converters & Calculators",
    href: "/tools/roman-numerals-converter",
  },
  {
    title: "Number to Words Converter",
    category: "Converters & Calculators",
    href: "/tools/number-to-words-converter",
  },
  {
    title: "Country Time Finder",
    category: "Converters & Calculators",
    href: "/tools/country-time-finder",
  },
  {
    title: "Date & Time Converter",
    category: "Converters & Calculators",
    href: "/tools/date-time-converter",
  },
  {
    title: "GST Calculator",
    category: "Converters & Calculators",
    href: "/tools/gst-calculator",
  },
  {
    title: "SIP Calculator",
    category: "Converters & Calculators",
    href: "/tools/sip-calculator",
  },
  {
    title: "Percentage Calculator",
    category: "Converters & Calculators",
    href: "/tools/percentage-calculator",
  },
  {
    title: "EMI Calculator",
    category: "Converters & Calculators",
    href: "/tools/emi-calculator",
  },
  {
    title: "Scientific Calculator",
    category: "Converters & Calculators",
    href: "/tools/scientific-calculator",
  },

  // AI & Image Tools
  {
    title: "AI Old Photo Restorer",
    category: "AI & Image Tools",
    href: "/tools/ai-old-photo-restorer",
  },
  {
    title: "Photo To Pencil Sketch",
    category: "AI & Image Tools",
    href: "/tools/pencil-sketch",
  },
  {
    title: "Photo To Cartoon Converter",
    category: "AI & Image Tools",
    href: "/tools/photo-to-cartoon",
  },
  {
    title: "Photo To GIF Converter",
    category: "AI & Image Tools",
    href: "/tools/photo-to-gif",
  },
  {
    title: "HEIC to JPG, PNG & WebP Converter",
    category: "AI & Image Tools",
    href: "/tools/heic-to-jpg-png-webp-converter",
  },
  {
    title: "Image Resizer",
    category: "AI & Image Tools",
    href: "/tools/image-resizer",
  },
  {
    title: "Image Compressor",
    category: "AI & Image Tools",
    href: "/tools/image-compressor",
  },
  {
    title: "Image Cropper",
    category: "AI & Image Tools",
    href: "/tools/image-cropper",
  },
  {
    title: "Passport Photo Maker",
    category: "AI & Image Tools",
    href: "/tools/passport-photo-maker",
  },
  {
    title: "Image Color Picker",
    category: "AI & Image Tools",
    href: "/tools/image-color-picker",
  },
  {
    title: "Image to Base64",
    category: "AI & Image Tools",
    href: "/tools/image-to-base64",
  },
  {
    title: "Image Converter",
    category: "AI & Image Tools",
    href: "/tools/image-converter",
  },
  {
    title: "Photo Editor",
    category: "AI & Image Tools",
    href: "/tools/photo-editor",
  },
  {
    title: "Image Rotator",
    category: "AI & Image Tools",
    href: "/tools/image-rotator",
  },
  {
    title: "Watermark Image",
    category: "AI & Image Tools",
    href: "/tools/watermark-image",
  },
  {
    title: "GIF Compressor",
    category: "AI & Image Tools",
    href: "/tools/gif-compressor",
  },
  {
    title: "Photo Collage Maker",
    category: "AI & Image Tools",
    href: "/tools/photo-collage-maker",
  },
  {
    title: "Background Remover",
    category: "AI & Image Tools",
    href: "/tools/background-remover",
  },
  {
    title: "Image to Text OCR",
    category: "AI & Image Tools",
    href: "/tools/image-to-text-ocr",
  },
  {
    title: "Image Upscaler",
    category: "AI & Image Tools",
    href: "/tools/image-upscaler",
  },
  {
    title: "EXIF Metadata Viewer",
    category: "Image Privacy & Design",
    href: "/tools/exif-metadata-viewer",
  },
  {
    title: "Image Metadata Remover",
    category: "Image Privacy & Design",
    href: "/tools/image-metadata-remover",
  },
  {
    title: "Image Color Palette Generator",
    category: "Image Privacy & Design",
    href: "/tools/image-color-palette-generator",
  },

  // Media Tools
  {
    title: "Screen Recorder",
    category: "Media Tools",
    href: "/tools/screen-recorder",
  },
  {
    title: "Voice Recorder",
    category: "Media Tools",
    href: "/tools/voice-recorder",
  },
  {
    title: "MP4 to MP3 Converter",
    category: "Media Tools",
    href: "/tools/mp4-to-mp3-converter",
  },
  {
    title: "Video Compressor",
    category: "Media Tools",
    href: "/tools/video-compressor",
  },
  {
    title: "MP3 Cutter",
    category: "Media Tools",
    href: "/tools/mp3-cutter",
  },
  {
    title: "Video Trimmer",
    category: "Media Tools",
    href: "/tools/video-trimmer",
  },
  {
    title: "Video Speed Changer",
    category: "Media Tools",
    href: "/tools/video-speed-changer",
  },
  {
    title: "Mute Video Online",
    category: "Media Tools",
    href: "/tools/mute-video",
  },
  {
    title: "Rotate Video Online",
    category: "Media Tools",
    href: "/tools/rotate-video",
  },
  {
    title: "Audio Joiner",
    category: "Media Tools",
    href: "/tools/audio-joiner",
  },
  {
    title: "Audio Volume Booster",
    category: "Media Tools",
    href: "/tools/audio-volume-booster",
  },
  {
    title: "Audio Speed Changer",
    category: "Media Tools",
    href: "/tools/audio-speed-changer",
  },

  // Text & Writing
  {
    title: "Fancy Text Generator",
    category: "Text & Writing",
    href: "/tools/fancy-text-generator",
  },
  {
    title: "Word & Character Counter",
    category: "Text & Writing",
    href: "/tools/word-character-counter",
  },
  {
    title: "Lorem Ipsum Generator",
    category: "Text & Writing",
    href: "/tools/lorem-ipsum-generator",
  },
  {
    title: "Remove Duplicate Lines",
    category: "Text & Writing",
    href: "/tools/remove-duplicate-lines",
  },
  {
    title: "Random Quote Generator",
    category: "Text & Writing",
    href: "/tools/random-quote-generator",
  },
  {
    title: "Case Converter",
    category: "Text & Writing",
    href: "/tools/case-converter",
  },
  {
    title: "Morse Code Translator",
    category: "Text & Writing",
    href: "/tools/morse-code-translator",
  },
  {
    title: "Text to Speech",
    category: "Text & Writing",
    href: "/tools/text-to-speech",
  },
  {
    title: "Online Notepad",
    category: "Text & Writing",
    href: "/tools/online-notepad",
  },

  // Brain Games
  {
    title: "Reaction Speed Test",
    category: "Brain Games",
    href: "/tools/reaction-speed-test",
  },
  {
    title: "Number Memory Test",
    category: "Brain Games",
    href: "/tools/number-memory-test",
  },
  {
    title: "Visual Memory Test",
    category: "Brain Games",
    href: "/tools/visual-memory-test",
  },
  {
    title: "Sequence Memory Test",
    category: "Brain Games",
    href: "/tools/sequence-memory-test",
  },
  {
    title: "Typing Speed Test",
    category: "Brain Games",
    href: "/tools/typing-speed-test",
  },
  {
    title: "Word Memory Test",
    category: "Brain Games",
    href: "/tools/word-memory-test",
  },
  {
    title: "Color Blindness Test",
    category: "Brain Games",
    href: "/tools/color-blindness-test",
  },
  {
    title: "Focus and Concentration Test",
    category: "Brain Games",
    href: "/tools/focus-test",
  },
  {
    title: "Mental Math Challenge",
    category: "Brain Games",
    href: "/tools/mental-math-challenge",
  },

  // Stress Relief Games
  {
    title: "Stress Relief Punch Game",
    category: "Stress Relief Games",
    href: "/tools/stress-relief-punch-game",
  },
  {
    title: "Roast My Profile",
    category: "Stress Relief Games",
    href: "/tools/roast-my-profile",
  },

  // Student Productivity
  {
    title: "Study Stopwatch & Tracker",
    category: "Student Productivity",
    href: "/tools/study-stopwatch",
  },
  {
    title: "Pomodoro Study Timer",
    category: "Student Productivity",
    href: "/tools/pomodoro-study-timer",
  },
  {
    title: "Smart Study Planner",
    category: "Student Productivity",
    href: "/tools/smart-study-planner",
  },
  {
    title: "Exam Countdown Tracker",
    category: "Student Productivity",
    href: "/tools/exam-countdown-tracker",
  },
  {
    title: "Study Habit Tracker",
    category: "Student Productivity",
    href: "/tools/study-habit-tracker",
  },
  {
    title: "Flashcard Maker",
    category: "Student Productivity",
    href: "/tools/flashcard-maker",
  },
  {
    title: "Spaced Repetition Planner",
    category: "Student Productivity",
    href: "/tools/spaced-repetition-planner",
  },
  {
    title: "Custom Quiz Maker",
    category: "Student Productivity",
    href: "/tools/custom-quiz-maker",
  },
  {
    title: "Syllabus Progress Tracker",
    category: "Student Productivity",
    href: "/tools/syllabus-progress-tracker",
  },
  {
    title: "Vocabulary Builder",
    category: "Student Productivity",
    href: "/tools/vocabulary-builder",
  },
  {
    title: "Cornell Notes Generator",
    category: "Student Productivity",
    href: "/tools/cornell-notes-generator",
  },
  {
    title: "Mind Map Maker",
    category: "Student Productivity",
    href: "/tools/mind-map-maker",
  },
  {
    title: "Printable Notebook Generator",
    category: "Student Productivity",
    href: "/tools/printable-notebook-generator",
  },
  {
    title: "Calligraphy Practice Sheet Generator",
    category: "Student Productivity",
    href: "/tools/calligraphy-practice-sheet-generator",
  },
  {
    title: "Essay Outline Builder",
    category: "Student Productivity",
    href: "/tools/essay-outline-builder",
  },
  {
    title: "Reading Progress Tracker",
    category: "Student Productivity",
    href: "/tools/reading-progress-tracker",
  },
  {
    title: "Random Study Topic Picker",
    category: "Student Productivity",
    href: "/tools/random-study-topic-picker",
  },
  {
    title: "Study Break Reminder",
    category: "Student Productivity",
    href: "/tools/study-break-reminder",
  },
  {
    title: "Lecture Note Organizer",
    category: "Student Productivity",
    href: "/tools/lecture-note-organizer",
  },
  {
    title: "Distraction Log Tracker",
    category: "Student Productivity",
    href: "/tools/distraction-log-tracker",
  },
  {
    title: "Study Group Session Planner",
    category: "Student Productivity",
    href: "/tools/study-group-session-planner",
  },

  // Home Improvement
  {
    title: "Board & Batten Calculator",
    category: "Home Improvement",
    href: "/tools/board-and-batten",
  },
  {
    title: "Board Feet Calculator",
    category: "Home Improvement",
    href: "/tools/board-feet-calculator",
  },
  {
    title: "French Drain Gravel Calculator",
    category: "Home Improvement",
    href: "/tools/french-drain-gravel-calculator",
  },
  {
    title: "Epoxy Floor Coating Calculator",
    category: "Home Improvement",
    href: "/tools/epoxy-floor-coating-calculator",
  },
  {
    title: "Stair Carpet Calculator",
    category: "Home Improvement",
    href: "/tools/stair-carpet-calculator",
  },
  {
    title: "Pattern-Aware Tile Calculator",
    category: "Home Improvement",
    href: "/tools/pattern-aware-tile-calculator",
  },
  {
    title: "PVC Panel Calculator",
    category: "Home Improvement",
    href: "/tools/pvc-panel-calculator",
  },
  {
    title: "Will It Fit?",
    category: "Home Improvement",
    href: "/tools/will-it-fit",
  },

  // Privacy Tools
  {
    title: "Offline Image Redactor",
    category: "Privacy Tools",
    href: "/tools/offline-image-redactor",
  },
  {
    title: "Local-Only Password Generator",
    category: "Privacy Tools",
    href: "/tools/local-only-password-generator",
  },

  // Developer Tools
  {
    title: "JWT Decoder",
    category: "Developer Tools",
    href: "/tools/jwt-decoder",
  },
  {
    title: "LLM Token Cost Calculator",
    category: "Developer Tools",
    href: "/tools/llm-token-cost-calculator",
  },
  {
    title: "Favicon Generator",
    category: "Developer Tools",
    href: "/tools/favicon-generator",
  },
  {
    title: "JSON Formatter",
    category: "Developer Tools",
    href: "/tools/json-formatter",
  },
  {
    title: "Regex Tester",
    category: "Developer Tools",
    href: "/tools/regex-tester",
  },
  {
    title: "XML Formatter",
    category: "Developer Tools",
    href: "/tools/xml-formatter",
  },
  {
    title: "Base64 Decoder",
    category: "Developer Tools",
    href: "/tools/base64-decoder",
  },
  {
    title: "Base64 Encoder",
    category: "Developer Tools",
    href: "/tools/base64-encoder",
  },
  {
    title: "UUID Generator",
    category: "Developer Tools",
    href: "/tools/uuid-generator",
  },
  {
    title: "JSON Validator",
    category: "Developer Tools",
    href: "/tools/json-validator",
  },
  {
    title: "URL Encoder/Decoder",
    category: "Developer Tools",
    href: "/tools/url-encoder-decoder",
  },
  {
    title: "YAML to JSON",
    category: "Developer Tools",
    href: "/tools/yaml-to-json",
  },
  {
    title: "SQL Formatter",
    category: "Developer Tools",
    href: "/tools/sql-formatter",
  },
  {
    title: "CSS Minifier",
    category: "Developer Tools",
    href: "/tools/css-minifier",
  },
  {
    title: "HTML Formatter",
    category: "Developer Tools",
    href: "/tools/html-formatter",
  },
  {
    title: "Markdown to HTML",
    category: "Developer Tools",
    href: "/tools/markdown-to-html",
  },
  {
    title: "JSON to CSV",
    category: "Developer Tools",
    href: "/tools/json-to-csv",
  },
  {
    title: "Text to Binary Converter",
    category: "Developer Tools",
    href: "/tools/text-to-binary-converter",
  },
  {
    title: "XML to JSON Converter",
    category: "Developer Tools",
    href: "/tools/xml-to-json-converter",
  },
  {
    title: "CSV to JSON Converter",
    category: "Developer Tools",
    href: "/tools/csv-to-json-converter",
  },
  {
    title: "HTML Entity Decoder",
    category: "Developer Tools",
    href: "/tools/html-entity-decoder",
  },
  {
    title: "CSS Gradient Generator",
    category: "Developer Tools",
    href: "/tools/css-gradient-generator",
  },
  {
    title: "Cron Expression Builder",
    category: "Developer Tools",
    href: "/tools/cron-expression-builder",
  },
  {
    title: "Placeholder Image Generator",
    category: "Developer Tools",
    href: "/tools/placeholder-image-generator",
  },
  {
    title: "SHA256 Checksum Generator",
    category: "Developer Tools",
    href: "/tools/sha256-checksum-generator",
  },
  {
    title: "Font Viewer",
    category: "Developer Tools",
    href: "/tools/font-viewer",
  },
  {
    title: "Hex Viewer",
    category: "Developer Tools",
    href: "/tools/hex-viewer",
  },

  // File & Data Tools
  {
    title: "CSV Viewer & Editor",
    category: "File & Data Tools",
    href: "/tools/csv-viewer-editor",
  },
  {
    title: "CSV Merger",
    category: "File & Data Tools",
    href: "/tools/csv-merger",
  },
  {
    title: "CSV Splitter",
    category: "File & Data Tools",
    href: "/tools/csv-splitter",
  },
  {
    title: "ZIP Extractor",
    category: "File & Data Tools",
    href: "/tools/zip-extractor",
  },
  {
    title: "ZIP Creator",
    category: "File & Data Tools",
    href: "/tools/zip-creator",
  },

  // Creators
  {
    title: "Photo-to-Coloring-Page Converter",
    category: "Creators",
    href: "/tools/photo-to-coloring-page-converter",
  },
  {
    title: "Photo to Pixel Art Converter",
    category: "Creators",
    href: "/tools/photo-to-pixel-art-converter",
  },
  {
    title: "ASCII Art Generator",
    category: "Creators",
    href: "/tools/ascii-art-generator",
  },
  {
    title: "Fake Chat Generator",
    category: "Creators",
    href: "/tools/fake-chat-generator",
  },
  {
    title: "Greeting Card Generator",
    category: "Creators",
    href: "/tools/greeting-card-generator",
  },
  {
    title: "YouTube Tags Generator",
    category: "Creators",
    href: "/tools/youtube-tags-generator",
  },

  // Business
  {
    title: "Freelancer Scope Guard",
    category: "Business",
    href: "/tools/freelancer-scope-guard",
  },
  {
    title: "Digital Stamp Generator",
    category: "Business",
    href: "/tools/stamp-generator",
  },
  {
    title: "Barcode Generator",
    category: "Business",
    href: "/tools/barcode-generator",
  },
  {
    title: "QR Code Generator",
    category: "Business",
    href: "/tools/qr-code-generator",
  },
  {
    title: "WiFi QR Code Generator",
    category: "Business",
    href: "/tools/wifi-qr-code-generator",
  },
  {
    title: "vCard QR Code Generator",
    category: "Business",
    href: "/tools/vcard-qr-generator",
  },
  {
    title: "Bulk QR Code Generator",
    category: "Business",
    href: "/tools/bulk-qr-code-generator",
  },
  {
    title: "Bulk Barcode Generator",
    category: "Business",
    href: "/tools/bulk-barcode-generator",
  },
  {
    title: "QR Code Scanner",
    category: "Business",
    href: "/tools/qr-code-scanner",
  },
  {
    title: "Barcode Scanner",
    category: "Business",
    href: "/tools/barcode-scanner",
  },

  // Pets
  {
    title: "Exotic Pet Feeding Tracker",
    category: "Pets",
    href: "/tools/exotic-pet-nutrition-calculator",
  },
];

const groupedTools = allTools.reduce<Record<string, Tool[]>>((groups, tool) => {
  if (!groups[tool.category]) {
    groups[tool.category] = [];
  }
  groups[tool.category].push(tool);
  return groups;
}, {});

export default function Home() {
  return (
    <div className="animate-fade-in">
      {/* Hero */}
      <section className="home-hero">
        <div className="home-hero-copy">
          <span className="home-hero-badge">
            <span aria-hidden="true" /> Thoughtful tools. Private by design.
          </span>

          <h1>
            Small tools.
            <br />
            <span>Less friction.</span>
          </h1>

          <p>
            A considered collection of useful utilities for work and everyday
            life. No account required, and most tools process your data right in
            your browser.
          </p>

          <div className="home-hero-actions">
            <Link href="#tools" className="btn">
              Explore all tools <span aria-hidden="true">↓</span>
            </Link>

            <Link href="/about" className="home-secondary-link">
              How ToolsAB works <span aria-hidden="true">↗</span>
            </Link>
          </div>

          <ul className="home-trust-points" aria-label="ToolsAB benefits">
            <li>
              <span aria-hidden="true">✓</span> No sign-up
            </li>
            <li>
              <span aria-hidden="true">✓</span> Privacy-minded
            </li>
            <li>
              <span aria-hidden="true">✓</span> Free to use
            </li>
          </ul>
        </div>

        <div className="home-hero-visual" aria-hidden="true">
          <div className="home-hero-glow" />

          <div className="home-showcase-card">
            <div className="home-showcase-top">
              <span>DAILY TOOLKIT</span>
              <span className="home-live-dot" /> READY WHEN YOU ARE
            </div>

            <div className="home-showcase-heading">
              Make room for
              <br />
              the work that matters.
            </div>

            <div className="home-showcase-grid">
              <span>
                <i>01</i> Calculate
              </span>
              <span>
                <i>02</i> Create
              </span>
              <span>
                <i>03</i> Organize
              </span>
              <span>
                <i>04</i> Protect
              </span>
            </div>

            <div className="home-showcase-footer">
              <span>Useful by nature</span>
              <span>↗</span>
            </div>
          </div>

          <div className="home-privacy-float">
            <span aria-hidden="true">✦</span>
            <span>
              <strong>Made for your browser</strong>
              <small>Your work stays yours</small>
            </span>
          </div>
        </div>
      </section>

      {/* Tools heading */}
      <div className="tools-section-heading" id="tools">
        <div>
          <p className="section-eyebrow">THE TOOLBOX</p>
          <h4>Find your next useful thing</h4>
        </div>

        <p>Simple, focused tools for the little jobs that add up.</p>
      </div>

      {/* Grouped tools */}
      <div style={{ display: "flex", flexDirection: "column", gap: "2.5rem" }}>
        {Object.entries(groupedTools).map(([category, tools], groupIndex) => (
          <section key={category} aria-labelledby={`category-${groupIndex}`}>
            <div className="tools-section-heading">
              <div>
                <p className="section-eyebrow">EXPLORE CATEGORY</p>
                <h2 id={`category-${groupIndex}`}>{category}</h2>
              </div>

              <p>
                {tools.length} {tools.length === 1 ? "tool" : "tools"}
              </p>
            </div>

            <div className="tools-grid">
              {tools.map((tool, index) => (
                <Link
                  href={tool.href}
                  key={tool.href}
                  className="tool-card"
                  style={{
                    animationDelay: `${(groupIndex * 3 + index) * 0.05}s`,
                  }}
                >
                  <div className="tool-card-top">
                    <span className="tool-category">{tool.category}</span>
                    <span className="tool-arrow">↗</span>
                  </div>

                  <h2>{tool.title}</h2>
                </Link>
              ))}
            </div>
          </section>
        ))}
      </div>

      {/* About */}
      <div className="article-content">
        <h2>Why Build ToolsAB?</h2>

        <p>
          If you have ever searched for a simple calculator or image converter,
          you know the frustration. Many websites are cluttered with intrusive
          pop-up ads, force you to create an account, or upload files without
          clearly explaining how they are processed.
        </p>

        <p>
          I built ToolsAB to fix this. As a developer, I wanted a clean, fast,
          and ad-light environment where people could solve everyday problems in
          seconds. Most tools process data in your browser; PDF conversions use
          a processing service and explain that before you upload.
        </p>

        <h2>How Our &quot;Client-Side&quot; Tools Work</h2>

        <p>
          Many tools on this site process data locally in your browser. PDF
          conversion tools are an exception: files are sent to a processing
          service, as explained on each PDF tool page.
        </p>

        <p>
          Browser-based tools keep their processing on your device. Some save
          drafts in browser storage or create shareable links; each page
          explains those behaviors so you can choose what to save or share.
        </p>
      </div>
    </div>
  );
}
