"use client";

import { useEffect, useRef, useState } from "react";
import ToolShell from "../ToolShell";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type Occasion = { name: string; title: string; message: string; icon?: string; alts?: string[] };
type Country = { name: string; flag: string; occasions: Occasion[] };
type Frame = "classic" | "double" | "corners" | "none";
type Ratio = "portrait" | "square" | "story" | "wide";
type PhotoShape = "circle" | "rounded" | "square";
type PhotoPos = "top" | "bottom";
type PhotoSize = "s" | "m" | "l";
type Anim =
  | "none"
  | "sparkle"
  | "hearts"
  | "confetti"
  | "snow"
  | "balloons"
  | "glow"
  | "petals"
  | "bubbles"
  | "fireflies"
  | "stars"
  | "fireworks"
  | "butterflies"
  | "leaves"
  | "lanterns"
  | "shooting-stars"
  | "bokeh";
type Reveal = "none" | "flip" | "unfold" | "curtain" | "wipe" | "fade" | "zoom" | "shutter" | "spotlight" | "burst";
type Tab = "content" | "style" | "photo" | "motion";
type Pattern = "none" | "dots" | "stripes" | "rays" | "grid" | "waves" | "diamonds" | "floral";

type CardState = {
  country: string;
  occasion: string;
  title: string;
  message: string;
  recipient: string;
  sender: string;
  icon: string;
  design: string;
  customStops: [string, string, string];
  customAccent: string;
  customPattern: Pattern;
  frame: Frame;
  font: string;
  titleColor: string | null;
  messageColor: string | null;
  textScale: number;
  ratio: Ratio;
  showBrand: boolean;
  photoPos: PhotoPos;
  photoShape: PhotoShape;
  photoSize: PhotoSize;
  photoZoom: number;
  photoX: number;
  photoY: number;
  animation: Anim;
  animationSpeed: number;
  animationDensity: number;
  animationVariant: number;
  reveal: Reveal;
  revealVariant: number;
};

type Design = {
  id: string;
  name: string;
  stops: [string, string, string];
  title: string;
  text: string;
  accent: string;
  pattern: Pattern;
  dark: boolean;
};

/* ------------------------------------------------------------------ */
/* Data                                                                */
/* ------------------------------------------------------------------ */

const o = (name: string, title: string, message: string, icon?: string, alts?: string[]): Occasion => ({
  name,
  title,
  message,
  icon,
  alts,
});

const universalOccasions: Occasion[] = [
  o("Birthday", "Happy Birthday!", "Wishing you a wonderful birthday filled with happiness, love and beautiful memories!", "🎂", [
    "Another year older, another year brighter. May this one be your best yet!",
    "Today is all about you. Eat the cake, make a wish and enjoy every moment!",
  ]),
  o("Anniversary", "Happy Anniversary!", "May your love and happiness continue to grow with every passing year.", "🥂", [
    "Cheers to the love you share and to many more years together.",
    "Two hearts, one beautiful journey. Happy anniversary!",
  ]),
  o("Wedding", "Congratulations!", "Wishing you a lifetime of love, laughter and togetherness.", "💍", [
    "May your marriage be filled with endless joy, trust and companionship.",
    "Here's to love, to forever, and to the beautiful beginning of your new life together.",
  ]),
  o("Thank You", "Thank You!", "Your kindness means more than words can express. Thank you!", "🙏", [
    "I'm so grateful for everything you do. You make a real difference.",
    "Thank you for being there. It meant the world to me.",
  ]),
  o("Congratulations", "Congratulations!", "Wishing you continued success and happiness in everything you do.", "🎉", [
    "You worked hard and it shows. So proud of you!",
    "What a fantastic achievement. Here's to even bigger things ahead!",
  ]),
  o("Good Morning", "Good Morning!", "May your day begin with a smile and be filled with wonderful moments.", "🌅", [
    "A fresh day, a fresh start. Go make it a great one!",
    "Rise and shine. Today is full of possibilities.",
  ]),
  o("Good Night", "Good Night!", "Wishing you peaceful dreams and a beautiful tomorrow.", "🌙", [
    "Rest well. Tomorrow is a new chance to shine.",
    "Close your eyes, let go of the day and sleep peacefully.",
  ]),
  o("Get Well Soon", "Get Well Soon!", "Sending warm wishes for a speedy recovery and brighter days ahead.", "💐", [
    "Thinking of you and hoping you feel better every single day.",
    "Rest, recover and take all the time you need. We're all rooting for you.",
  ]),
  o("Friendship", "Best Friends Forever!", "Life is more beautiful with a friend like you. Thank you for being there.", "🤝", [
    "Good friends are rare treasures. I'm lucky to have you.",
    "Through every laugh and every challenge, you've been by my side. Thank you.",
  ]),
  o("Love", "With Love", "Sending you love, warmth and happiness today and always.", "❤️", [
    "You are my today and all of my tomorrows.",
    "Every moment with you is a gift I'll always treasure.",
  ]),
  o("New Year", "Happy New Year!", "May the new year bring new opportunities, good health and endless happiness.", "🎆", [
    "Here's to fresh starts, big dreams and a year full of joy.",
    "Wishing you 365 days of health, happiness and success.",
  ]),
  o("Christmas", "Merry Christmas!", "May your Christmas be filled with love, laughter and magical moments.", "🎄", [
    "Wishing you peace, joy and warmth this holiday season.",
  ]),
  o("Sorry", "I'm Sorry", "I truly regret what happened and I hope we can make things right.", "🕊️"),
  o("Good Luck", "Good Luck!", "Believe in yourself. You've got everything it takes to succeed.", "🍀", [
    "Go give it your best. We're cheering for you!",
  ]),
];

const countries: Country[] = [
  {
    name: "India",
    flag: "🇮🇳",
    occasions: [
      o("Diwali", "Happy Diwali!", "May the festival of lights bring happiness, prosperity and success to your home.", "🪔", [
        "May the glow of diyas light up your life with joy, health and good fortune.",
      ]),
      o("Holi", "Happy Holi!", "May your life be filled with beautiful colours, joy and wonderful memories.", "🎨"),
      o("Eid", "Eid Mubarak!", "Wishing you and your family peace, happiness and countless blessings.", "🌙"),
      o("Durga Puja", "Subho Durga Puja!", "May Maa Durga bless you with strength, happiness and prosperity.", "🔱"),
      o("Kali Puja", "Subho Kali Puja!", "May Maa Kali destroy all negativity and fill your life with light and courage.", "🪔"),
      o("Saraswati Puja", "Happy Saraswati Puja!", "May Maa Saraswati bless you with wisdom, knowledge and creativity.", "📚"),
      o("Bengali New Year", "Subho Noboborsho!", "Wishing you a new year filled with happiness, health and prosperity.", "🌺"),
      o("Raksha Bandhan", "Happy Raksha Bandhan!", "Celebrating the special bond of love, care and togetherness.", "🧵"),
      o("Navratri", "Happy Navratri!", "May the nine nights bring you devotion, energy and divine blessings.", "🔱"),
      o("Dussehra", "Happy Dussehra!", "May good always triumph over evil in your life. Wishing you victory and joy.", "🏹"),
      o("Janmashtami", "Happy Janmashtami!", "May Lord Krishna's blessings fill your home with love and happiness.", "🦚"),
      o("Pongal", "Happy Pongal!", "May this harvest festival bring abundance, good health and happiness.", "🌾"),
      o("Makar Sankranti", "Happy Makar Sankranti!", "May the sun bring warmth, new hope and prosperity into your life.", "🪁"),
      o("Onam", "Happy Onam!", "Wishing you a joyful Onam filled with prosperity and togetherness.", "🌼"),
      o("Ganesh Chaturthi", "Ganesh Chaturthi Wishes", "May Lord Ganesha remove every obstacle and bless you with success.", "🐘"),
      o("Guru Nanak Jayanti", "Happy Guru Nanak Jayanti!", "May Guru Nanak's teachings guide you towards peace and kindness.", "🙏"),
      o("Republic Day", "Happy Republic Day!", "Celebrating the Constitution, unity and democratic spirit of India.", "🇮🇳"),
      o("Independence Day", "Happy Independence Day!", "Celebrating freedom, unity and the spirit of our nation.", "🇮🇳"),
    ],
  },
  {
    name: "Bangladesh",
    flag: "🇧🇩",
    occasions: [
      o("Pohela Boishakh", "Shubho Noboborsho!", "Wishing you a Bengali New Year full of joy, health and prosperity.", "🌺"),
      o("Eid al-Fitr", "Eid Mubarak!", "May this Eid bring peace, blessings and happiness to you and your family.", "🌙"),
      o("Victory Day", "Happy Victory Day!", "Remembering the sacrifices that gave us freedom. Joy Bangla!", "🇧🇩"),
      o("International Mother Language Day", "Amar Ekushey", "Honouring the language movement and the love for our mother tongue.", "🕯️"),
      o("Durga Puja", "Subho Durga Puja!", "May Maa Durga bless you with strength, happiness and prosperity.", "🔱"),
    ],
  },
  {
    name: "United States",
    flag: "🇺🇸",
    occasions: [
      o("Thanksgiving", "Happy Thanksgiving!", "Wishing you a day filled with gratitude, warmth and family happiness.", "🦃"),
      o("Halloween", "Happy Halloween!", "Wishing you a spooky, fun-filled Halloween!", "🎃"),
      o("Independence Day", "Happy 4th of July!", "Celebrating freedom, unity and the spirit of independence.", "🎆"),
      o("Memorial Day", "Memorial Day", "Remembering and honoring those who made the ultimate sacrifice.", "🇺🇸"),
      o("Valentine's Day", "Happy Valentine's Day!", "You make every day feel special. Happy Valentine's Day!", "💘"),
      o("Mother's Day", "Happy Mother's Day!", "Thank you for your endless love, care and kindness.", "🌷"),
      o("Father's Day", "Happy Father's Day!", "Wishing you a wonderful day filled with love and appreciation.", "👔"),
    ],
  },
  {
    name: "United Kingdom",
    flag: "🇬🇧",
    occasions: [
      o("Easter", "Happy Easter!", "May this Easter bring hope, joy and new beginnings.", "🐣"),
      o("Bonfire Night", "Happy Bonfire Night!", "Wishing you a bright and wonderful Bonfire Night!", "🎇"),
      o("Boxing Day", "Happy Boxing Day!", "Wishing you a relaxed and joyful day after the Christmas celebrations.", "🎁"),
      o("Mother's Day", "Happy Mother's Day!", "Thank you for your endless love, care and kindness.", "🌷"),
      o("Father's Day", "Happy Father's Day!", "Wishing you a wonderful day filled with love and appreciation.", "👔"),
    ],
  },
  {
    name: "Canada",
    flag: "🇨🇦",
    occasions: [
      o("Canada Day", "Happy Canada Day!", "Celebrating the spirit, diversity and beauty of Canada.", "🍁"),
      o("Thanksgiving", "Happy Thanksgiving!", "Wishing you a warm day filled with gratitude and togetherness.", "🦃"),
      o("Victoria Day", "Happy Victoria Day!", "Wishing you a relaxing and joyful holiday.", "👑"),
      o("Remembrance Day", "Lest We Forget", "Honouring the courage and sacrifice of those who served.", "🌺"),
    ],
  },
  {
    name: "Australia",
    flag: "🇦🇺",
    occasions: [
      o("Australia Day", "Happy Australia Day!", "Celebrating the people, places and spirit of Australia.", "🦘"),
      o("ANZAC Day", "Lest We Forget", "Remembering and honoring the service and sacrifice of the ANZACs.", "🌺"),
      o("Easter", "Happy Easter!", "May your Easter be filled with happiness and fresh beginnings.", "🐣"),
      o("Summer Christmas", "Merry Christmas!", "Wishing you a sunny, joyful and memorable Christmas.", "🏖️"),
    ],
  },
  {
    name: "Japan",
    flag: "🇯🇵",
    occasions: [
      o("Japanese New Year", "あけましておめでとう!", "Wishing you happiness, health and prosperity in the new year.", "🎍"),
      o("Cherry Blossom", "Happy Sakura Season!", "May this beautiful season bring fresh beginnings and happiness.", "🌸"),
      o("Children's Day", "Happy Children's Day!", "Wishing every child a bright, happy and wonderful future.", "🎏"),
      o("Tanabata", "Happy Tanabata!", "May your wishes and dreams come true under the stars.", "🎋"),
    ],
  },
  {
    name: "South Korea",
    flag: "🇰🇷",
    occasions: [
      o("Seollal", "새해 복 많이 받으세요!", "Wishing you good fortune, health and happiness in the new year.", "🧧"),
      o("Chuseok", "Happy Chuseok!", "May your harvest moon bring family reunion and abundant blessings.", "🌕"),
      o("Parents' Day", "Happy Parents' Day!", "Thank you for your endless love and sacrifice.", "💐"),
    ],
  },
  {
    name: "China",
    flag: "🇨🇳",
    occasions: [
      o("Lunar New Year", "Happy Lunar New Year!", "Wishing you good fortune, happiness and prosperity.", "🧧"),
      o("Mid-Autumn Festival", "Happy Mid-Autumn Festival!", "May your family enjoy reunion, happiness and a beautiful full moon.", "🥮"),
      o("Dragon Boat Festival", "Happy Dragon Boat Festival!", "Wishing you health, happiness and good fortune.", "🐉"),
    ],
  },
  {
    name: "Germany",
    flag: "🇩🇪",
    occasions: [
      o("Weihnachten", "Frohe Weihnachten!", "Wishing you a peaceful Christmas and a happy holiday season.", "🎄"),
      o("Easter", "Frohe Ostern!", "May your Easter bring joy, hope and new beginnings.", "🐣"),
      o("Oktoberfest", "Happy Oktoberfest!", "Wishing you a cheerful celebration filled with friendship and fun.", "🍺"),
      o("German Unity Day", "Happy German Unity Day!", "Celebrating unity, freedom and togetherness.", "🇩🇪"),
    ],
  },
  {
    name: "France",
    flag: "🇫🇷",
    occasions: [
      o("Bastille Day", "Bonne Fête Nationale!", "Wishing you a joyful celebration of freedom and unity.", "🇫🇷"),
      o("Noël", "Joyeux Noël!", "May your Christmas be filled with peace and happiness.", "🎄"),
      o("Pâques", "Joyeuses Pâques!", "Wishing you a beautiful Easter filled with joy.", "🐣"),
    ],
  },
  {
    name: "Italy",
    flag: "🇮🇹",
    occasions: [
      o("Natale", "Buon Natale!", "Wishing you a Christmas full of warmth, family and delicious food.", "🎄"),
      o("Pasqua", "Buona Pasqua!", "May your Easter be filled with peace, joy and togetherness.", "🐣"),
      o("Republic Day", "Buona Festa della Repubblica!", "Celebrating the unity and spirit of Italy.", "🇮🇹"),
    ],
  },
  {
    name: "Spain",
    flag: "🇪🇸",
    occasions: [
      o("Navidad", "¡Feliz Navidad!", "Wishing you a Christmas full of love, peace and happiness.", "🎄"),
      o("Three Kings Day", "¡Feliz Día de Reyes!", "May the Three Kings bring you joy, hope and wonderful surprises.", "👑"),
      o("La Tomatina", "¡Feliz Tomatina!", "Wishing you a messy, joyful and unforgettable celebration.", "🍅"),
    ],
  },
  {
    name: "Brazil",
    flag: "🇧🇷",
    occasions: [
      o("Carnival", "Happy Carnival!", "May your days be filled with music, colour and celebration.", "🎭"),
      o("Festa Junina", "Feliz Festa Junina!", "Wishing you a joyful celebration full of warmth and happiness.", "🔥"),
      o("Dia da Independência", "Feliz Dia da Independência!", "Celebrating the spirit and pride of Brazil.", "🇧🇷"),
      o("Natal", "Feliz Natal!", "Wishing you love, peace and happiness this Christmas.", "🎄"),
    ],
  },
  {
    name: "Mexico",
    flag: "🇲🇽",
    occasions: [
      o("Day of the Dead", "Día de Muertos", "Honouring memories, family and the lives that remain in our hearts.", "💀"),
      o("Independence Day", "¡Viva México!", "Celebrating the culture, history and spirit of Mexico.", "🇲🇽"),
      o("Navidad", "¡Feliz Navidad!", "Wishing you a Christmas full of love and togetherness.", "🎄"),
    ],
  },
  {
    name: "United Arab Emirates",
    flag: "🇦🇪",
    occasions: [
      o("Eid al-Fitr", "Eid Mubarak!", "May this special occasion bring peace, blessings and happiness.", "🌙"),
      o("Eid al-Adha", "Eid Mubarak!", "Wishing you and your loved ones joy, peace and prosperity.", "🕌"),
      o("UAE National Day", "Happy UAE National Day!", "Celebrating the unity, progress and spirit of the UAE.", "🇦🇪"),
    ],
  },
  {
    name: "South Africa",
    flag: "🇿🇦",
    occasions: [
      o("Freedom Day", "Happy Freedom Day!", "Celebrating freedom, equality and unity.", "🕊️"),
      o("Heritage Day", "Happy Heritage Day!", "Celebrating the cultures and traditions that make us unique.", "🌍"),
      o("Summer Christmas", "Merry Christmas!", "Wishing you a joyful festive season.", "🎄"),
    ],
  },
];

const curatedDesigns: Design[] = [
  { id: "sunset", name: "Golden sunset", stops: ["#3b1405", "#c2410c", "#f59e0b"], title: "#ffffff", text: "#ffe9b8", accent: "#ffd27a", pattern: "rays", dark: true },
  { id: "rose", name: "Rose garden", stops: ["#4a0d2a", "#be185d", "#f9a8d4"], title: "#ffffff", text: "#ffe4ef", accent: "#ffd1e6", pattern: "dots", dark: true },
  { id: "ocean", name: "Ocean blue", stops: ["#06243a", "#0369a1", "#38bdf8"], title: "#ffffff", text: "#e0f2fe", accent: "#bae6fd", pattern: "stripes", dark: true },
  { id: "emerald", name: "Emerald", stops: ["#052e16", "#15803d", "#34d399"], title: "#ffffff", text: "#dcfce7", accent: "#bbf7d0", pattern: "dots", dark: true },
  { id: "royal", name: "Royal purple", stops: ["#1e0a4a", "#7e22ce", "#c084fc"], title: "#ffffff", text: "#f3e8ff", accent: "#e9d5ff", pattern: "rays", dark: true },
  { id: "midnight", name: "Midnight gold", stops: ["#050b1f", "#14264d", "#2b4a8a"], title: "#f5d37a", text: "#e6ecff", accent: "#f5d37a", pattern: "dots", dark: true },
  { id: "festive", name: "Festive red", stops: ["#450a0a", "#b91c1c", "#ef4444"], title: "#fde68a", text: "#ffe4e6", accent: "#fcd34d", pattern: "rays", dark: true },
  { id: "slate", name: "Slate", stops: ["#0f172a", "#1e293b", "#334155"], title: "#ffffff", text: "#cbd5e1", accent: "#fb923c", pattern: "stripes", dark: true },
  { id: "cream", name: "Elegant cream", stops: ["#fffbeb", "#fde9b8", "#f3cf8a"], title: "#7c2d12", text: "#78350f", accent: "#b45309", pattern: "dots", dark: false },
  { id: "blush", name: "Blush", stops: ["#fff1f2", "#ffe0e6", "#fbcfe8"], title: "#9d174d", text: "#831843", accent: "#db2777", pattern: "none", dark: false },
  { id: "mint", name: "Fresh mint", stops: ["#ecfdf5", "#d1fae5", "#a7f3d0"], title: "#065f46", text: "#064e3b", accent: "#059669", pattern: "dots", dark: false },
  { id: "sky", name: "Soft sky", stops: ["#f0f9ff", "#e0f2fe", "#bae6fd"], title: "#075985", text: "#0c4a6e", accent: "#0284c7", pattern: "stripes", dark: false },
  { id: "lavender", name: "Lavender dream", stops: ["#21133f", "#6d4ba1", "#c4a7ed"], title: "#ffffff", text: "#f0e9ff", accent: "#e1caff", pattern: "floral", dark: true },
  { id: "meadow", name: "Summer meadow", stops: ["#164e36", "#4d9b62", "#c4dd91"], title: "#ffffff", text: "#efffe4", accent: "#e4f5b4", pattern: "dots", dark: true },
  { id: "coral", name: "Coral reef", stops: ["#7f1d38", "#ef6475", "#ffc9a9"], title: "#ffffff", text: "#fff1e8", accent: "#ffe0bb", pattern: "waves", dark: true },
  { id: "aurora", name: "Aurora", stops: ["#061b36", "#125f74", "#5d4ba3"], title: "#f0fffc", text: "#d8f8f2", accent: "#83f0d0", pattern: "rays", dark: true },
  { id: "citrus", name: "Citrus pop", stops: ["#fef9c3", "#bef264", "#4ade80"], title: "#14532d", text: "#365314", accent: "#15803d", pattern: "diamonds", dark: false },
  { id: "peach", name: "Peach blossom", stops: ["#fff7ed", "#fed7aa", "#fda4af"], title: "#9a3412", text: "#7c2d12", accent: "#c2410c", pattern: "floral", dark: false },
  { id: "sapphire", name: "Sapphire night", stops: ["#071a52", "#1d4ed8", "#60a5fa"], title: "#ffffff", text: "#dbeafe", accent: "#bfdbfe", pattern: "diamonds", dark: true },
  { id: "berry", name: "Berry velvet", stops: ["#3b0764", "#9333ea", "#e879f9"], title: "#ffffff", text: "#f5d0fe", accent: "#f0abfc", pattern: "waves", dark: true },
  { id: "terracotta", name: "Terracotta", stops: ["#7c2d12", "#c05b35", "#f2b880"], title: "#fff7ed", text: "#ffedd5", accent: "#fed7aa", pattern: "stripes", dark: true },
  { id: "ice", name: "Glacier", stops: ["#164e63", "#67b7c8", "#d9f3f5"], title: "#ffffff", text: "#ecfeff", accent: "#cffafe", pattern: "grid", dark: true },
  { id: "monochrome", name: "Monochrome", stops: ["#111827", "#4b5563", "#9ca3af"], title: "#ffffff", text: "#f3f4f6", accent: "#e5e7eb", pattern: "diamonds", dark: true },
  { id: "orchid", name: "Orchid haze", stops: ["#fdf4ff", "#f5d0fe", "#c4b5fd"], title: "#701a75", text: "#581c87", accent: "#a21caf", pattern: "rays", dark: false },
  { id: "lagoon", name: "Tropical lagoon", stops: ["#064e3b", "#0f9f91", "#67e8d2"], title: "#ffffff", text: "#d1fae5", accent: "#a7f3d0", pattern: "waves", dark: true },
  { id: "lemonade", name: "Pink lemonade", stops: ["#fff1f2", "#fbcfe8", "#fde68a"], title: "#9d174d", text: "#831843", accent: "#e11d48", pattern: "dots", dark: false },
  { id: "night-sky", name: "Night sky", stops: ["#020617", "#172554", "#312e81"], title: "#fef3c7", text: "#e0e7ff", accent: "#fde68a", pattern: "rays", dark: true },
  { id: "candy", name: "Candy shop", stops: ["#fce7f3", "#f9a8d4", "#c4b5fd"], title: "#831843", text: "#701a75", accent: "#a21caf", pattern: "dots", dark: false },
];

const generatedThemeFamilies = [
  { name: "Starlit", hue: 232 },
  { name: "Jade", hue: 150 },
  { name: "Desert", hue: 28 },
  { name: "Orchid", hue: 292 },
  { name: "Lagoon", hue: 184 },
  { name: "Rosewood", hue: 342 },
  { name: "Citrus", hue: 92 },
  { name: "Glacier", hue: 202 },
  { name: "Ember", hue: 8 },
  { name: "Iris", hue: 264 },
  { name: "Meadow", hue: 112 },
  { name: "Amethyst", hue: 278 },
  { name: "Tidepool", hue: 168 },
  { name: "Copper", hue: 20 },
  { name: "Peony", hue: 324 },
  { name: "Sapphire", hue: 218 },
  { name: "Clover", hue: 132 },
  { name: "Marigold", hue: 44 },
  { name: "Twilight", hue: 248 },
  { name: "Coral", hue: 4 },
];
const generatedPatterns: Pattern[] = ["dots", "stripes", "rays", "grid", "waves", "diamonds", "floral", "none"];

function hslToHex(hue: number, saturation: number, lightness: number): string {
  const s = saturation / 100;
  const l = lightness / 100;
  const chroma = (1 - Math.abs(2 * l - 1)) * s;
  const section = hue / 60;
  const secondary = chroma * (1 - Math.abs((section % 2) - 1));
  const [r, g, b] =
    section < 1 ? [chroma, secondary, 0] :
    section < 2 ? [secondary, chroma, 0] :
    section < 3 ? [0, chroma, secondary] :
    section < 4 ? [0, secondary, chroma] :
    section < 5 ? [secondary, 0, chroma] : [chroma, 0, secondary];
  const offset = l - chroma / 2;
  return `#${[r, g, b].map((channel) => Math.round((channel + offset) * 255).toString(16).padStart(2, "0")).join("")}`;
}

const generatedDesigns: Design[] = Array.from({ length: 1000 }, (_, index) => {
  const family = generatedThemeFamilies[Math.floor(index / 50)];
  const variant = (index % 50) + 1;
  const hue = (family.hue + (variant - 1) * 13) % 360;
  const dark = variant % 2 === 1;
  const colors: [string, string, string] = dark
    ? [hslToHex(hue, 68, 9), hslToHex((hue + 18) % 360, 72, 22), hslToHex((hue + 42) % 360, 78, 38)]
    : [hslToHex(hue, 82, 97), hslToHex((hue + 18) % 360, 84, 89), hslToHex((hue + 42) % 360, 80, 79)];
  return {
    id: `generated-${String(index + 1).padStart(4, "0")}`,
    name: `${family.name} ${String(variant).padStart(2, "0")}`,
    stops: colors,
    title: dark ? "#ffffff" : hslToHex((hue + 190) % 360, 76, 24),
    text: dark ? "#f1f5f9" : hslToHex((hue + 190) % 360, 62, 30),
    accent: dark ? hslToHex((hue + 55) % 360, 86, 74) : hslToHex((hue + 190) % 360, 78, 42),
    pattern: generatedPatterns[(variant - 1) % generatedPatterns.length],
    dark,
  };
});
const designs: Design[] = [...curatedDesigns, ...generatedDesigns];

const fonts = [
  { id: "serif", name: "Classic", css: "Georgia, 'Times New Roman', serif", weight: "700" },
  { id: "palatino", name: "Elegant", css: "'Palatino Linotype', 'Book Antiqua', Palatino, serif", weight: "700" },
  { id: "sans", name: "Modern", css: "'Segoe UI', Helvetica, Arial, sans-serif", weight: "700" },
  { id: "round", name: "Friendly", css: "'Trebuchet MS', 'Lucida Grande', sans-serif", weight: "700" },
  { id: "script", name: "Script", css: "'Brush Script MT', 'Segoe Script', 'Lucida Handwriting', cursive", weight: "400" },
  { id: "poster", name: "Poster", css: "Impact, 'Arial Black', sans-serif", weight: "400" },
];

const ratios: Record<Ratio, { w: number; h: number; label: string }> = {
  portrait: { w: 1080, h: 1350, label: "Portrait" },
  square: { w: 1080, h: 1080, label: "Square" },
  story: { w: 1080, h: 1920, label: "Story" },
  wide: { w: 1600, h: 1000, label: "Wide" },
};

const frames: { id: Frame; label: string }[] = [
  { id: "classic", label: "Classic" },
  { id: "double", label: "Double" },
  { id: "corners", label: "Corners" },
  { id: "none", label: "None" },
];

const animations: { id: Anim; name: string; icon: string }[] = [
  { id: "none", name: "None", icon: "⛔" },
  { id: "sparkle", name: "Sparkles", icon: "✨" },
  { id: "hearts", name: "Hearts", icon: "💖" },
  { id: "confetti", name: "Confetti", icon: "🎊" },
  { id: "snow", name: "Snowfall", icon: "❄️" },
  { id: "balloons", name: "Balloons", icon: "🎈" },
  { id: "glow", name: "Soft glow", icon: "🌟" },
  { id: "petals", name: "Falling petals", icon: "🌸" },
  { id: "bubbles", name: "Bubbles", icon: "🫧" },
  { id: "fireflies", name: "Fireflies", icon: "✨" },
  { id: "stars", name: "Twinkling stars", icon: "⭐" },
  { id: "fireworks", name: "Fireworks", icon: "🎆" },
  { id: "butterflies", name: "Butterflies", icon: "🦋" },
  { id: "leaves", name: "Floating leaves", icon: "🍃" },
  { id: "lanterns", name: "Rising lanterns", icon: "🏮" },
  { id: "shooting-stars", name: "Shooting stars", icon: "☄️" },
  { id: "bokeh", name: "Dreamy bokeh", icon: "🫧" },
];

const reveals: { id: Reveal; name: string; icon: string }[] = [
  { id: "none", name: "No opening", icon: "🖼️" },
  { id: "flip", name: "Flip open", icon: "↪️" },
  { id: "unfold", name: "Unfold", icon: "📖" },
  { id: "curtain", name: "Curtain", icon: "🎭" },
  { id: "wipe", name: "Wipe reveal", icon: "🌅" },
  { id: "fade", name: "Fade in", icon: "✨" },
  { id: "zoom", name: "Zoom open", icon: "🔍" },
  { id: "shutter", name: "Shutter", icon: "🪟" },
  { id: "spotlight", name: "Spotlight", icon: "🔦" },
  { id: "burst", name: "Starburst", icon: "💥" },
];

type StyleOption<T extends string> = { id: number; type: T; variant: number; label: string };
type StyleGroup<T extends string> = { family: { id: T; name: string; icon: string }; options: StyleOption<T>[] };

function createStyleGroups<T extends string>(families: { id: T; name: string; icon: string }[], total: number, label: string): StyleGroup<T>[] {
  let nextId = 1;
  const baseCount = Math.floor(total / families.length);
  const remainder = total % families.length;
  return families.map((family, familyIndex) => {
    const count = baseCount + (familyIndex < remainder ? 1 : 0);
    const options = Array.from({ length: count }, (_, index) => {
      const variant = index + 1;
      return {
        id: nextId++,
        type: family.id,
        variant,
        label: `${family.name} - ${label} ${String(variant).padStart(3, "0")}`,
      };
    });
    return { family, options };
  });
}

const floatingStyleGroups = createStyleGroups(
  animations.filter((animation) => animation.id !== "none"),
  2000,
  "type",
);
const openingStyleGroups = createStyleGroups(
  reveals.filter((reveal) => reveal.id !== "none"),
  2000,
  "opening",
);
const floatingStyles = floatingStyleGroups.flatMap((group) => group.options);
const openingStyles = openingStyleGroups.flatMap((group) => group.options);

const iconChoices = ["🎉", "🎂", "🪔", "🎄", "🌸", "❤️", "⭐", "🎁", "🌙", "🕊️", "🎆", "🙏", "🌈", "🥂", "🎃", "🌺"];

const STORAGE_KEY = "toolsab-greeting-card-v2";
const PREVIEW_SCALE = 0.7;

const DEFAULT_STATE: CardState = {
  country: "India",
  occasion: "Diwali",
  title: "Happy Diwali!",
  message: "May the festival of lights bring happiness, prosperity and success to your home.",
  recipient: "Dear Friends",
  sender: "With love",
  icon: "🪔",
  design: "sunset",
  customStops: ["#182848", "#4b6cb7", "#9c89ff"],
  customAccent: "#e0d7ff",
  customPattern: "dots",
  frame: "classic",
  font: "serif",
  titleColor: null,
  messageColor: null,
  textScale: 100,
  ratio: "portrait",
  showBrand: true,
  photoPos: "bottom",
  photoShape: "circle",
  photoSize: "m",
  photoZoom: 100,
  photoX: 0,
  photoY: 0,
  animation: "sparkle",
  animationSpeed: 1,
  animationDensity: 22,
  animationVariant: 1,
  reveal: "flip",
  revealVariant: 1,
};

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const getDesign = (id: string, custom?: Pick<CardState, "customStops" | "customAccent" | "customPattern">): Design => {
  if (id === "custom" && custom) {
    const luminance = (hex: string) => {
      const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
      return channels.reduce((sum, channel) => sum + (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4), 0) / 3;
    };
    const light = custom.customStops.reduce((sum, color) => sum + luminance(color), 0) / custom.customStops.length > 0.48;
    return {
      id: "custom",
      name: "Custom design",
      stops: custom.customStops,
      title: light ? "#1f2937" : "#ffffff",
      text: light ? "#374151" : "#f1f5f9",
      accent: custom.customAccent,
      pattern: custom.customPattern,
      dark: !light,
    };
  }
  return designs.find((d) => d.id === id) ?? designs[0];
};
const getFont = (id: string) => fonts.find((f) => f.id === id) ?? fonts[0];
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

function sanitize(raw: unknown): CardState {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const D = DEFAULT_STATE;
  const str = (k: string, max: number, def: string) => (typeof r[k] === "string" ? (r[k] as string).slice(0, max) : def);
  const num = (k: string, min: number, max: number, def: number) =>
    typeof r[k] === "number" && Number.isFinite(r[k] as number) ? clamp(r[k] as number, min, max) : def;
  const pick = <T extends string>(k: string, list: readonly T[], def: T): T => (list.includes(r[k] as T) ? (r[k] as T) : def);
  const color = (k: string) => (typeof r[k] === "string" && /^#[0-9a-fA-F]{6}$/.test(r[k] as string) ? (r[k] as string) : null);
  const animation = pick("animation", animations.map((a) => a.id), D.animation);
  const floatingGroup = floatingStyleGroups.find((group) => group.family.id === animation);
  const animationVariant = Math.min(Math.round(num("animationVariant", 1, 2000, D.animationVariant)), floatingGroup?.options.length ?? 2000);
  const reveal = pick("reveal", reveals.map((item) => item.id), D.reveal);
  const openingGroup = openingStyleGroups.find((group) => group.family.id === reveal);
  const revealVariant = Math.min(Math.round(num("revealVariant", 1, 2000, D.revealVariant)), openingGroup?.options.length ?? 2000);

  return {
    country: pick("country", countries.map((c) => c.name), D.country),
    occasion: str("occasion", 80, D.occasion),
    title: str("title", 100, D.title),
    message: str("message", 500, D.message),
    recipient: str("recipient", 70, D.recipient),
    sender: str("sender", 70, D.sender),
    icon: str("icon", 8, D.icon),
    design: pick("design", [...designs.map((d) => d.id), "custom"], D.design),
    customStops: [0, 1, 2].map((i) => {
      const value = Array.isArray(r.customStops) ? r.customStops[i] : null;
      return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value) ? value : D.customStops[i];
    }) as [string, string, string],
    customAccent: color("customAccent") ?? D.customAccent,
    customPattern: pick("customPattern", ["none", "dots", "stripes", "rays", "grid", "waves", "diamonds", "floral"] as Pattern[], D.customPattern),
    frame: pick("frame", frames.map((f) => f.id), D.frame),
    font: pick("font", fonts.map((f) => f.id), D.font),
    titleColor: color("titleColor"),
    messageColor: color("messageColor"),
    textScale: num("textScale", 70, 130, D.textScale),
    ratio: pick("ratio", Object.keys(ratios) as Ratio[], D.ratio),
    showBrand: typeof r.showBrand === "boolean" ? r.showBrand : D.showBrand,
    photoPos: pick("photoPos", ["top", "bottom"] as PhotoPos[], D.photoPos),
    photoShape: pick("photoShape", ["circle", "rounded", "square"] as PhotoShape[], D.photoShape),
    photoSize: pick("photoSize", ["s", "m", "l"] as PhotoSize[], D.photoSize),
    photoZoom: num("photoZoom", 100, 300, D.photoZoom),
    photoX: num("photoX", -50, 50, D.photoX),
    photoY: num("photoY", -50, 50, D.photoY),
    animation,
    animationSpeed: Math.round(num("animationSpeed", 1, 3, D.animationSpeed)),
    animationDensity: Math.round(num("animationDensity", 8, 44, D.animationDensity)),
    animationVariant,
    reveal,
    revealVariant,
  };
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): string[] {
  const out: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    const words = paragraph.trim().split(/\s+/).filter(Boolean);
    if (!words.length) {
      out.push("");
      continue;
    }
    let line = "";
    for (const word of words) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width <= maxW) {
        line = test;
        continue;
      }
      if (line) {
        out.push(line);
        line = "";
      }
      if (ctx.measureText(word).width <= maxW) {
        line = word;
      } else {
        let chunk = "";
        for (const ch of Array.from(word)) {
          if (chunk && ctx.measureText(chunk + ch).width > maxW) {
            out.push(chunk);
            chunk = ch;
          } else {
            chunk += ch;
          }
        }
        line = chunk;
      }
    }
    out.push(line);
  }
  while (out.length && out[out.length - 1] === "") out.pop();
  if (out.length > maxLines) {
    const cut = out.slice(0, maxLines);
    let last = cut[maxLines - 1];
    while (last && ctx.measureText(`${last}…`).width > maxW) last = last.slice(0, -1);
    cut[maxLines - 1] = `${last}…`;
    return cut;
  }
  return out;
}

function roundedRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

const EMOJI_FONT = `"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;

type Item =
  | { kind: "icon"; h: number; size: number }
  | { kind: "text"; h: number; lines: string[]; font: string; lh: number; color: string; alpha: number; shadow: boolean }
  | { kind: "photo"; h: number; size: number }
  | { kind: "divider"; h: number };

/** Draws the whole card. Used for the live preview AND for every export, so they always match. */
function renderCard(canvas: HTMLCanvasElement, s: CardState, photo: HTMLImageElement | null, scale: number) {
  const { w: W, h: H } = ratios[s.ratio];
  canvas.width = Math.round(W * scale);
  canvas.height = Math.round(H * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, W, H);

  const d = getDesign(s.design, s);
  const f = getFont(s.font);
  const u = Math.min(W, H) / 1080;
  const inset = 44 * u;
  const titleColor = s.titleColor ?? d.title;
  const messageColor = s.messageColor ?? d.text;

  /* background */
  const bg = ctx.createLinearGradient(0, 0, W * 0.7, H);
  bg.addColorStop(0, d.stops[0]);
  bg.addColorStop(0.55, d.stops[1]);
  bg.addColorStop(1, d.stops[2]);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  /* pattern */
  ctx.save();
  ctx.fillStyle = d.accent;
  ctx.strokeStyle = d.accent;
  if (d.pattern === "dots") {
    ctx.globalAlpha = 0.12;
    const step = 54 * u;
    for (let y = step / 2, row = 0; y < H; y += step, row++) {
      for (let x = (row % 2 ? step / 2 : 0) + step / 2; x < W; x += step) {
        ctx.beginPath();
        ctx.arc(x, y, 2.6 * u, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (d.pattern === "stripes") {
    ctx.globalAlpha = 0.08;
    ctx.lineWidth = 2 * u;
    const step = 58 * u;
    for (let x = -H; x < W; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + H, H);
      ctx.stroke();
    }
  } else if (d.pattern === "rays") {
    ctx.globalAlpha = 0.07;
    const cx = W / 2;
    const cy = -H * 0.08;
    const radius = Math.hypot(W, H) * 1.2;
    const count = 28;
    for (let i = 0; i < count; i += 2) {
      const a1 = (i / count) * Math.PI;
      const a2 = ((i + 1) / count) * Math.PI;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a1) * radius, cy + Math.sin(a1) * radius);
      ctx.lineTo(cx + Math.cos(a2) * radius, cy + Math.sin(a2) * radius);
      ctx.closePath();
      ctx.fill();
    }
  } else if (d.pattern === "grid") {
    ctx.globalAlpha = 0.1;
    ctx.lineWidth = 2 * u;
    const step = 76 * u;
    for (let x = step; x < W; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let y = step; y < H; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }
  } else if (d.pattern === "waves") {
    ctx.globalAlpha = 0.12;
    ctx.lineWidth = 3 * u;
    for (let y = 60 * u; y < H; y += 86 * u) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      for (let x = 0; x < W; x += 120 * u) {
        ctx.quadraticCurveTo(x + 30 * u, y - 22 * u, x + 60 * u, y);
        ctx.quadraticCurveTo(x + 90 * u, y + 22 * u, x + 120 * u, y);
      }
      ctx.stroke();
    }
  } else if (d.pattern === "diamonds") {
    ctx.globalAlpha = 0.1;
    ctx.lineWidth = 2 * u;
    const step = 88 * u;
    for (let y = -step; y < H + step; y += step) {
      for (let x = -step; x < W + step; x += step) {
        ctx.beginPath();
        ctx.moveTo(x, y - step / 2);
        ctx.lineTo(x + step / 2, y);
        ctx.lineTo(x, y + step / 2);
        ctx.lineTo(x - step / 2, y);
        ctx.closePath();
        ctx.stroke();
      }
    }
  } else if (d.pattern === "floral") {
    ctx.globalAlpha = 0.14;
    const step = 150 * u;
    for (let y = step / 2; y < H; y += step) {
      for (let x = step / 2; x < W; x += step) {
        ctx.beginPath();
        ctx.arc(x, y, 7 * u, 0, Math.PI * 2);
        ctx.fill();
        for (let petal = 0; petal < 6; petal++) {
          const angle = (petal / 6) * Math.PI * 2;
          ctx.beginPath();
          ctx.arc(x + Math.cos(angle) * 13 * u, y + Math.sin(angle) * 13 * u, 5 * u, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }
  ctx.restore();

  /* vignette on dark designs */
  if (d.dark) {
    const v = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.hypot(W, H) * 0.62);
    v.addColorStop(0, "rgba(0,0,0,0)");
    v.addColorStop(1, "rgba(0,0,0,0.28)");
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, W, H);
  }

  /* scattered ornaments (deterministic) */
  ctx.save();
  const glyphs = ["✦", "✧", "✺", "❋", "✳"];
  ctx.fillStyle = d.accent;
  ctx.globalAlpha = 0.2;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let i = 0; i < 26; i++) {
    const x = (90 + ((i * 197) % 1000)) * (W / 1080);
    const y = (110 + ((i * 263) % 1100)) * (H / 1350);
    ctx.font = `${(20 + (i % 4) * 10) * u}px Georgia, serif`;
    ctx.fillText(glyphs[i % glyphs.length], x, y);
  }
  ctx.restore();

  /* frame */
  ctx.save();
  ctx.strokeStyle = d.accent;
  ctx.fillStyle = d.accent;
  ctx.lineJoin = "round";
  if (s.frame === "classic") {
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = 3 * u;
    ctx.strokeRect(inset, inset, W - inset * 2, H - inset * 2);
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 1.5 * u;
    ctx.strokeRect(inset + 16 * u, inset + 16 * u, W - (inset + 16 * u) * 2, H - (inset + 16 * u) * 2);
  } else if (s.frame === "double") {
    ctx.globalAlpha = 0.85;
    ctx.lineWidth = 7 * u;
    ctx.strokeRect(inset, inset, W - inset * 2, H - inset * 2);
    ctx.globalAlpha = 0.6;
    ctx.lineWidth = 2 * u;
    ctx.strokeRect(inset + 22 * u, inset + 22 * u, W - (inset + 22 * u) * 2, H - (inset + 22 * u) * 2);
  } else if (s.frame === "corners") {
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = 5 * u;
    const len = 130 * u;
    const corners: [number, number, number, number][] = [
      [inset, inset, 1, 1],
      [W - inset, inset, -1, 1],
      [inset, H - inset, 1, -1],
      [W - inset, H - inset, -1, -1],
    ];
    for (const [x, y, sx, sy] of corners) {
      ctx.beginPath();
      ctx.moveTo(x + sx * len, y);
      ctx.lineTo(x, y);
      ctx.lineTo(x, y + sy * len);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x + sx * 26 * u, y + sy * 26 * u, 5 * u, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  /* ---- layout ---- */
  const margin = inset + 64 * u;
  const innerW = W - margin * 2;
  const brandSpace = s.showBrand ? 64 * u : 0;
  const availH = H - margin * 2 - brandSpace;
  const gap = 30 * u;
  const hasPhoto = !!photo;
  const photoBase = { s: 210, m: 290, l: 390 }[s.photoSize] * u;
  const recipient = s.recipient.trim();
  const sender = s.sender.trim();
  const title = s.title.trim();
  const message = s.message.trim();

  const build = (k: number): { items: Item[]; total: number } => {
    const items: Item[] = [];
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    if (s.icon) {
      const size = 110 * u * k;
      items.push({ kind: "icon", size, h: size * 1.15 });
    }
    if (recipient) {
      const size = 36 * u * k;
      const font = `italic 400 ${size}px ${f.css}`;
      ctx.font = font;
      const lines = wrapLines(ctx, recipient, innerW, 2);
      items.push({ kind: "text", lines, font, lh: size * 1.3, h: lines.length * size * 1.3, color: messageColor, alpha: 0.92, shadow: d.dark });
    }
    if (hasPhoto && s.photoPos === "top") {
      const size = photoBase * k;
      items.push({ kind: "photo", size, h: size });
    }
    if (title) {
      const size = 88 * u * k * (s.font === "script" ? 1.18 : 1);
      const font = `${f.weight} ${size}px ${f.css}`;
      ctx.font = font;
      const lines = wrapLines(ctx, title, innerW, 3);
      items.push({ kind: "text", lines, font, lh: size * 1.14, h: lines.length * size * 1.14, color: titleColor, alpha: 1, shadow: d.dark });
    }
    if (title && message) items.push({ kind: "divider", h: 26 * u });
    if (message) {
      const size = 40 * u * k * (s.font === "script" ? 1.1 : 1);
      const font = `400 ${size}px ${f.css}`;
      ctx.font = font;
      const lines = wrapLines(ctx, message, innerW * 0.94, 10);
      items.push({ kind: "text", lines, font, lh: size * 1.5, h: lines.length * size * 1.5, color: messageColor, alpha: 1, shadow: d.dark });
    }
    if (hasPhoto && s.photoPos === "bottom") {
      const size = photoBase * k;
      items.push({ kind: "photo", size, h: size });
    }
    if (sender) {
      const size = 38 * u * k;
      const font = `italic 400 ${size}px ${f.css}`;
      ctx.font = font;
      const lines = wrapLines(ctx, sender, innerW, 2);
      items.push({ kind: "text", lines, font, lh: size * 1.3, h: lines.length * size * 1.3, color: messageColor, alpha: 0.95, shadow: d.dark });
    }
    const total = items.reduce((sum, it) => sum + it.h, 0) + gap * Math.max(0, items.length - 1);
    return { items, total };
  };

  let k = s.textScale / 100;
  let layout = build(k);
  for (let i = 0; i < 16 && layout.total > availH; i++) {
    k *= 0.93;
    layout = build(k);
  }

  let y = margin + (availH - layout.total) / 2;
  const cx = W / 2;

  for (const item of layout.items) {
    if (item.kind === "icon") {
      ctx.save();
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `${item.size}px ${EMOJI_FONT}`;
      ctx.fillText(s.icon, cx, y + item.h / 2);
      ctx.restore();
    } else if (item.kind === "text") {
      ctx.save();
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = item.font;
      ctx.fillStyle = item.color;
      ctx.globalAlpha = item.alpha;
      if (item.shadow) {
        ctx.shadowColor = "rgba(0,0,0,0.35)";
        ctx.shadowBlur = 12 * u;
        ctx.shadowOffsetY = 3 * u;
      }
      item.lines.forEach((line, i) => ctx.fillText(line, cx, y + item.lh * (i + 0.5)));
      ctx.restore();
    } else if (item.kind === "divider") {
      ctx.save();
      ctx.strokeStyle = d.accent;
      ctx.fillStyle = d.accent;
      ctx.globalAlpha = 0.85;
      ctx.lineWidth = 2 * u;
      const my = y + item.h / 2;
      ctx.beginPath();
      ctx.moveTo(cx - 150 * u, my);
      ctx.lineTo(cx - 24 * u, my);
      ctx.moveTo(cx + 24 * u, my);
      ctx.lineTo(cx + 150 * u, my);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx, my - 8 * u);
      ctx.lineTo(cx + 8 * u, my);
      ctx.lineTo(cx, my + 8 * u);
      ctx.lineTo(cx - 8 * u, my);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else if (item.kind === "photo" && photo) {
      const sz = item.size;
      const px = cx - sz / 2;
      const py = y;
      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,0.35)";
      ctx.shadowBlur = 24 * u;
      ctx.shadowOffsetY = 6 * u;
      ctx.fillStyle = d.accent;
      if (s.photoShape === "circle") {
        ctx.beginPath();
        ctx.arc(cx, py + sz / 2, sz / 2 + 6 * u, 0, Math.PI * 2);
      } else {
        roundedRectPath(ctx, px - 6 * u, py - 6 * u, sz + 12 * u, sz + 12 * u, s.photoShape === "rounded" ? sz * 0.16 : 6 * u);
      }
      ctx.fill();
      ctx.restore();

      ctx.save();
      if (s.photoShape === "circle") {
        ctx.beginPath();
        ctx.arc(cx, py + sz / 2, sz / 2, 0, Math.PI * 2);
      } else {
        roundedRectPath(ctx, px, py, sz, sz, s.photoShape === "rounded" ? sz * 0.14 : 2 * u);
      }
      ctx.clip();
      const iw = photo.naturalWidth || photo.width;
      const ih = photo.naturalHeight || photo.height;
      const cover = Math.max(sz / iw, sz / ih) * (s.photoZoom / 100);
      const dw = iw * cover;
      const dh = ih * cover;
      const panX = ((dw - sz) / 2) * (s.photoX / 50);
      const panY = ((dh - sz) / 2) * (s.photoY / 50);
      ctx.drawImage(photo, cx - dw / 2 - panX, py + sz / 2 - dh / 2 - panY, dw, dh);
      ctx.restore();
    }
    y += item.h + gap;
  }

  /* brand */
  if (s.showBrand) {
    ctx.save();
    ctx.fillStyle = d.accent;
    ctx.globalAlpha = 0.8;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `600 ${18 * u}px Arial, sans-serif`;
    try {
      (ctx as unknown as { letterSpacing: string }).letterSpacing = `${3 * u}px`;
    } catch {
      /* older browsers ignore letter spacing */
    }
    ctx.fillText("MADE WITH TOOLSAB", cx, H - margin + 6 * u);
    ctx.restore();
  }
}

function renderCardCover(canvas: HTMLCanvasElement, s: CardState, scale: number) {
  const { w: W, h: H } = ratios[s.ratio];
  canvas.width = Math.round(W * scale);
  canvas.height = Math.round(H * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, W, H);

  const d = getDesign(s.design, s);
  const f = getFont(s.font);
  const u = Math.min(W, H) / 1080;
  const bg = ctx.createLinearGradient(0, 0, W * 0.7, H);
  bg.addColorStop(0, d.stops[0]);
  bg.addColorStop(0.55, d.stops[1]);
  bg.addColorStop(1, d.stops[2]);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  ctx.save();
  ctx.globalAlpha = 0.15;
  ctx.fillStyle = d.accent;
  ctx.beginPath();
  ctx.arc(W / 2, H / 2, Math.min(W, H) * 0.36, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  if (s.frame !== "none") {
    ctx.save();
    ctx.strokeStyle = d.accent;
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = 5 * u;
    ctx.strokeRect(48 * u, 48 * u, W - 96 * u, H - 96 * u);
    ctx.restore();
  }

  const iconSize = s.icon ? 132 * u : 0;
  const titleSize = 76 * u;
  const titleFont = `${f.weight} ${titleSize}px ${f.css}`;
  ctx.font = titleFont;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const titleLines = wrapLines(ctx, s.title.trim() || s.occasion, W * 0.78, 3);
  const lineHeight = titleSize * 1.16;
  const titleHeight = titleLines.length * lineHeight;
  const gap = s.icon ? 28 * u : 0;
  const contentHeight = iconSize + gap + titleHeight;
  let y = (H - contentHeight) / 2;

  if (s.icon) {
    ctx.font = `${iconSize}px ${EMOJI_FONT}`;
    ctx.fillText(s.icon, W / 2, y + iconSize / 2);
    y += iconSize + gap;
  }

  ctx.font = titleFont;
  ctx.fillStyle = s.titleColor ?? d.title;
  if (d.dark) {
    ctx.shadowColor = "rgba(0,0,0,0.3)";
    ctx.shadowBlur = 12 * u;
    ctx.shadowOffsetY = 3 * u;
  }
  titleLines.forEach((line, i) => ctx.fillText(line, W / 2, y + lineHeight * (i + 0.5)));
}

/* ------------------------------------------------------------------ */
/* Small UI components                                                 */
/* ------------------------------------------------------------------ */

function Seg<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { id: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="gcp-seg" role="group" aria-label={label}>
      {options.map((opt) => (
        <button type="button" key={opt.id} aria-pressed={value === opt.id} className={value === opt.id ? "on" : ""} onClick={() => onChange(opt.id)}>
          {opt.label}
        </button>
      ))}
    </div>
  );
}

function Range({ label, value, min, max, unit = "", onChange }: { label: string; value: number; min: number; max: number; unit?: string; onChange: (v: number) => void }) {
  const safeValue = Number.isFinite(value) ? clamp(value, min, max) : min;
  return (
    <label className="gcp-range">
      <span>
        {label}
        <b>
          {safeValue}
          {unit}
        </b>
      </span>
      <input type="range" min={min} max={max} value={safeValue} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

function StyleBrowser<T extends string>({
  label,
  groups,
  selectedId,
  noneLabel,
  onSelect,
}: {
  label: string;
  groups: StyleGroup<T>[];
  selectedId: string;
  noneLabel: string;
  onSelect: (id: string) => void;
}) {
  const [familyFilter, setFamilyFilter] = useState<T | "all">("all");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const pageSize = 12;
  const allStyles = groups.flatMap((group) => group.options.map((style) => ({ ...style, family: group.family })));
  const selectedStyle = allStyles.find((style) => String(style.id) === selectedId);
  const normalizedQuery = query.trim().toLowerCase();
  const filteredStyles = allStyles.filter((style) => {
    const matchesFamily = familyFilter === "all" || style.family.id === familyFilter;
    const matchesQuery =
      !normalizedQuery ||
      `${style.label} ${style.family.name} ${style.id}`.toLowerCase().includes(normalizedQuery);
    return matchesFamily && matchesQuery;
  });
  const pageCount = Math.ceil(filteredStyles.length / pageSize);
  const currentPage = Math.min(page, Math.max(0, pageCount - 1));
  const visibleStyles = filteredStyles.slice(currentPage * pageSize, (currentPage + 1) * pageSize);

  function filterByFamily(family: T | "all") {
    setFamilyFilter(family);
    setPage(0);
  }

  function searchStyles(value: string) {
    setQuery(value);
    setPage(0);
  }

  function chooseRandom() {
    if (!filteredStyles.length) return;
    const style = filteredStyles[Math.floor(Math.random() * filteredStyles.length)];
    onSelect(String(style.id));
  }

  return (
    <section className="gcp-style-browser" aria-label={label}>
      <div className="gcp-style-browser-head">
        <div className="gcp-style-current">
          <span>{selectedStyle?.family.icon ?? "🖼️"}</span>
          <div>
            <small>Selected {label.toLowerCase()}</small>
            <strong>{selectedStyle?.label ?? noneLabel}</strong>
          </div>
        </div>
        <button type="button" className="gcp-link" onClick={chooseRandom} disabled={!filteredStyles.length}>Random</button>
      </div>

      <label className="gcp-style-search">
        <span aria-hidden="true">⌕</span>
        <input type="search" value={query} onChange={(e) => searchStyles(e.target.value)} placeholder={`Search ${label.toLowerCase()}`} aria-label={`Search ${label.toLowerCase()}`} />
      </label>

      <div className="gcp-style-filters" role="group" aria-label={`${label} categories`}>
        <button type="button" className={familyFilter === "all" ? "on" : ""} aria-pressed={familyFilter === "all"} onClick={() => filterByFamily("all")}>All styles</button>
        {groups.map((group) => (
          <button type="button" key={group.family.id} className={familyFilter === group.family.id ? "on" : ""} aria-pressed={familyFilter === group.family.id} onClick={() => filterByFamily(group.family.id)}>
            <span>{group.family.icon}</span>
            {group.family.name}
          </button>
        ))}
      </div>

      <button type="button" className={`gcp-style-none ${selectedId === "none" ? "on" : ""}`} aria-pressed={selectedId === "none"} onClick={() => onSelect("none")}>
        <span>○</span>
        {noneLabel}
      </button>

      {visibleStyles.length ? (
        <div className="gcp-style-cards">
          {visibleStyles.map((style) => (
            <button type="button" key={style.id} className={selectedId === String(style.id) ? "on" : ""} aria-pressed={selectedId === String(style.id)} onClick={() => onSelect(String(style.id))}>
              <span>{style.family.icon}</span>
              <small>{style.family.name}</small>
              <strong>{style.label.replace(`${style.family.name} - `, "")}</strong>
            </button>
          ))}
        </div>
      ) : (
        <p className="gcp-empty">No styles match that search. Try another name or category.</p>
      )}

      <div className="gcp-style-pagination">
        <button type="button" onClick={() => setPage(currentPage - 1)} disabled={currentPage === 0}>Previous</button>
        <span>{pageCount ? `Page ${currentPage + 1} of ${pageCount} · ${filteredStyles.length} styles` : "No styles found"}</span>
        <button type="button" onClick={() => setPage(currentPage + 1)} disabled={currentPage >= pageCount - 1}>Next</button>
      </div>
    </section>
  );
}

function ThemeBrowser({ themes, selectedId, onSelect }: { themes: Design[]; selectedId: string; onSelect: (id: string) => void }) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const pageSize = 12;
  const filteredThemes = themes.filter((theme) => theme.name.toLowerCase().includes(query.trim().toLowerCase()));
  const pageCount = Math.ceil(filteredThemes.length / pageSize);
  const currentPage = Math.min(page, Math.max(0, pageCount - 1));
  const visibleThemes = filteredThemes.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
  const selectedTheme = themes.find((theme) => theme.id === selectedId);

  function searchThemes(value: string) {
    setQuery(value);
    setPage(0);
  }

  return (
    <section className="gcp-theme-browser" aria-label="Theme gallery">
      <div className="gcp-style-browser-head">
        <span className="gcp-theme-count">{themes.length} themes</span>
        <strong className="gcp-theme-selected" aria-live="polite">{selectedTheme?.name ?? "Custom mix"} selected</strong>
      </div>
      <label className="gcp-style-search">
        <span aria-hidden="true">⌕</span>
        <input type="search" value={query} onChange={(e) => searchThemes(e.target.value)} placeholder="Search themes" aria-label="Search themes" />
      </label>
      {visibleThemes.length ? (
        <div className="gcp-themes">
          {visibleThemes.map((theme) => (
            <button type="button" key={theme.id} className={selectedId === theme.id ? "on" : ""} onClick={() => onSelect(theme.id)} aria-pressed={selectedId === theme.id}>
              <i style={{ background: `linear-gradient(135deg, ${theme.stops[0]}, ${theme.stops[1]} 55%, ${theme.stops[2]})` }}>
                <b style={{ color: theme.title }}>Aa</b>
              </i>
              <small>{theme.name}</small>
            </button>
          ))}
        </div>
      ) : (
        <p className="gcp-empty">No themes match that search. Try another name.</p>
      )}
      <div className="gcp-style-pagination">
        <button type="button" onClick={() => setPage(currentPage - 1)} disabled={currentPage === 0}>Previous</button>
        <span>{pageCount ? `Page ${currentPage + 1} of ${pageCount} · ${filteredThemes.length} themes` : "No themes found"}</span>
        <button type="button" onClick={() => setPage(currentPage + 1)} disabled={currentPage === pageCount - 1 || !pageCount}>Next</button>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Animation engine (shared by preview, GIF and video export)          */
/* ------------------------------------------------------------------ */

const LOOP_SEC = 6;
const EFFECT_GLYPHS: Partial<Record<Anim, string[]>> = {
  sparkle: ["✦", "✧", "✨"],
  hearts: ["❤", "♥", "💖"],
  snow: ["❄", "❅", "•"],
  balloons: ["🎈"],
  confetti: [""],
  petals: ["🌸", "✿", "❀"],
  bubbles: [""],
  fireflies: ["✦", "•"],
  stars: ["★", "✦", "✧"],
  fireworks: ["✦", "✹", "✺"],
  butterflies: ["🦋"],
  leaves: ["🍃", "🍂", "🍁"],
  lanterns: ["🏮"],
  "shooting-stars": ["✦", "★"],
  bokeh: [""],
};
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const seededUnit = (seed: number) => {
  const value = Math.sin(seed * 12.9898) * 43758.5453;
  return value - Math.floor(value);
};

/** Draws the motion layer for time t (seconds). Every particle loops an exact whole number of times per LOOP_SEC, so loops are seamless. */
function drawEffects(ctx: CanvasRenderingContext2D, W: number, H: number, kind: Anim, t: number, accent: string, speed = 1, density = 22, variation = 1) {
  if (kind === "none") return;
  const u = Math.min(W, H) / 1080;
  const prog = (t % LOOP_SEC) / LOOP_SEC;
  const variant = clamp(Math.round(variation), 1, 2000);
  const hueBase = (variant * 137.508) % 360;
  ctx.save();

  if (kind === "glow") {
    const a = (0.12 + 0.16 * (0.5 + 0.5 * Math.sin(prog * speed * Math.PI * 2 - Math.PI / 2))) * (density / 22);
    const glowX = W * (0.35 + ((variant * 37) % 300) / 1000);
    const glowY = H * (0.3 + ((variant * 73) % 400) / 1000);
    const glowRadius = Math.max(W, H) * (0.55 + (variant % 45) / 100);
    const g = ctx.createRadialGradient(glowX, glowY, 0, glowX, glowY, glowRadius);
    g.addColorStop(0, `hsla(${hueBase},90%,88%,${a * 2})`);
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
    return;
  }

  const glyphs = EFFECT_GLYPHS[kind] ?? [""];
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let i = 0; i < density; i++) {
    const seed = variant * 101 + i * 31;
    const left = 0.02 + seededUnit(seed) * 0.96;
    const topSeed = seededUnit(seed + 1) * 0.9;
    const size = (14 + Math.floor(seededUnit(seed + 2) * 24)) * u * 1.5;
    const cycles = (1 + Math.floor(seededUnit(seed + 3) * 2)) * speed;
    const p = (prog * cycles + seededUnit(seed + 4)) % 1;
    const variantColor = `hsl(${(hueBase + i * 47) % 360} 88% 65%)`;
    const fade = Math.min(1, p * 8, (1 - p) * 8);
    let x = left * W;
    let y = 0;
    let rot = 0;
    let alpha = 0.9 * fade;
    let scale = 1;

    if (kind === "sparkle" || kind === "fireflies" || kind === "stars") {
      y = topSeed * H;
      const w = 0.5 + 0.5 * Math.sin(p * Math.PI * 2);
      alpha = 0.15 + 0.85 * w;
      scale = 0.6 + 0.7 * w;
      rot = w * 0.35;
    } else if (kind === "snow" || kind === "petals" || kind === "leaves") {
      y = (-0.08 + p * 1.16) * H;
      x += Math.sin(p * Math.PI * 2 + i) * (kind === "petals" ? 42 : kind === "leaves" ? 38 : 22) * u;
      if (kind === "petals" || kind === "leaves") rot = p * Math.PI * 2 * (1 + (i % 2));
    } else if (kind === "confetti") {
      y = (-0.08 + p * 1.16) * H;
      x += Math.sin(p * Math.PI * 2) * 30 * u;
      rot = p * Math.PI * 2 * (2 + (i % 3));
    } else if (kind === "shooting-stars") {
      x += p * W * 0.6 * (variant % 2 ? 1 : -1);
      y = topSeed * H + p * H * 0.35;
      rot = (variant % 2 ? -1 : 1) * Math.PI / 4;
      alpha = p < 0.18 ? p / 0.18 : p > 0.82 ? (1 - p) / 0.18 : 1;
    } else if (kind === "fireworks") {
      const angle = i * 2.399;
      const burst = p * size * 7;
      x += Math.cos(angle) * burst;
      y = topSeed * H + Math.sin(angle) * burst;
      alpha = p < 0.65 ? 1 - p / 0.65 : 0;
      scale = 0.6 + (1 - p) * 0.8;
      rot = p * Math.PI * 2;
    } else {
      y = (1.06 - p * 1.16) * H;
      x += Math.sin(p * Math.PI * 2 + i) * (kind === "butterflies" ? 46 : kind === "lanterns" ? 24 : 20) * u;
      if (kind === "butterflies") rot = Math.sin(p * Math.PI * 2 + i) * 0.3;
    }

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.scale(scale, scale);
    ctx.globalAlpha = Math.max(0, alpha);
    if (kind === "confetti") {
      ctx.fillStyle = variantColor;
      ctx.fillRect(-size * 0.2, -size * 0.35, size * 0.4, size * 0.7);
    } else if (kind === "bubbles") {
      ctx.strokeStyle = "rgba(255,255,255,0.82)";
      ctx.lineWidth = Math.max(1, size * 0.08);
      ctx.beginPath();
      ctx.arc(0, 0, size * 0.36, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(-size * 0.12, -size * 0.12, size * 0.07, 0, Math.PI * 2);
      ctx.fill();
    } else if (kind === "bokeh") {
      ctx.shadowColor = variantColor;
      ctx.shadowBlur = size * 0.7;
      ctx.fillStyle = variantColor;
      ctx.beginPath();
      ctx.arc(0, 0, size * 0.34, 0, Math.PI * 2);
      ctx.fill();
    } else if (kind === "shooting-stars") {
      ctx.strokeStyle = variantColor;
      ctx.lineWidth = Math.max(1, size * 0.1);
      ctx.beginPath();
      ctx.moveTo(-size * 1.7, size * 1.7);
      ctx.lineTo(0, 0);
      ctx.stroke();
      ctx.font = `${size}px ${EMOJI_FONT}`;
      ctx.fillStyle = "#ffffff";
      ctx.fillText(glyphs[i % glyphs.length], 0, 0);
    } else {
      ctx.font = `${size}px ${EMOJI_FONT}`;
      ctx.fillStyle =
        kind === "hearts" ? `hsl(${(330 + variant * 13 + i * 3) % 360} 90% 68%)` : kind === "sparkle" || kind === "fireflies" ? variantColor : kind === "fireworks" ? variantColor : "rgba(255,255,255,0.9)";
      ctx.fillText(glyphs[i % glyphs.length], 0, 0);
    }
    ctx.restore();
  }
  ctx.restore();
}

/** Pre-rendered card with an opening reveal and motion layer at time t. */
function paintFrame(
  ctx: CanvasRenderingContext2D,
  stat: HTMLCanvasElement,
  cover: HTMLCanvasElement,
  W: number,
  H: number,
  scale: number,
  kind: Anim,
  accent: string,
  t: number,
  speed = 1,
  density = 22,
  reveal: Reveal = "none",
  revealVariant = 1,
  effectVariant = 1,
) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, stat.width, stat.height);
  const variant = clamp(Math.round(revealVariant), 1, 2000);
  const duration = 1.2 + ((variant * 73) % 1000) / 1000 * 1.2;
  const rawProgress = clamp((t * speed) / duration, 0, 1);
  const easing = variant % 4;
  const revealProgress =
    easing === 0 ? rawProgress :
    easing === 1 ? 1 - (1 - rawProgress) ** 3 :
    easing === 2 ? rawProgress * rawProgress * (3 - 2 * rawProgress) :
    rawProgress < 0.5 ? 4 * rawProgress ** 3 : 1 - (-2 * rawProgress + 2) ** 3 / 2;
  const width = stat.width;
  const height = stat.height;

  if (reveal === "none" || revealProgress >= 1) {
    ctx.drawImage(stat, 0, 0);
  } else if (reveal === "fade") {
    ctx.drawImage(stat, 0, 0);
    ctx.globalAlpha = 1 - revealProgress;
    ctx.drawImage(cover, 0, 0);
    ctx.globalAlpha = 1;
  } else if (reveal === "unfold") {
    ctx.drawImage(cover, 0, 0);
    const revealWidth = width * revealProgress;
    const direction = variant % 3;
    const revealX = direction === 1 ? 0 : direction === 2 ? width - revealWidth : (width - revealWidth) / 2;
    ctx.save();
    ctx.beginPath();
    ctx.rect(revealX, 0, revealWidth, height);
    ctx.clip();
    ctx.drawImage(stat, 0, 0);
    ctx.restore();
  } else if (reveal === "curtain") {
    ctx.drawImage(stat, 0, 0);
    const horizontal = variant % 2 === 0;
    const panelWidth = horizontal ? width : width / 2;
    const panelHeight = horizontal ? height / 2 : height;
    const offset = (horizontal ? height : width) * revealProgress;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, panelWidth, panelHeight);
    ctx.clip();
    ctx.drawImage(cover, horizontal ? 0 : -offset, horizontal ? -offset : 0);
    ctx.restore();
    ctx.save();
    ctx.beginPath();
    ctx.rect(horizontal ? 0 : width / 2, horizontal ? height / 2 : 0, panelWidth, panelHeight);
    ctx.clip();
    ctx.drawImage(cover, horizontal ? 0 : offset, horizontal ? offset : 0);
    ctx.restore();
  } else if (reveal === "wipe") {
    ctx.drawImage(cover, 0, 0);
    ctx.save();
    ctx.beginPath();
    const direction = variant % 4;
    if (direction === 0) ctx.rect(0, 0, width * revealProgress, height);
    else if (direction === 1) ctx.rect(width * (1 - revealProgress), 0, width * revealProgress, height);
    else if (direction === 2) ctx.rect(0, 0, width, height * revealProgress);
    else ctx.rect(0, height * (1 - revealProgress), width, height * revealProgress);
    ctx.clip();
    ctx.drawImage(stat, 0, 0);
    ctx.restore();
  } else if (reveal === "zoom") {
    ctx.drawImage(stat, 0, 0);
    const zoom = 1 - revealProgress;
    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.rotate((variant % 2 ? -1 : 1) * revealProgress * (0.03 + (variant % 9) * 0.01));
    ctx.globalAlpha = 1 - revealProgress;
    ctx.shadowColor = "rgba(0,0,0,0.28)";
    ctx.shadowBlur = 32 * zoom;
    ctx.drawImage(cover, (-width * zoom) / 2, (-height * zoom) / 2, width * zoom, height * zoom);
    ctx.restore();
  } else if (reveal === "shutter") {
    ctx.drawImage(stat, 0, 0);
    const verticalSlats = variant % 2 === 0;
    const slatCount = 4 + (variant % 5);
    const slatExtent = (verticalSlats ? width : height) / slatCount;
    for (let i = 0; i < slatCount; i++) {
      const direction = i % 2 === 0 ? -1 : 1;
      ctx.save();
      ctx.beginPath();
      if (verticalSlats) ctx.rect(i * slatExtent, 0, slatExtent, height);
      else ctx.rect(0, i * slatExtent, width, slatExtent);
      ctx.clip();
      const offset = (verticalSlats ? width : height) * revealProgress * direction;
      ctx.drawImage(cover, verticalSlats ? offset : 0, verticalSlats ? 0 : offset);
      ctx.restore();
    }
  } else if (reveal === "spotlight") {
    ctx.drawImage(cover, 0, 0);
    ctx.save();
    ctx.beginPath();
    const focusX = width * (0.3 + ((variant * 37) % 400) / 1000);
    const focusY = height * (0.3 + ((variant * 73) % 400) / 1000);
    ctx.arc(focusX, focusY, Math.hypot(width, height) * 1.4 * revealProgress, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(stat, 0, 0);
    ctx.restore();
  } else if (reveal === "burst") {
    ctx.drawImage(cover, 0, 0);
    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.beginPath();
    const points = 32 + (variant % 24) * 2;
    const radius = Math.hypot(width, height) * revealProgress;
    const rotation = ((variant % 360) / 360) * Math.PI * 2;
    const innerScale = 0.62 + (variant % 29) / 100;
    for (let i = 0; i < points; i++) {
      const angle = (i / points) * Math.PI * 2 - Math.PI / 2 + rotation;
      const pointRadius = radius * (i % 2 === 0 ? 1 : innerScale);
      const x = Math.cos(angle) * pointRadius;
      const y = Math.sin(angle) * pointRadius;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(stat, -width / 2, -height / 2);
    ctx.restore();
  } else {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    const phase = revealProgress < 0.5 ? revealProgress * 2 : (revealProgress - 0.5) * 2;
    const scaleX = Math.max(0.01, Math.cos(phase * Math.PI / 2));
    const face = revealProgress < 0.5 ? cover : stat;
    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.scale(scaleX, 1);
    ctx.drawImage(face, -width / 2, -height / 2, width, height);
    ctx.restore();
  }

  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  drawEffects(ctx, W, H, kind, t, accent, speed, density, effectVariant);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

/* ---- GIF encoder (no dependencies) ---- */

function buildPalette(samples: Uint8Array): Uint8Array {
  const n = Math.floor(samples.length / 3);
  let boxes: number[][] = [Array.from({ length: n }, (_, i) => i)];
  while (boxes.length < 256) {
    let bi = -1;
    let bc = 1;
    for (let i = 0; i < boxes.length; i++) {
      if (boxes[i].length > bc) {
        bc = boxes[i].length;
        bi = i;
      }
    }
    if (bi < 0) break;
    const box = boxes[bi];
    const mn = [255, 255, 255];
    const mx = [0, 0, 0];
    for (const idx of box) {
      for (let c = 0; c < 3; c++) {
        const v = samples[idx * 3 + c];
        if (v < mn[c]) mn[c] = v;
        if (v > mx[c]) mx[c] = v;
      }
    }
    const r0 = mx[0] - mn[0];
    const r1 = mx[1] - mn[1];
    const r2 = mx[2] - mn[2];
    const ch = r0 >= r1 && r0 >= r2 ? 0 : r1 >= r2 ? 1 : 2;
    box.sort((a, b) => samples[a * 3 + ch] - samples[b * 3 + ch]);
    const mid = box.length >> 1;
    boxes = [...boxes.slice(0, bi), box.slice(0, mid), box.slice(mid), ...boxes.slice(bi + 1)];
  }
  const palette = new Uint8Array(768);
  boxes.forEach((box, i) => {
    let r = 0;
    let g = 0;
    let b = 0;
    for (const idx of box) {
      r += samples[idx * 3];
      g += samples[idx * 3 + 1];
      b += samples[idx * 3 + 2];
    }
    const c = Math.max(1, box.length);
    palette[i * 3] = Math.round(r / c);
    palette[i * 3 + 1] = Math.round(g / c);
    palette[i * 3 + 2] = Math.round(b / c);
  });
  return palette;
}

function makeQuantizer(palette: Uint8Array) {
  const cache = new Int16Array(32768).fill(-1);
  return (r: number, g: number, b: number): number => {
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    let v = cache[key];
    if (v < 0) {
      const rr = (r & 0xf8) | 4;
      const gg = (g & 0xf8) | 4;
      const bb = (b & 0xf8) | 4;
      let best = 0;
      let bestD = Infinity;
      for (let i = 0; i < 256; i++) {
        const dr = palette[i * 3] - rr;
        const dg = palette[i * 3 + 1] - gg;
        const db = palette[i * 3 + 2] - bb;
        const dist = dr * dr + dg * dg + db * db;
        if (dist < bestD) {
          bestD = dist;
          best = i;
        }
      }
      v = best;
      cache[key] = v;
    }
    return v;
  };
}

function lzwEncode(indices: Uint8Array): Uint8Array {
  const minCode = 8;
  const clear = 1 << minCode;
  const eoi = clear + 1;
  const out: number[] = [];
  let codeSize = minCode + 1;
  let next = eoi + 1;
  let bitBuf = 0;
  let bitCnt = 0;
  let dict = new Map<number, number>();

  const emit = (code: number) => {
    bitBuf |= code << bitCnt;
    bitCnt += codeSize;
    while (bitCnt >= 8) {
      out.push(bitBuf & 255);
      bitBuf >>= 8;
      bitCnt -= 8;
    }
  };

  emit(clear);
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = prefix * 256 + k;
    const found = dict.get(key);
    if (found !== undefined) {
      prefix = found;
      continue;
    }
    emit(prefix);
    if (next < 4096) {
      dict.set(key, next++);
      if (next === (1 << codeSize) + 1 && codeSize < 12) codeSize++;
    } else {
      emit(clear);
      dict = new Map();
      next = eoi + 1;
      codeSize = minCode + 1;
    }
    prefix = k;
  }
  emit(prefix);
  emit(eoi);
  if (bitCnt > 0) out.push(bitBuf & 255);
  return Uint8Array.from(out);
}

function encodeGif(frames: Uint8Array[], w: number, h: number, palette: Uint8Array, delayCs: number): Uint8Array {
  const parts: Uint8Array[] = [];
  const head: number[] = [];
  const u16 = (arr: number[], n: number) => arr.push(n & 255, (n >> 8) & 255);
  "GIF89a".split("").forEach((c) => head.push(c.charCodeAt(0)));
  u16(head, w);
  u16(head, h);
  head.push(0xf7, 0, 0);
  parts.push(Uint8Array.from(head), palette);
  const loop: number[] = [0x21, 0xff, 0x0b];
  "NETSCAPE2.0".split("").forEach((c) => loop.push(c.charCodeAt(0)));
  loop.push(3, 1, 0, 0, 0);
  parts.push(Uint8Array.from(loop));

  for (const f of frames) {
    const fr: number[] = [0x21, 0xf9, 4, 0x04];
    u16(fr, delayCs);
    fr.push(0, 0, 0x2c);
    u16(fr, 0);
    u16(fr, 0);
    u16(fr, w);
    u16(fr, h);
    fr.push(0, 8);
    parts.push(Uint8Array.from(fr));
    const data = lzwEncode(f);
    for (let i = 0; i < data.length; i += 255) {
      const chunk = data.subarray(i, Math.min(i + 255, data.length));
      parts.push(Uint8Array.of(chunk.length), chunk);
    }
    parts.push(Uint8Array.of(0));
  }
  parts.push(Uint8Array.of(0x3b));

  const total = parts.reduce((s, p) => s + p.length, 0);
  const result = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    result.set(p, off);
    off += p.length;
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* Main component                                                      */
/* ------------------------------------------------------------------ */

export default function GreetingCardGenerator() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const photoUrlRef = useRef<string | null>(null);
  const [card, setCard] = useState<CardState>(DEFAULT_STATE);
  const [photo, setPhoto] = useState<{ img: HTMLImageElement; url: string } | null>(null);
  const [tab, setTab] = useState<Tab>("content");
  const [query, setQuery] = useState("");
  const [altIdx, setAltIdx] = useState(0);
  const [exportScale, setExportScale] = useState<1 | 2>(1);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [toast, setToast] = useState("");
  const [replayKey, setReplayKey] = useState(0);

  const d = getDesign(card.design, card);
  const selectedCountry = countries.find((c) => c.name === card.country) ?? countries[0];
  const currentOccasion = [...selectedCountry.occasions, ...universalOccasions].find((x) => x.name === card.occasion);
  const alts = currentOccasion?.alts ?? [];
  const ratio = ratios[card.ratio];
  const selectedFloatingStyleId =
    card.animation === "none"
      ? "none"
      : String(floatingStyleGroups.find((group) => group.family.id === card.animation)?.options.find((style) => style.variant === card.animationVariant)?.id ?? "none");
  const selectedOpeningStyleId =
    card.reveal === "none"
      ? "none"
      : String(openingStyleGroups.find((group) => group.family.id === card.reveal)?.options.find((style) => style.variant === card.revealVariant)?.id ?? "none");

  const patch = (p: Partial<CardState>) => setCard((prev) => ({ ...prev, ...p }));
  const updateCustomDesign = (p: Partial<Pick<CardState, "customStops" | "customAccent" | "customPattern">>) => patch({ design: "custom", ...p });
  const setCustomStop = (index: number, value: string) => {
    const customStops: [string, string, string] = [...card.customStops];
    customStops[index] = value;
    updateCustomDesign({ customStops });
  };
  const say = (msg: string) => setToast(msg);

  /* restore saved draft */
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) setCard(sanitize(JSON.parse(raw)));
    } catch {
      /* storage unavailable or corrupt: keep defaults */
    }
    setHydrated(true);
  }, []);

  /* autosave draft (photo is never stored) */
  useEffect(() => {
    if (!hydrated) return;
    const t = window.setTimeout(() => {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(card));
      } catch {
        /* ignore quota or privacy-mode errors */
      }
    }, 400);
    return () => window.clearTimeout(t);
  }, [card, hydrated]);

  /* Cache the card faces and animate their reveal and motion layers in the preview. */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const stat = document.createElement("canvas");
    const cover = document.createElement("canvas");
    renderCard(stat, card, photo?.img ?? null, PREVIEW_SCALE);
    renderCardCover(cover, card, PREVIEW_SCALE);
    canvas.width = stat.width;
    canvas.height = stat.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const { w: W, h: H } = ratios[card.ratio];
    const accent = getDesign(card.design, card).accent;
    const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const reveal = reduce ? "none" : card.reveal;
    if ((card.animation === "none" && reveal === "none") || reduce) {
      paintFrame(ctx, stat, cover, W, H, PREVIEW_SCALE, "none", accent, 0, 1, 22, "none");
      return;
    }
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      paintFrame(ctx, stat, cover, W, H, PREVIEW_SCALE, card.animation, accent, (now - start) / 1000, card.animationSpeed, card.animationDensity, reveal, card.revealVariant, card.animationVariant);
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [card, photo, replayKey]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(""), 2800);
    return () => window.clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    return () => {
      if (photoUrlRef.current) URL.revokeObjectURL(photoUrlRef.current);
    };
  }, []);

  /* ---- content actions ---- */
  function applyOccasion(countryName: string, occ: Occasion) {
    setAltIdx(0);
    patch({ country: countryName, occasion: occ.name, title: occ.title, message: occ.message, icon: occ.icon ?? "" });
  }

  function chooseCountry(name: string) {
    const next = countries.find((c) => c.name === name);
    if (!next) return;
    setQuery("");
    applyOccasion(name, next.occasions[0] ?? universalOccasions[0]);
  }

  function shuffleWording() {
    if (!currentOccasion || !alts.length) return;
    const next = (altIdx + 1) % (alts.length + 1);
    setAltIdx(next);
    patch({ message: next === 0 ? currentOccasion.message : alts[next - 1] });
  }

  function restoreTemplate() {
    if (!currentOccasion) return;
    setAltIdx(0);
    patch({ title: currentOccasion.title, message: currentOccasion.message, icon: currentOccasion.icon ?? card.icon });
  }

  function chooseFloatingStyle(value: string) {
    if (value === "none") {
      patch({ animation: "none" });
      return;
    }
    const style = floatingStyles.find((item) => item.id === Number(value));
    if (style) patch({ animation: style.type, animationVariant: style.variant });
  }

  function chooseOpeningStyle(value: string) {
    if (value === "none") {
      patch({ reveal: "none" });
      return;
    }
    const style = openingStyles.find((item) => item.id === Number(value));
    if (style) patch({ reveal: style.type, revealVariant: style.variant });
  }

  function surpriseMe() {
    const pickOne = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)];
    const floatingStyle = pickOne(floatingStyles);
    const openingStyle = pickOne(openingStyles);
    patch({
      design: pickOne(designs).id,
      frame: pickOne(frames).id,
      font: pickOne(fonts).id,
      animation: floatingStyle.type,
      animationVariant: floatingStyle.variant,
      reveal: openingStyle.type,
      revealVariant: openingStyle.variant,
      titleColor: null,
      messageColor: null,
    });
  }

  async function copyText() {
    try {
      await navigator.clipboard.writeText([card.title, "", card.message, "", card.sender].join("\n").trim());
      say("Message copied.");
    } catch {
      say("Couldn't copy. Select the text and copy it manually.");
    }
  }

  /* ---- photo ---- */
  function handlePhoto(file?: File | null) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      say("Choose an image file (JPG, PNG or WebP).");
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      say("Choose an image smaller than 12 MB.");
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      if (photoUrlRef.current) URL.revokeObjectURL(photoUrlRef.current);
      photoUrlRef.current = url;
      setPhoto({ img, url });
      patch({ photoZoom: 100, photoX: 0, photoY: 0 });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      say("That image couldn't be loaded. Try another file.");
    };
    img.src = url;
  }

  function removePhoto() {
    if (photoUrlRef.current) URL.revokeObjectURL(photoUrlRef.current);
    photoUrlRef.current = null;
    setPhoto(null);
  }

  /* ---- export ---- */
  function slug() {
    const base = card.occasion.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    return `${base || "greeting"}-card`;
  }

  function makeBlob(type: "png" | "jpeg"): Promise<Blob | null> {
    const canvas = document.createElement("canvas");
    renderCard(canvas, card, photo?.img ?? null, exportScale);
    return new Promise((resolve) => canvas.toBlob(resolve, `image/${type}`, 0.95));
  }

  async function download(type: "png" | "jpeg") {
    setBusy(true);
    try {
      const blob = await makeBlob(type);
      if (!blob) {
        say("Export failed. Try a smaller size.");
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${slug()}.${type === "jpeg" ? "jpg" : "png"}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 2000);
      say(`Saved as ${type === "jpeg" ? "JPG" : "PNG"}.`);
    } catch {
      say("Export failed. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function copyImage() {
    setBusy(true);
    try {
      const blob = await makeBlob("png");
      if (!blob) throw new Error("no blob");
      if (!navigator.clipboard || typeof ClipboardItem === "undefined") {
        say("Your browser can't copy images. Download the card instead.");
        return;
      }
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      say("Card copied to clipboard.");
    } catch {
      say("Couldn't copy the image. Download it instead.");
    } finally {
      setBusy(false);
    }
  }

  async function share() {
    setBusy(true);
    try {
      const blob = await makeBlob("png");
      if (!blob) {
        say("Couldn't prepare the card for sharing.");
        return;
      }
      const file = new File([blob], `${slug()}.png`, { type: "image/png" });
      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ title: card.title, text: card.message, files: [file] });
      } else {
        const text = [card.title, card.message, card.sender].filter(Boolean).join("\n\n");
        window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
        say("Opened WhatsApp with your text. Download the card to attach the image.");
      }
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") say("Sharing isn't supported here. Download the card instead.");
    } finally {
      setBusy(false);
    }
  }

  function saveBlob(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  function needsMotion() {
    if (card.animation === "none" && card.reveal === "none") {
      say("Choose a motion effect or card opening in the Motion tab first.");
      return true;
    }
    return false;
  }

  async function exportGif() {
    if (needsMotion()) return;
    setBusy(true);
    setProgress(1);
    try {
      const scale = Math.min(1, 600 / ratio.w);
      const stat = document.createElement("canvas");
      const cover = document.createElement("canvas");
      renderCard(stat, card, photo?.img ?? null, scale);
      renderCardCover(cover, card, scale);
      const fw = stat.width;
      const fh = stat.height;
      const frame = document.createElement("canvas");
      frame.width = fw;
      frame.height = fh;
      const fctx = frame.getContext("2d", { willReadFrequently: true });
      if (!fctx) throw new Error("Canvas unavailable");
      const FRAMES = 75;
      const DELAY_CS = 8;
      const grab = (i: number) => {
        paintFrame(fctx, stat, cover, ratio.w, ratio.h, scale, card.animation, d.accent, (i * DELAY_CS) / 100, card.animationSpeed, card.animationDensity, card.reveal, card.revealVariant, card.animationVariant);
        return fctx.getImageData(0, 0, fw, fh).data;
      };

      const samples: number[] = [];
      for (const i of [0, 19, 38, 57]) {
        const px = grab(i);
        for (let p = 0; p < px.length; p += 4 * 29) samples.push(px[p], px[p + 1], px[p + 2]);
      }
      const palette = buildPalette(Uint8Array.from(samples));
      const quant = makeQuantizer(palette);

      const frames: Uint8Array[] = [];
      for (let i = 0; i < FRAMES; i++) {
        const px = grab(i);
        const idx = new Uint8Array(fw * fh);
        for (let y = 0; y < fh; y++) {
          for (let x = 0; x < fw; x++) {
            const p = (y * fw + x) * 4;
            const dth = (BAYER[(y & 3) * 4 + (x & 3)] - 7.5) * 1.6;
            idx[y * fw + x] = quant(clamp(px[p] + dth, 0, 255), clamp(px[p + 1] + dth, 0, 255), clamp(px[p + 2] + dth, 0, 255));
          }
        }
        frames.push(idx);
        setProgress(Math.max(1, Math.round(((i + 1) / FRAMES) * 100)));
        if (i % 3 === 2) await new Promise((r) => window.setTimeout(r, 0));
      }
      const bytes = encodeGif(frames, fw, fh, palette, DELAY_CS);
      saveBlob(new Blob([bytes as BlobPart], { type: "image/gif" }), `${slug()}.gif`);
      say("Animated GIF saved.");
    } catch {
      say("GIF export failed. Try a different effect or card shape.");
    } finally {
      setBusy(false);
      setProgress(0);
    }
  }

  async function exportVideo() {
    if (needsMotion()) return;
    if (typeof MediaRecorder === "undefined") {
      say("Video export isn't supported in this browser. Use GIF instead.");
      return;
    }
    const mime = ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"].find((m) => MediaRecorder.isTypeSupported(m));
    if (!mime) {
      say("This browser can't record video. Use GIF instead.");
      return;
    }
    setBusy(true);
    setProgress(1);
    try {
      const stat = document.createElement("canvas");
      const cover = document.createElement("canvas");
      renderCard(stat, card, photo?.img ?? null, 1);
      renderCardCover(cover, card, 1);
      const out = document.createElement("canvas");
      out.width = stat.width;
      out.height = stat.height;
      const octx = out.getContext("2d");
      if (!octx) throw new Error("Canvas unavailable");
      paintFrame(octx, stat, cover, ratio.w, ratio.h, 1, card.animation, d.accent, 0, card.animationSpeed, card.animationDensity, card.reveal, card.revealVariant, card.animationVariant);

      const stream = out.captureStream(30);
      const chunks: Blob[] = [];
      const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_000_000 });
      rec.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      const stopped = new Promise<Blob>((resolve) => {
        rec.onstop = () => resolve(new Blob(chunks, { type: mime.split(";")[0] }));
      });
      rec.start();
      const start = performance.now();
      await new Promise<void>((resolve) => {
        const tick = (now: number) => {
          const t = Math.min((now - start) / 1000, LOOP_SEC);
          paintFrame(octx, stat, cover, ratio.w, ratio.h, 1, card.animation, d.accent, t, card.animationSpeed, card.animationDensity, card.reveal, card.revealVariant, card.animationVariant);
          setProgress(Math.max(1, Math.round((t / LOOP_SEC) * 100)));
          if (t < LOOP_SEC) window.requestAnimationFrame(tick);
          else resolve();
        };
        window.requestAnimationFrame(tick);
      });
      rec.stop();
      const blob = await stopped;
      saveBlob(blob, `${slug()}.${mime.includes("mp4") ? "mp4" : "webm"}`);
      say(mime.includes("mp4") ? "Video saved as MP4." : "Video saved as WebM.");
    } catch {
      say("Video export failed. Try GIF instead.");
    } finally {
      setBusy(false);
      setProgress(0);
    }
  }

  function reset() {
    setCard(DEFAULT_STATE);
    removePhoto();
    setAltIdx(0);
    setQuery("");
    setTab("content");
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
    say("Card reset.");
  }

  /* ---- derived ---- */
  const q = query.trim().toLowerCase();
  const matches = (x: Occasion) => !q || x.name.toLowerCase().includes(q) || x.title.toLowerCase().includes(q);
  const localList = selectedCountry.occasions.filter(matches);
  const universalList = universalOccasions.filter((x) => matches(x) && !selectedCountry.occasions.some((c) => c.name === x.name));

  const tabs: { id: Tab; label: string }[] = [
    { id: "content", label: "Message" },
    { id: "style", label: "Style" },
    { id: "photo", label: "Photo" },
    { id: "motion", label: "Motion" },
  ];

  return (
    <ToolShell title="International Greeting Card Maker" onReset={reset} wide>
      <div className="gcp">
        <div className="gcp-layout">
          {/* ---------------- editor ---------------- */}
          <section className="gcp-panel" aria-label="Card editor">
            <div className="gcp-tabs" role="tablist">
              {tabs.map((t) => (
                <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? "on" : ""} onClick={() => setTab(t.id)}>
                  {t.label}
                </button>
              ))}
            </div>

            {tab === "content" && (
              <div className="gcp-body">
                <label className="gcp-label" htmlFor="gcp-country">Country</label>
                <select id="gcp-country" className="gcp-field" value={card.country} onChange={(e) => chooseCountry(e.target.value)}>
                  {countries.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.flag} {c.name}
                    </option>
                  ))}
                </select>

                <label className="gcp-label" htmlFor="gcp-search">Occasion</label>
                <input id="gcp-search" className="gcp-field" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search festivals and occasions" />

                {localList.length > 0 && (
                  <>
                    <div className="gcp-sub">{selectedCountry.flag} {selectedCountry.name}</div>
                    <div className="gcp-chips">
                      {localList.map((x) => (
                        <button type="button" key={`l-${x.name}`} className={card.occasion === x.name ? "on" : ""} onClick={() => applyOccasion(selectedCountry.name, x)}>
                          <span>{x.icon}</span>
                          {x.name}
                        </button>
                      ))}
                    </div>
                  </>
                )}
                {universalList.length > 0 && (
                  <>
                    <div className="gcp-sub">Any day</div>
                    <div className="gcp-chips">
                      {universalList.map((x) => (
                        <button type="button" key={`u-${x.name}`} className={card.occasion === x.name ? "on" : ""} onClick={() => applyOccasion(card.country, x)}>
                          <span>{x.icon}</span>
                          {x.name}
                        </button>
                      ))}
                    </div>
                  </>
                )}
                {!localList.length && !universalList.length && <p className="gcp-empty">No occasions match "{query}". Try a shorter word.</p>}

                <div className="gcp-rule" />

                <label className="gcp-label" htmlFor="gcp-recipient">To</label>
                <input id="gcp-recipient" className="gcp-field" value={card.recipient} onChange={(e) => patch({ recipient: e.target.value })} maxLength={70} placeholder="Dear Sarah" />

                <label className="gcp-label" htmlFor="gcp-title">Headline</label>
                <input id="gcp-title" className="gcp-field" value={card.title} onChange={(e) => patch({ title: e.target.value })} maxLength={100} placeholder="Happy Birthday!" />

                <label className="gcp-label" htmlFor="gcp-message">Message</label>
                <textarea id="gcp-message" className="gcp-field gcp-area" value={card.message} onChange={(e) => patch({ message: e.target.value })} maxLength={500} rows={5} placeholder="Write your wishes. Press Enter for a new line." />
                <div className="gcp-msg-tools">
                  <div>
                    <button type="button" className="gcp-link" onClick={shuffleWording} disabled={!alts.length} title={alts.length ? "Try another wording" : "No alternative wording for this occasion"}>
                      Shuffle wording
                    </button>
                    <button type="button" className="gcp-link" onClick={restoreTemplate} disabled={!currentOccasion}>
                      Restore template
                    </button>
                    <button type="button" className="gcp-link" onClick={copyText}>
                      Copy text
                    </button>
                  </div>
                  <span className="gcp-count">{card.message.length}/500</span>
                </div>

                <label className="gcp-label" htmlFor="gcp-sender">From</label>
                <input id="gcp-sender" className="gcp-field" value={card.sender} onChange={(e) => patch({ sender: e.target.value })} maxLength={70} placeholder="With love, Alex" />

                <div className="gcp-label">Icon</div>
                <div className="gcp-icons">
                  <button type="button" className={!card.icon ? "on none" : "none"} onClick={() => patch({ icon: "" })}>None</button>
                  {iconChoices.map((ic) => (
                    <button type="button" key={ic} className={card.icon === ic ? "on" : ""} onClick={() => patch({ icon: ic })} aria-label={`Use ${ic}`}>
                      {ic}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {tab === "style" && (
              <div className="gcp-body">
                <div className="gcp-label-row">
                  <div className="gcp-label nm">Theme</div>
                  <button type="button" className="gcp-link" onClick={surpriseMe}>Surprise me</button>
                </div>
                <ThemeBrowser themes={designs} selectedId={card.design} onSelect={(design) => patch({ design })} />
                <div className="gcp-themes gcp-custom-theme">
                  <button type="button" className={card.design === "custom" ? "on" : ""} onClick={() => patch({ design: "custom" })} aria-pressed={card.design === "custom"}>
                    <i style={{ background: `linear-gradient(135deg, ${card.customStops[0]}, ${card.customStops[1]} 55%, ${card.customStops[2]})` }}>
                      <b style={{ color: getDesign("custom", card).title }}>Aa</b>
                    </i>
                    <small>Custom mix</small>
                  </button>
                </div>

                <div className="gcp-label">Make your own gradient</div>
                <div className="gcp-colors gcp-custom-colors">
                  {["First", "Second", "Third"].map((label, i) => (
                    <div key={label}>
                      <span>Background {i + 1}</span>
                      <input type="color" aria-label={`Custom background color ${i + 1}`} value={card.customStops[i]} onChange={(e) => setCustomStop(i, e.target.value)} />
                    </div>
                  ))}
                  <div>
                    <span>Pattern accent</span>
                    <input type="color" aria-label="Custom pattern accent" value={card.customAccent} onChange={(e) => updateCustomDesign({ customAccent: e.target.value })} />
                  </div>
                </div>
                <div className="gcp-label">Background pattern</div>
                <Seg
                  label="Background pattern"
                  value={card.customPattern}
                  options={[
                    { id: "none", label: "Clean" },
                    { id: "dots", label: "Dots" },
                    { id: "stripes", label: "Stripes" },
                    { id: "rays", label: "Rays" },
                    { id: "grid", label: "Grid" },
                    { id: "waves", label: "Waves" },
                    { id: "diamonds", label: "Diamonds" },
                    { id: "floral", label: "Floral" },
                  ]}
                  onChange={(v) => updateCustomDesign({ customPattern: v })}
                />

                <div className="gcp-label">Frame</div>
                <Seg label="Frame" value={card.frame} options={frames} onChange={(v) => patch({ frame: v })} />

                <div className="gcp-label">Font</div>
                <div className="gcp-fonts">
                  {fonts.map((x) => (
                    <button type="button" key={x.id} className={card.font === x.id ? "on" : ""} style={{ fontFamily: x.css }} onClick={() => patch({ font: x.id })} aria-pressed={card.font === x.id}>
                      {x.name}
                    </button>
                  ))}
                </div>

                <Range label="Text size" value={card.textScale} min={70} max={130} unit="%" onChange={(v) => patch({ textScale: v })} />

                <div className="gcp-colors">
                  <div>
                    <span>Headline color</span>
                    <div>
                      <input type="color" aria-label="Headline color" value={card.titleColor ?? d.title} onChange={(e) => patch({ titleColor: e.target.value })} />
                      <button type="button" className="gcp-link" disabled={!card.titleColor} onClick={() => patch({ titleColor: null })}>Auto</button>
                    </div>
                  </div>
                  <div>
                    <span>Message color</span>
                    <div>
                      <input type="color" aria-label="Message color" value={card.messageColor ?? d.text} onChange={(e) => patch({ messageColor: e.target.value })} />
                      <button type="button" className="gcp-link" disabled={!card.messageColor} onClick={() => patch({ messageColor: null })}>Auto</button>
                    </div>
                  </div>
                </div>

                <label className="gcp-switch">
                  <input type="checkbox" checked={card.showBrand} onChange={(e) => patch({ showBrand: e.target.checked })} />
                  <span />
                  Show "Made with ToolsAB" on the card
                </label>
              </div>
            )}

            {tab === "photo" && (
              <div className="gcp-body">
                <label
                  className={`gcp-drop ${dragging ? "drag" : ""}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragging(false);
                    handlePhoto(e.dataTransfer.files?.[0]);
                  }}
                >
                  {photo ? <img src={photo.url} alt="Your uploaded photo" /> : <span className="plus">+</span>}
                  <span>
                    <strong>{photo ? "Replace photo" : "Add a photo"}</strong>
                    <small>Drop an image here or browse. JPG, PNG or WebP up to 12 MB.</small>
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      handlePhoto(e.target.files?.[0]);
                      e.target.value = "";
                    }}
                  />
                </label>

                {photo ? (
                  <>
                    <div className="gcp-label">Position</div>
                    <Seg label="Photo position" value={card.photoPos} options={[{ id: "top", label: "Above headline" }, { id: "bottom", label: "Below message" }]} onChange={(v) => patch({ photoPos: v })} />
                    <div className="gcp-label">Shape</div>
                    <Seg label="Photo shape" value={card.photoShape} options={[{ id: "circle", label: "Circle" }, { id: "rounded", label: "Rounded" }, { id: "square", label: "Square" }]} onChange={(v) => patch({ photoShape: v })} />
                    <div className="gcp-label">Size</div>
                    <Seg label="Photo size" value={card.photoSize} options={[{ id: "s", label: "Small" }, { id: "m", label: "Medium" }, { id: "l", label: "Large" }]} onChange={(v) => patch({ photoSize: v })} />
                    <Range label="Zoom" value={card.photoZoom} min={100} max={300} unit="%" onChange={(v) => patch({ photoZoom: v })} />
                    <Range label="Move left / right" value={card.photoX} min={-50} max={50} onChange={(v) => patch({ photoX: v })} />
                    <Range label="Move up / down" value={card.photoY} min={-50} max={50} onChange={(v) => patch({ photoY: v })} />
                    <button type="button" className="gcp-danger" onClick={removePhoto}>Remove photo</button>
                  </>
                ) : (
                  <p className="gcp-empty">Photos stay on your device. They are never uploaded or saved in your draft.</p>
                )}
              </div>
            )}

            {tab === "motion" && (
              <div className="gcp-body">
                <StyleBrowser label="Opening style" groups={openingStyleGroups} selectedId={selectedOpeningStyleId} noneLabel="No opening" onSelect={chooseOpeningStyle} />
                <StyleBrowser label="Floating effect" groups={floatingStyleGroups} selectedId={selectedFloatingStyleId} noneLabel="No floating effect" onSelect={chooseFloatingStyle} />
                <Range label="Animation speed" value={card.animationSpeed} min={1} max={3} unit="x" onChange={(v) => patch({ animationSpeed: v })} />
                <Range label={card.animation === "glow" ? "Glow intensity" : "Particle count"} value={card.animationDensity} min={8} max={44} onChange={(v) => patch({ animationDensity: v })} />
                <p className="gcp-empty">Card openings and floating effects play in the preview and animated GIF/video exports. PNG and JPG downloads are still images.</p>
              </div>
            )}
          </section>

          {/* ---------------- preview ---------------- */}
          <section className="gcp-preview" aria-label="Card preview">
            <div className="gcp-preview-top">
              <Seg label="Card shape" value={card.ratio} options={(Object.keys(ratios) as Ratio[]).map((id) => ({ id, label: ratios[id].label }))} onChange={(v) => patch({ ratio: v })} />
              {card.reveal !== "none" && <button type="button" className="gcp-link" onClick={() => setReplayKey((key) => key + 1)}>Replay opening</button>}
            </div>

            <div className="gcp-stage">
              <div className="gcp-frame" style={{ aspectRatio: `${ratio.w} / ${ratio.h}`, width: `min(100%, calc(68vh * ${ratio.w / ratio.h}))` }}>
                <canvas ref={canvasRef} className="gcp-canvas" role="img" aria-label={`Greeting card preview: ${card.title}`} />
              </div>
            </div>

            <div className="gcp-export-row">
              <span>Export size</span>
              <Seg label="Export size" value={String(exportScale) as "1" | "2"} options={[{ id: "1", label: `${ratio.w} × ${ratio.h}` }, { id: "2", label: `${ratio.w * 2} × ${ratio.h * 2}` }]} onChange={(v) => setExportScale(v === "2" ? 2 : 1)} />
            </div>

            <div className="gcp-actions">
              <button type="button" className="primary" disabled={busy} onClick={() => download("png")}>Download PNG</button>
              <button type="button" disabled={busy} onClick={() => download("jpeg")}>Download JPG</button>
              <button type="button" disabled={busy} onClick={copyImage}>Copy image</button>
              <button type="button" disabled={busy} onClick={share}>Share</button>
            </div>

            <div className="gcp-anim-export">
              <div className="gcp-anim-head">
                <strong>Animated export</strong>
                <span>{LOOP_SEC}-second animation</span>
              </div>
              <div className="gcp-actions">
                <button type="button" disabled={busy || (card.animation === "none" && card.reveal === "none")} onClick={exportGif}>Download GIF</button>
                <button type="button" disabled={busy || (card.animation === "none" && card.reveal === "none")} onClick={exportVideo}>Download video</button>
              </div>
              {card.animation === "none" && card.reveal === "none" ? (
                <p className="gcp-note">Choose a card opening or floating effect in the Motion tab to turn on animated export.</p>
              ) : busy && progress > 0 ? (
                <div className="gcp-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
                  <i style={{ width: `${progress}%` }} />
                </div>
              ) : (
                <p className="gcp-note">The opening plays at the start of the animation. GIF is about 600 px wide and loops; video is full quality (MP4 where supported, otherwise WebM). Keep this tab open while it records.</p>
              )}
            </div>
            <p className="gcp-note">Your draft saves automatically in this browser. Your photo is not saved.</p>
          </section>
        </div>

        {toast && (
          <div className="gcp-toast" role="status">
            {toast}
          </div>
        )}
      </div>

      <style jsx global>{`
        .gcp{--ac:#ff5a1f;--ac-soft:rgba(255,90,31,.12);--bd:var(--border,rgba(128,128,128,.28));--mut:var(--muted-foreground,#777);color:var(--foreground,#242424);width:100%}
        .gcp *{box-sizing:border-box}
        .gcp button{font:inherit;color:inherit}
        .gcp button:focus-visible,.gcp input:focus-visible,.gcp select:focus-visible,.gcp textarea:focus-visible{outline:2px solid var(--ac);outline-offset:2px}
        .gcp-layout{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(320px,.95fr);gap:22px;align-items:start;margin-top:8px}
        .gcp-panel,.gcp-preview{min-width:0;border:1px solid var(--bd);border-radius:18px;background:var(--card,transparent)}
        .gcp-preview{position:sticky;top:16px;padding:18px}
        .gcp-tabs{display:flex;gap:4px;padding:8px;border-bottom:1px solid var(--bd)}
        .gcp-tabs button{flex:1;border:0;background:transparent;padding:10px 8px;border-radius:10px;font-size:13px;font-weight:650;cursor:pointer;color:var(--mut);transition:background .15s,color .15s}
        .gcp-tabs button:hover{background:var(--ac-soft)}
        .gcp-tabs button.on{background:var(--ac);color:#fff}
        .gcp-body{padding:20px}
        .gcp-label{display:block;font-size:12px;font-weight:700;margin:16px 0 7px}
        .gcp-label.nm{margin:0}
        .gcp-label-row{display:flex;align-items:center;justify-content:space-between;margin-bottom:10px}
        .gcp-body>.gcp-label:first-child{margin-top:0}
        .gcp-sub{font-size:11px;color:var(--mut);margin:14px 0 7px;font-weight:600}
        .gcp-field{width:100%;border:1px solid var(--bd);border-radius:10px;background:transparent;color:inherit;font:inherit;font-size:13px;padding:11px 12px}
        .gcp-field:focus{border-color:var(--ac)}
        .gcp-field option,.gcp-field optgroup{color:#222;background:#fff}
        .gcp-area{resize:vertical;line-height:1.55;min-height:96px}
        .gcp-rule{height:1px;background:var(--bd);margin:22px 0 6px}
        .gcp-chips{display:flex;flex-wrap:wrap;gap:7px}
        .gcp-chips button{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--bd);background:transparent;border-radius:999px;padding:7px 12px;font-size:12px;cursor:pointer;transition:border-color .15s,background .15s}
        .gcp-chips button:hover{border-color:var(--ac)}
        .gcp-chips button.on{border-color:var(--ac);background:var(--ac-soft);font-weight:700}
        .gcp-empty{font-size:12px;color:var(--mut);line-height:1.6;margin:14px 0 0}
        .gcp-msg-tools{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:6px;flex-wrap:wrap}
        .gcp-msg-tools>div{display:flex;gap:12px;flex-wrap:wrap}
        .gcp-count{font-size:11px;color:var(--mut)}
        .gcp-link{border:0;background:none;padding:2px 0;font-size:12px;font-weight:650;color:var(--ac);cursor:pointer}
        .gcp-link:disabled{opacity:.4;cursor:not-allowed}
        .gcp-icons{display:flex;flex-wrap:wrap;gap:6px}
        .gcp-icons button{width:38px;height:38px;border:1px solid var(--bd);border-radius:10px;background:transparent;font-size:19px;cursor:pointer}
        .gcp-icons button.none{width:auto;padding:0 12px;font-size:12px}
        .gcp-icons button.on{border-color:var(--ac);background:var(--ac-soft)}
        .gcp-themes{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:9px}
        .gcp-themes button{border:1px solid var(--bd);border-radius:12px;padding:5px;background:transparent;cursor:pointer;text-align:left;min-width:0}
        .gcp-themes button.on{border-color:var(--ac);box-shadow:0 0 0 2px var(--ac-soft)}
        .gcp-themes i{display:grid;place-items:center;height:46px;border-radius:8px}
        .gcp-themes b{font-size:17px;font-weight:700;font-family:Georgia,serif}
        .gcp-themes small{display:block;font-size:10px;margin:6px 2px 2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        .gcp-theme-browser{min-width:0}
        .gcp-theme-browser-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 7px;font-size:11px}
        .gcp-theme-count{color:var(--mut);white-space:nowrap}
        .gcp-theme-selected{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:right}
        .gcp-custom-theme{display:block;margin-top:8px}
        .gcp-custom-theme button{display:grid;grid-template-columns:84px minmax(0,1fr);align-items:center;gap:8px;width:100%;padding:6px}
        .gcp-custom-theme i{height:36px}
        .gcp-custom-theme small{margin:0;text-align:left}
        .gcp-seg{display:flex;gap:3px;padding:3px;border:1px solid var(--bd);border-radius:11px;flex-wrap:wrap}
        .gcp-seg button{flex:1;border:0;background:transparent;border-radius:8px;padding:8px 10px;font-size:12px;font-weight:600;cursor:pointer;color:var(--mut);white-space:nowrap}
        .gcp-seg button.on{background:var(--ac-soft);color:var(--ac)}
        .gcp-fonts{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}
        .gcp-fonts button{border:1px solid var(--bd);border-radius:10px;background:transparent;padding:11px 6px;font-size:15px;cursor:pointer}
        .gcp-fonts button.on{border-color:var(--ac);background:var(--ac-soft)}
        .gcp-range{display:block;margin-top:16px}
        .gcp-range span{display:flex;justify-content:space-between;font-size:12px;font-weight:700;margin-bottom:7px}
        .gcp-range b{font-weight:600;color:var(--mut)}
        .gcp-range input{width:100%;accent-color:var(--ac)}
        .gcp-colors{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:18px}
        .gcp-colors>div{border:1px solid var(--bd);border-radius:12px;padding:10px 12px}
        .gcp-colors span{display:block;font-size:11px;font-weight:700;margin-bottom:8px}
        .gcp-colors>div>div{display:flex;align-items:center;justify-content:space-between}
        .gcp-colors input{width:38px;height:30px;border:0;padding:0;background:none;cursor:pointer}
        .gcp-custom-colors>div{display:flex;align-items:center;justify-content:space-between;gap:8px}
        .gcp-custom-colors span{margin:0}
        .gcp-custom-colors input{flex:none}
        .gcp-switch{display:flex;align-items:center;gap:10px;margin-top:20px;font-size:12px;cursor:pointer}
        .gcp-switch input{position:absolute;opacity:0;pointer-events:none}
        .gcp-switch span{width:34px;height:20px;border-radius:999px;background:var(--bd);position:relative;flex:none;transition:background .15s}
        .gcp-switch span:after{content:"";position:absolute;top:3px;left:3px;width:14px;height:14px;border-radius:50%;background:#fff;transition:transform .15s}
        .gcp-switch input:checked+span{background:var(--ac)}
        .gcp-switch input:checked+span:after{transform:translateX(14px)}
        .gcp-switch input:focus-visible+span{outline:2px solid var(--ac);outline-offset:2px}
        .gcp-drop{display:flex;align-items:center;gap:14px;border:1.5px dashed var(--bd);border-radius:14px;padding:14px;cursor:pointer;transition:border-color .15s,background .15s}
        .gcp-drop:hover,.gcp-drop.drag{border-color:var(--ac);background:var(--ac-soft)}
        .gcp-drop input{display:none}
        .gcp-drop img{width:56px;height:56px;border-radius:10px;object-fit:cover;flex:none}
        .gcp-drop .plus{width:56px;height:56px;border-radius:10px;background:var(--ac-soft);color:var(--ac);display:grid;place-items:center;font-size:28px;flex:none}
        .gcp-drop strong{display:block;font-size:13px}
        .gcp-drop small{display:block;font-size:11px;color:var(--mut);margin-top:3px;line-height:1.5}
        .gcp-danger{margin-top:18px;border:1px solid rgba(220,38,38,.5);color:#dc2626;background:transparent;border-radius:10px;padding:10px 14px;font-size:12px;font-weight:650;cursor:pointer}
        .gcp-style-browser{border:1px solid var(--bd);border-radius:14px;padding:13px;margin-top:18px;min-width:0}
        .gcp-style-browser-head{display:flex;align-items:center;justify-content:space-between;gap:10px}
        .gcp-style-current{display:flex;align-items:center;gap:10px;min-width:0}
        .gcp-style-current>span{display:grid;place-items:center;width:40px;height:40px;border-radius:11px;background:var(--ac-soft);font-size:22px;flex:none}
        .gcp-style-current small,.gcp-style-current strong{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
        .gcp-style-current small{font-size:10px;color:var(--mut);margin-bottom:3px}
        .gcp-style-current strong{font-size:12px}
        .gcp-style-search{display:flex;align-items:center;gap:8px;border:1px solid var(--bd);border-radius:10px;padding:0 10px;margin-top:12px;transition:border-color .15s,box-shadow .15s}
        .gcp-style-search:focus-within{border-color:var(--ac);box-shadow:0 0 0 3px var(--ac-soft)}
        .gcp-style-search>span{font-size:19px;color:var(--mut)}
        .gcp-style-search input{width:100%;min-width:0;border:0;outline:0;background:transparent;color:inherit;font:inherit;font-size:12px;padding:10px 0}
        .gcp-style-search input:focus-visible{outline:none}
        .gcp-style-filters{display:flex;flex-wrap:wrap;gap:6px;padding:10px 1px 5px}
        .gcp-style-filters button,.gcp-style-none{display:inline-flex;align-items:center;justify-content:center;gap:6px;flex:none;border:1px solid var(--bd);border-radius:999px;background:transparent;padding:7px 10px;font-size:11px;cursor:pointer;white-space:nowrap}
        .gcp-style-filters button.on,.gcp-style-none.on{border-color:var(--ac);background:var(--ac-soft);color:var(--ac);font-weight:700}
        .gcp-style-none{width:100%;margin:7px 0}
        .gcp-style-none span{font-size:15px}
        .gcp-style-cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}
        .gcp-style-cards button{display:flex;min-width:0;min-height:88px;flex-direction:column;align-items:flex-start;justify-content:center;gap:4px;border:1px solid var(--bd);border-radius:10px;background:transparent;padding:9px;text-align:left;cursor:pointer}
        .gcp-style-cards button>span{font-size:19px;line-height:1}
        .gcp-style-cards button small{font-size:9px;color:var(--mut);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%}
        .gcp-style-cards button strong{font-size:10px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%}
        .gcp-style-cards button.on{border-color:var(--ac);background:var(--ac-soft);box-shadow:0 0 0 1px var(--ac-soft)}
        .gcp-style-pagination{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:10px}
        .gcp-style-pagination button{border:1px solid var(--bd);border-radius:8px;background:transparent;padding:7px 10px;font-size:10px;cursor:pointer}
        .gcp-style-pagination button:disabled{opacity:.45;cursor:not-allowed}
        .gcp-style-pagination span{font-size:10px;color:var(--mut);text-align:center}
        .gcp-preview-top{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:14px}
        .gcp-stage{padding:clamp(10px,2.5vw,22px);border-radius:14px;background:repeating-linear-gradient(45deg,rgba(128,128,128,.10),rgba(128,128,128,.10) 10px,rgba(128,128,128,.04) 10px,rgba(128,128,128,.04) 20px);display:flex;justify-content:center}
        .gcp-frame{position:relative;max-width:100%;border-radius:6px;overflow:hidden;box-shadow:0 18px 50px rgba(0,0,0,.28)}
        .gcp-canvas{display:block;width:100%;height:100%}
        .gcp-export-row{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:16px 0 10px;font-size:12px;font-weight:700;flex-wrap:wrap}
        .gcp-export-row .gcp-seg{min-width:0}
        .gcp-actions{display:grid;grid-template-columns:1fr 1fr;gap:8px}
        .gcp-actions button{padding:13px 10px;border-radius:11px;border:1px solid var(--bd);background:transparent;font-size:13px;font-weight:700;cursor:pointer;transition:transform .1s,border-color .15s}
        .gcp-actions button:hover:not(:disabled){border-color:var(--ac)}
        .gcp-actions button:active:not(:disabled){transform:scale(.98)}
        .gcp-actions button.primary{background:var(--ac);border-color:var(--ac);color:#fff}
        .gcp-actions button:disabled{opacity:.55;cursor:wait}
        .gcp-note{font-size:11px;color:var(--mut);margin:12px 0 0;line-height:1.5}
        .gcp-toast{position:fixed;z-index:1000;bottom:24px;left:50%;transform:translateX(-50%);max-width:calc(100vw - 32px);background:#1c1c1c;color:#fff;padding:12px 18px;border-radius:12px;font-size:12px;box-shadow:0 10px 30px rgba(0,0,0,.3)}
        .gcp-anim-export{margin-top:18px;padding-top:16px;border-top:1px solid var(--bd)}
        .gcp-anim-head{display:flex;justify-content:space-between;gap:10px;font-size:12px;margin-bottom:10px}
        .gcp-anim-head span{color:var(--mut)}
        .gcp-progress{height:6px;border-radius:999px;background:var(--bd);overflow:hidden;margin-top:12px}
        .gcp-progress i{display:block;height:100%;background:var(--ac);transition:width .15s}
        @media(max-width:900px){.gcp-layout{grid-template-columns:1fr}.gcp-preview{position:static;order:-1}}
        @media(max-width:520px){.gcp-body{padding:16px}.gcp-preview{padding:12px}.gcp-themes{grid-template-columns:repeat(3,minmax(0,1fr))}.gcp-fonts{grid-template-columns:repeat(2,minmax(0,1fr))}.gcp-colors{grid-template-columns:1fr}.gcp-style-cards{grid-template-columns:repeat(2,minmax(0,1fr))}.gcp-actions{grid-template-columns:1fr 1fr}.gcp-tabs button{font-size:12px;padding:9px 4px}}
        @media(prefers-reduced-motion:reduce){.gcp *{transition:none!important}}
      `}</style>
    </ToolShell>
  );
}