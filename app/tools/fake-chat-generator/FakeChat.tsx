"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import ToolShell from "../ToolShell";

type MatchMode = "exact" | "contains" | "starts";
type Kind = "text" | "photo";

type ReplyRule = {
  id: string;
  triggerType: Kind;
  trigger: string;
  match: MatchMode;
  responseType: Kind;
  responseText: string;
  responseImageId: string;
};

type ChatMessage = {
  id: string;
  sender: "me" | "them";
  type: Kind;
  text: string;
  imageId: string;
  time: string;
  status: "sent" | "delivered" | "read";
};

type Contact = {
  id: string;
  name: string;
  phone: string;
  about: string;
  avatarId: string;
  statusMode: "online" | "lastseen";
  lastSeenText: string;
  delay: number;
  fallback: string;
  messages: ChatMessage[];
  rules: ReplyRule[];
};

type Draft = Omit<Contact, "messages" | "rules">;

const STORAGE_KEY = "toolsab-fake-chat-generator-v4";
const OLD_STORAGE_KEY = "toolsab-fake-chat-generator-v3";
const DB_NAME = "toolsab-fake-chat-generator-images";
const STORE_NAME = "images";
const MAX_IMAGE = 8 * 1024 * 1024;
const EMOJIS = ["😀", "😂", "😍", "🥰", "😎", "🤔", "😢", "😡", "👍", "🙏", "🔥", "🎉", "❤️", "💯", "👋", "😴", "🤝", "😅", "🥳", "✨"];
const COLORS = ["#d5eee5", "#fde4cf", "#dbe7fb", "#f6dbe9", "#e8e2fb", "#fff0bd"];

/* ---------- icons ---------- */
const PATHS = {
  send: "M2.01 21 23 12 2.01 3 2 10l15 2-15 2z",
  mic: "M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5.3-3a5.3 5.3 0 0 1-10.6 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11z",
  plus: "M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6z",
  smile:
    "M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zM12 20c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8zm3.5-10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zm-7 0a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM12 17.5c2.33 0 4.31-1.46 5.11-3.5H6.89c.8 2.04 2.78 3.5 5.11 3.5z",
  dots: "M12 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm0 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm0 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4z",
  back: "M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z",
  search:
    "M15.9 14.3H15l-.3-.3c1-1.1 1.6-2.7 1.6-4.3 0-3.7-3-6.7-6.7-6.7S3 6 3 9.7s3 6.7 6.7 6.7c1.6 0 3.2-.6 4.3-1.6l.3.3v.8l5.1 5.1 1.5-1.5-5-5.2zm-6.2 0c-2.5 0-4.6-2-4.6-4.6s2-4.6 4.6-4.6 4.6 2 4.6 4.6-2 4.6-4.6 4.6z",
  camera:
    "M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4zM9 2 7.17 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2h-3.17L15 2H9zm3 15c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5z",
  spark: "M12 2l2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4z",
  edit: "M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z",
  close: "M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z",
  lock: "M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zM9 8V6c0-1.66 1.34-3 3-3s3 1.34 3 3v2H9z",
  photo:
    "M21 19V5c0-1.1-.9-2-2-2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2zM8.5 13.5l2.5 3.01L14.5 12l4.5 6H5l3.5-4.5z",
};

const Icon = ({ d, size = 24 }: { d: string; size?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true">
    <path d={d} />
  </svg>
);

const Tick = ({ status }: { status: ChatMessage["status"] }) => (
  <svg className={`fc-tick ${status === "read" ? "read" : ""}`} viewBox="0 0 16 15" width="16" height="15" fill="currentColor" aria-hidden="true">
    {status === "sent" ? (
      <path d="m11.1 3.316-.478-.372a.365.365 0 0 0-.51.063L4.766 9.879a.32.32 0 0 1-.484.033L1.891 7.769a.366.366 0 0 0-.515.006l-.423.433a.364.364 0 0 0 .006.514l3.258 3.185c.143.14.361.125.484-.033l6.272-8.048a.365.365 0 0 0-.063-.51z" />
    ) : (
      <path d="m15.01 3.316-.478-.372a.365.365 0 0 0-.51.063L8.666 9.879a.32.32 0 0 1-.484.033l-.358-.325a.319.319 0 0 0-.484.032l-.378.483a.418.418 0 0 0 .036.541l1.32 1.266c.143.14.361.125.484-.033l6.272-8.048a.366.366 0 0 0-.064-.512zm-4.1 0-.478-.372a.365.365 0 0 0-.51.063L4.566 9.879a.32.32 0 0 1-.484.033L1.891 7.769a.366.366 0 0 0-.515.006l-.423.433a.364.364 0 0 0 .006.514l3.258 3.185c.143.14.361.125.484-.033l6.272-8.048a.365.365 0 0 0-.063-.51z" />
    )}
  </svg>
);

const uid = () =>
  typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

const nowTime = () =>
  new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

const normalize = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ");

function openImageDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function saveImage(file: File): Promise<string> {
  const db = await openImageDB();
  const id = uid();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(file, id);
    tx.oncomplete = () => {
      db.close();
      resolve(id);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

async function readImage(id: string): Promise<Blob | undefined> {
  if (!id) return undefined;
  const db = await openImageDB();
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(id);
    req.onsuccess = () => {
      db.close();
      resolve(req.result as Blob | undefined);
    };
    req.onerror = () => {
      db.close();
      reject(req.error);
    };
  });
}

async function deleteImage(id: string) {
  if (!id) return;
  const db = await openImageDB();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

const makeContact = (partial: Partial<Contact> = {}): Contact => ({
  id: uid(),
  name: "Alex Morgan",
  phone: "+1 202 555 0148",
  about: "Hey there! I am using WhatsApp.",
  avatarId: "",
  statusMode: "online",
  lastSeenText: "today at 9:41 PM",
  delay: 1200,
  fallback: "",
  messages: [],
  rules: [],
  ...partial,
});

const emptyDraft = (): Draft => {
  const { messages, rules, ...rest } = makeContact();
  void messages;
  void rules;
  return rest;
};

const colorFor = (name: string) => {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length];
};

export default function FakeChat() {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [activeId, setActiveId] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [images, setImages] = useState<Record<string, string>>({});

  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  const [typingId, setTypingId] = useState("");
  const [notice, setNotice] = useState("");
  const [mobileChat, setMobileChat] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);

  const [contactModal, setContactModal] = useState<"" | "new" | "edit">("");
  const [draft, setDraft] = useState<Draft>(emptyDraft());
  const [originalAvatar, setOriginalAvatar] = useState("");

  const [manageOpen, setManageOpen] = useState(false);
  const [editingId, setEditingId] = useState("");
  const [triggerType, setTriggerType] = useState<Kind>("text");
  const [trigger, setTrigger] = useState("");
  const [match, setMatch] = useState<MatchMode>("exact");
  const [responseType, setResponseType] = useState<Kind>("text");
  const [responseText, setResponseText] = useState("");
  const [responseImageId, setResponseImageId] = useState("");

  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const chatFileRef = useRef<HTMLInputElement>(null);
  const responseFileRef = useRef<HTMLInputElement>(null);
  const avatarFileRef = useRef<HTMLInputElement>(null);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const urlsRef = useRef<string[]>([]);
  const imagesRef = useRef<Record<string, string>>({});
  const pendingRef = useRef<Set<string>>(new Set());

  const active = useMemo(
    () => contacts.find((c) => c.id === activeId) || contacts[0],
    [contacts, activeId]
  );

  /* ---------- load / save ---------- */
  useEffect(() => {
    let list: Contact[] = [];
    let current = "";
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed.contacts) && parsed.contacts.length) {
          list = parsed.contacts.map((c: Partial<Contact>) => makeContact(c));
          current = parsed.activeId || "";
        }
      } else {
        const old = localStorage.getItem(OLD_STORAGE_KEY);
        if (old) {
          const o = JSON.parse(old);
          if (o && Array.isArray(o.messages) && Array.isArray(o.rules)) {
            list = [
              makeContact({
                id: o.id || uid(),
                name: o.name || "Alex Morgan",
                phone: o.phone || "",
                messages: o.messages.map((m: Partial<ChatMessage>) => ({
                  id: m.id || uid(),
                  sender: m.sender === "me" ? "me" : "them",
                  type: m.type === "photo" ? "photo" : "text",
                  text: m.text || "",
                  imageId: m.imageId || "",
                  time: m.time || nowTime(),
                  status: "read",
                })),
                rules: o.rules.map((r: Partial<ReplyRule>) => ({
                  id: r.id || uid(),
                  triggerType: r.triggerType === "photo" ? "photo" : "text",
                  trigger: r.trigger || "",
                  match: "exact",
                  responseType: r.responseType === "photo" ? "photo" : "text",
                  responseText: r.responseText || "",
                  responseImageId: r.responseImageId || "",
                })),
              }),
            ];
          }
        }
      }
    } catch {
      // Ignore invalid local browser data.
    }
    if (!list.length) {
      list = [
        makeContact({
          messages: [
            { id: uid(), sender: "them", type: "text", text: "Hey! What's up? 👋", imageId: "", time: nowTime(), status: "read" },
          ],
        }),
      ];
    }
    setContacts(list);
    setActiveId(current && list.some((c) => c.id === current) ? current : list[0].id);
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ contacts, activeId }));
    } catch {
      // Storage full or unavailable.
    }
  }, [contacts, activeId, loaded]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [active?.messages.length, typingId, activeId]);

  useEffect(() => {
    if (!loaded) return;
    const ids = new Set<string>();
    contacts.forEach((c) => {
      if (c.avatarId) ids.add(c.avatarId);
      c.messages.forEach((m) => m.imageId && ids.add(m.imageId));
      c.rules.forEach((r) => r.responseImageId && ids.add(r.responseImageId));
    });
    ids.forEach(async (id) => {
      if (imagesRef.current[id] || pendingRef.current.has(id)) return;
      pendingRef.current.add(id);
      try {
        const blob = await readImage(id);
        if (blob) {
          const url = URL.createObjectURL(blob);
          urlsRef.current.push(url);
          imagesRef.current[id] = url;
          setImages((p) => ({ ...p, [id]: url }));
        }
      } catch {
        // Missing image does not block the chat.
      } finally {
        pendingRef.current.delete(id);
      }
    });
  }, [contacts, loaded]);

  useEffect(
    () => () => {
      timersRef.current.forEach(clearTimeout);
      urlsRef.current.forEach(URL.revokeObjectURL);
    },
    []
  );

  /* lock page scroll while a modal is open */
  useEffect(() => {
    if (!manageOpen && !contactModal) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [manageOpen, contactModal]);

  /* close modal with Escape */
  useEffect(() => {
    if (!manageOpen && !contactModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (contactModal) closeContactModal();
      else if (manageOpen) {
        setManageOpen(false);
        resetRuleForm();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  /* ---------- helpers ---------- */
  function later(fn: () => void, ms: number) {
    timersRef.current.push(setTimeout(fn, ms));
  }

  function toast(text: string) {
    setNotice(text);
    later(() => setNotice(""), 2600);
  }

  function patch(id: string, fn: (c: Contact) => Contact) {
    setContacts((list) => list.map((c) => (c.id === id ? fn(c) : c)));
  }

  function pushMessage(id: string, m: Omit<ChatMessage, "id" | "time" | "status"> & { status?: ChatMessage["status"] }) {
    const item: ChatMessage = { id: uid(), time: nowTime(), status: m.status || "sent", ...m };
    patch(id, (c) => ({ ...c, messages: [...c.messages, item] }));
  }

  async function storeImage(file?: File): Promise<string> {
    if (!file) return "";
    if (!file.type.startsWith("image/")) {
      toast("Please select an image file.");
      return "";
    }
    if (file.size > MAX_IMAGE) {
      toast("Image must be smaller than 8 MB.");
      return "";
    }
    try {
      const id = await saveImage(file);
      const url = URL.createObjectURL(file);
      urlsRef.current.push(url);
      imagesRef.current[id] = url;
      setImages((p) => ({ ...p, [id]: url }));
      return id;
    } catch {
      toast("Could not save this image. Please try again.");
      return "";
    }
  }

  function findRule(c: Contact, kind: Kind, value: string): ReplyRule | null {
    let matches: ReplyRule[] = [];
    if (kind === "photo") {
      matches = c.rules.filter((r) => r.triggerType === "photo");
    } else {
      const v = normalize(value);
      matches = c.rules.filter((r) => {
        if (r.triggerType !== "text") return false;
        const t = normalize(r.trigger);
        if (!t) return false;
        if (r.match === "contains") return v.includes(t);
        if (r.match === "starts") return v.startsWith(t);
        return v === t;
      });
      // Prefer exact matches when several modes match.
      const exact = matches.filter((r) => normalize(r.trigger) === v);
      if (exact.length) matches = exact;
    }
    if (matches.length) return matches[Math.floor(Math.random() * matches.length)];
    if (c.fallback.trim()) {
      return {
        id: "fallback",
        triggerType: kind,
        trigger: "",
        match: "exact",
        responseType: "text",
        responseText: c.fallback.trim(),
        responseImageId: "",
      };
    }
    return null;
  }

  function scheduleReply(c: Contact, rule: ReplyRule) {
    const cid = c.id;
    later(() => patch(cid, (x) => ({ ...x, messages: x.messages.map((m) => (m.sender === "me" && m.status === "sent" ? { ...m, status: "delivered" } : m)) })), 350);
    later(() => {
      patch(cid, (x) => ({ ...x, messages: x.messages.map((m) => (m.sender === "me" ? { ...m, status: "read" } : m)) }));
      setTypingId(cid);
    }, 700);
    later(() => {
      setTypingId((p) => (p === cid ? "" : p));
      if (rule.responseType === "photo" && rule.responseImageId) {
        pushMessage(cid, { sender: "them", type: "photo", text: "", imageId: rule.responseImageId });
      } else if (rule.responseText.trim()) {
        pushMessage(cid, { sender: "them", type: "text", text: rule.responseText.trim(), imageId: "" });
      }
    }, 700 + Math.max(300, c.delay));
  }

  /* ---------- chat actions ---------- */
  function sendText() {
    if (!active) return;
    const value = message.trim();
    if (!value) return;
    pushMessage(active.id, { sender: "me", type: "text", text: value, imageId: "" });
    setMessage("");
    setEmojiOpen(false);
    const rule = findRule(active, "text", value);
    if (rule) scheduleReply(active, rule);
    inputRef.current?.focus();
  }

  async function handleChatPhoto(file?: File) {
    if (!active) return;
    const id = await storeImage(file);
    if (chatFileRef.current) chatFileRef.current.value = "";
    if (!id) return;
    pushMessage(active.id, { sender: "me", type: "photo", text: "", imageId: id });
    const rule = findRule(active, "photo", "");
    if (rule) scheduleReply(active, rule);
  }

  function deleteMessage(mid: string) {
    if (!active) return;
    patch(active.id, (c) => ({ ...c, messages: c.messages.filter((m) => m.id !== mid) }));
  }

  function clearConversation() {
    if (!active) return;
    patch(active.id, (c) => ({ ...c, messages: [] }));
    setTypingId("");
    setMenuOpen(false);
    toast("Conversation cleared.");
  }

  function exportChat() {
    if (!active) return;
    const lines = active.messages.map(
      (m) => `[${m.time}] ${m.sender === "me" ? "Me" : active.name}: ${m.type === "photo" ? "<photo>" : m.text}`
    );
    const blob = new Blob([`Fictional chat with ${active.name}\n\n${lines.join("\n")}`], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `chat-${active.name.replace(/\s+/g, "-").toLowerCase()}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    setMenuOpen(false);
    toast("Chat exported.");
  }

  /* ---------- contacts ---------- */
  function openNewContact() {
    setDraft(emptyDraft());
    setOriginalAvatar("");
    setContactModal("new");
    setMenuOpen(false);
  }

  function openEditContact() {
    if (!active) return;
    const { messages, rules, ...rest } = active;
    void messages;
    void rules;
    setDraft(rest);
    setOriginalAvatar(active.avatarId);
    setContactModal("edit");
    setMenuOpen(false);
  }

  function closeContactModal() {
    if (draft.avatarId && draft.avatarId !== originalAvatar) deleteImage(draft.avatarId).catch(() => undefined);
    setContactModal("");
  }

  async function chooseAvatar(file?: File) {
    const id = await storeImage(file);
    if (avatarFileRef.current) avatarFileRef.current.value = "";
    if (!id) return;
    if (draft.avatarId && draft.avatarId !== originalAvatar) deleteImage(draft.avatarId).catch(() => undefined);
    setDraft((d) => ({ ...d, avatarId: id }));
  }

  function saveContact() {
    const name = draft.name.trim();
    if (!name) {
      toast("Enter a contact name.");
      return;
    }
    const clean: Draft = { ...draft, name, phone: draft.phone.trim(), about: draft.about.trim() };
    if (originalAvatar && originalAvatar !== clean.avatarId) deleteImage(originalAvatar).catch(() => undefined);

    if (contactModal === "new") {
      const c = makeContact({ ...clean, id: uid() });
      setContacts((list) => [c, ...list]);
      setActiveId(c.id);
      setMobileChat(true);
      toast("Contact created.");
    } else {
      patch(clean.id, (c) => ({ ...c, ...clean }));
      toast("Contact updated.");
    }
    setContactModal("");
  }

  function deleteContact() {
    if (!active) return;
    if (contacts.length === 1) {
      toast("Keep at least one contact. Edit it instead.");
      setMenuOpen(false);
      return;
    }
    const ids = new Set<string>();
    if (active.avatarId) ids.add(active.avatarId);
    active.messages.forEach((m) => m.imageId && ids.add(m.imageId));
    active.rules.forEach((r) => r.responseImageId && ids.add(r.responseImageId));
    ids.forEach((id) => deleteImage(id).catch(() => undefined));
    const rest = contacts.filter((c) => c.id !== active.id);
    setContacts(rest);
    setActiveId(rest[0].id);
    setMenuOpen(false);
    setMobileChat(false);
    toast("Contact deleted.");
  }

  /* ---------- rules ---------- */
  function resetRuleForm() {
    setEditingId("");
    setTriggerType("text");
    setTrigger("");
    setMatch("exact");
    setResponseType("text");
    setResponseText("");
    setResponseImageId("");
    if (responseFileRef.current) responseFileRef.current.value = "";
  }

  function editRule(rule: ReplyRule) {
    setEditingId(rule.id);
    setTriggerType(rule.triggerType);
    setTrigger(rule.trigger);
    setMatch(rule.match || "exact");
    setResponseType(rule.responseType);
    setResponseText(rule.responseText);
    setResponseImageId(rule.responseImageId);
  }

  async function chooseResponsePhoto(file?: File) {
    const id = await storeImage(file);
    if (responseFileRef.current) responseFileRef.current.value = "";
    if (!id) return;
    setResponseImageId(id);
  }

  function saveRule() {
    if (!active) return;
    if (triggerType === "text" && !trigger.trim()) return toast("Enter the message that should trigger the reply.");
    if (responseType === "text" && !responseText.trim()) return toast("Enter the reply message.");
    if (responseType === "photo" && !responseImageId) return toast("Upload a reply photo first.");

    const rule: ReplyRule = {
      id: editingId || uid(),
      triggerType,
      trigger: triggerType === "text" ? trigger.trim() : "",
      match: triggerType === "text" ? match : "exact",
      responseType,
      responseText: responseType === "text" ? responseText.trim() : "",
      responseImageId: responseType === "photo" ? responseImageId : "",
    };

    patch(active.id, (c) => ({
      ...c,
      rules: editingId ? c.rules.map((r) => (r.id === editingId ? rule : r)) : [...c.rules, rule],
    }));
    toast(editingId ? "Reply pair updated." : "Reply pair saved.");
    resetRuleForm();
  }

  async function deleteRule(id: string) {
    if (!active) return;
    const rule = active.rules.find((r) => r.id === id);
    patch(active.id, (c) => ({ ...c, rules: c.rules.filter((r) => r.id !== id) }));
    if (rule?.responseImageId) {
      const used =
        contacts.some((c) => c.messages.some((m) => m.imageId === rule.responseImageId)) ||
        contacts.some((c) => c.rules.some((r) => r.id !== id && r.responseImageId === rule.responseImageId));
      if (!used) await deleteImage(rule.responseImageId).catch(() => undefined);
    }
    if (editingId === id) resetRuleForm();
    toast("Reply pair deleted.");
  }

  function duplicateRule(rule: ReplyRule) {
    if (!active) return;
    patch(active.id, (c) => ({ ...c, rules: [...c.rules, { ...rule, id: uid() }] }));
    toast("Reply pair duplicated.");
  }

  function resetAll() {
    timersRef.current.forEach(clearTimeout);
    contacts.forEach((c) => {
      if (c.avatarId) deleteImage(c.avatarId).catch(() => undefined);
      c.messages.forEach((m) => m.imageId && deleteImage(m.imageId).catch(() => undefined));
      c.rules.forEach((r) => r.responseImageId && deleteImage(r.responseImageId).catch(() => undefined));
    });
    const fresh = makeContact();
    setContacts([fresh]);
    setActiveId(fresh.id);
    setImages({});
    imagesRef.current = {};
    setTypingId("");
    setMessage("");
    setManageOpen(false);
    setContactModal("");
    setMobileChat(false);
    resetRuleForm();
    toast("Everything reset.");
  }

  /* ---------- render helpers ---------- */
  const avatar = (c: { name: string; avatarId: string }, size = 44) => {
    const src = c.avatarId ? images[c.avatarId] : "";
    return (
      <div
        className="fc-avatar"
        style={{
          width: size,
          height: size,
          minWidth: size,
          background: src ? "#e7ece9" : colorFor(c.name),
          fontSize: size * 0.42,
        }}
      >
        {src ? <img src={src} alt={c.name} /> : (c.name.trim().charAt(0) || "?").toUpperCase()}
      </div>
    );
  };

  const statusLine = (c: Contact) =>
    typingId === c.id ? "typing..." : c.statusMode === "online" ? "online" : `last seen ${c.lastSeenText}`;

  const lastPreview = (c: Contact) => {
    const m = c.messages.at(-1);
    if (!m) return <>{c.about || "Start a conversation"}</>;
    return (
      <>
        {m.sender === "me" && <Tick status={m.status} />}
        {m.type === "photo" ? (
          <>
            <Icon d={PATHS.camera} size={14} /> Photo
          </>
        ) : (
          m.text
        )}
      </>
    );
  };

  const filtered = contacts.filter(
    (c) => !search.trim() || c.name.toLowerCase().includes(search.toLowerCase()) || c.phone.includes(search)
  );

  if (!loaded || !active) {
    return (
      <ToolShell title="Fake Chat Generator" onReset={resetAll} wide>
        <div style={{ padding: 40, textAlign: "center", color: "#78838e" }}>Loading…</div>
      </ToolShell>
    );
  }

  const closeManage = () => {
    setManageOpen(false);
    resetRuleForm();
  };

  return (
    <ToolShell title="Fake Chat Generator" onReset={resetAll} wide>
      <div className="fc-root">
        {notice && <div className="fc-toast">{notice}</div>}

        <div className="fc-toolbar">
          <div>
            <div className="fc-eyebrow">CHAT SIMULATOR</div>
            <h2>Conversation Studio</h2>
            <p>Create fictional contacts, set a profile photo and save the replies they send back.</p>
          </div>
          <div className="fc-toolbar-actions">
            <button className="fc-btn fc-btn-light" onClick={openNewContact}>
              <Icon d={PATHS.plus} size={16} /> New contact
            </button>
            <button
              className="fc-btn fc-btn-primary"
              onClick={() => {
                resetRuleForm();
                setManageOpen(true);
              }}
            >
              <Icon d={PATHS.spark} size={14} /> Manage replies
              <span className="fc-count">{active.rules.length}</span>
            </button>
          </div>
        </div>

        <div className={`fc-workspace ${mobileChat ? "show-chat" : ""}`}>
          {/* ---------- sidebar ---------- */}
          <aside className="fc-chat-sidebar">
            <div className="fc-sidebar-heading">
              <div>
                <span className="fc-eyebrow">YOUR SIMULATION</span>
                <h3>Chats</h3>
              </div>
              <button className="fc-icon-btn" title="New contact" onClick={openNewContact}>
                <Icon d={PATHS.edit} size={18} />
              </button>
            </div>

            <div className="fc-search">
              <Icon d={PATHS.search} size={18} />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search contacts" />
            </div>

            <div className="fc-contact-list">
              {filtered.length === 0 && <div className="fc-no-result">No contacts found</div>}
              {filtered.map((c) => (
                <div
                  key={c.id}
                  className={`fc-contact ${c.id === active.id ? "active" : ""}`}
                  onClick={() => {
                    setActiveId(c.id);
                    setMobileChat(true);
                    setMenuOpen(false);
                  }}
                >
                  {avatar(c, 49)}
                  <div className="fc-contact-copy">
                    <div className="fc-contact-line">
                      <strong>{c.name}</strong>
                      <small>{c.messages.at(-1)?.time || ""}</small>
                    </div>
                    <p>
                      {typingId === c.id ? <span className="fc-typing-text">typing...</span> : lastPreview(c)}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            <div className="fc-sidebar-note">
              <Icon d={PATHS.lock} size={16} />
              <div>
                <strong>Private simulation</strong>
                <p>Contacts, replies and photos are stored in this browser only.</p>
              </div>
            </div>
          </aside>

          {/* ---------- chat ---------- */}
          <section className="fc-chat">
            <header className="fc-chat-header">
              <button className="fc-back" onClick={() => setMobileChat(false)} title="Back">
                <Icon d={PATHS.back} size={22} />
              </button>
              {avatar(active, 40)}
              <div className="fc-chat-person" onClick={openEditContact}>
                <strong>{active.name}</strong>
                <span>{statusLine(active)}</span>
              </div>
              <div className="fc-chat-header-actions">
                <button
                  title="Manage replies"
                  onClick={() => {
                    resetRuleForm();
                    setManageOpen(true);
                  }}
                >
                  <Icon d={PATHS.spark} size={20} />
                </button>
                <button title="Menu" onClick={() => setMenuOpen((v) => !v)}>
                  <Icon d={PATHS.dots} size={22} />
                </button>
              </div>
              {menuOpen && (
                <>
                  <div className="fc-menu-shield" onClick={() => setMenuOpen(false)} />
                  <div className="fc-menu">
                    <button onClick={openEditContact}>Contact info</button>
                    <button
                      onClick={() => {
                        setMenuOpen(false);
                        resetRuleForm();
                        setManageOpen(true);
                      }}
                    >
                      Manage replies
                    </button>
                    <button onClick={exportChat}>Export chat</button>
                    <button onClick={clearConversation}>Clear chat</button>
                    <button className="danger" onClick={deleteContact}>
                      Delete contact
                    </button>
                  </div>
                </>
              )}
            </header>

            <div className="fc-chat-body">
              <div className="fc-date-pill">TODAY</div>
              <div className="fc-encryption">
                <Icon d={PATHS.lock} size={11} />
                <span>Messages in this simulator are fictional and stay on your device. This is not WhatsApp.</span>
              </div>

              {active.messages.map((item, i) => {
                const prev = active.messages[i - 1];
                const tail = !prev || prev.sender !== item.sender;
                const out = item.sender === "me";
                return (
                  <div key={item.id} className={`fc-message-row ${out ? "outgoing" : "incoming"} ${tail ? "gap" : ""}`}>
                    <div className={`fc-bubble ${out ? "fc-bubble-out" : "fc-bubble-in"} ${tail ? "tail" : ""} ${item.type === "photo" ? "photo" : ""}`}>
                      <button className="fc-msg-del" title="Delete message" onClick={() => deleteMessage(item.id)}>
                        ×
                      </button>
                      {item.type === "photo" ? (
                        <div className="fc-photo-wrap">
                          {images[item.imageId] ? (
                            <img className="fc-chat-image" src={images[item.imageId]} alt="Shared" />
                          ) : (
                            <div className="fc-image-missing">Image unavailable</div>
                          )}
                          <span className="fc-meta on-photo">
                            {item.time}
                            {out && <Tick status={item.status} />}
                          </span>
                        </div>
                      ) : (
                        <>
                          <span className="fc-message-text">{item.text}</span>
                          <span className="fc-meta">
                            {item.time}
                            {out && <Tick status={item.status} />}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}

              {typingId === active.id && (
                <div className="fc-message-row incoming gap">
                  <div className="fc-bubble fc-bubble-in tail fc-typing">
                    <i />
                    <i />
                    <i />
                  </div>
                </div>
              )}
              <div ref={bottomRef} />
            </div>

            {emojiOpen && (
              <div className="fc-emoji-panel">
                {EMOJIS.map((e) => (
                  <button
                    key={e}
                    onClick={() => {
                      setMessage((m) => m + e);
                      inputRef.current?.focus();
                    }}
                  >
                    {e}
                  </button>
                ))}
              </div>
            )}

            <div className="fc-chat-composer">
              <button className={`fc-attach ${emojiOpen ? "on" : ""}`} title="Emoji" onClick={() => setEmojiOpen((v) => !v)}>
                <Icon d={PATHS.smile} size={26} />
              </button>
              <button className="fc-attach" title="Attach photo" onClick={() => chatFileRef.current?.click()}>
                <Icon d={PATHS.plus} size={26} />
              </button>
              <input
                ref={chatFileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                hidden
                onChange={(e) => handleChatPhoto(e.target.files?.[0])}
              />
              <input
                ref={inputRef}
                className="fc-message-input"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") sendText();
                }}
                placeholder="Type a message"
              />
              {message.trim() ? (
                <button className="fc-send" onClick={sendText} title="Send">
                  <Icon d={PATHS.send} size={20} />
                </button>
              ) : (
                <button className="fc-attach" title="Voice message (decorative)" tabIndex={-1}>
                  <Icon d={PATHS.mic} size={24} />
                </button>
              )}
            </div>
          </section>
        </div>

        {/* ---------- manage replies modal (portal) ---------- */}
        {manageOpen &&
          createPortal(
            <div
              className="fc-modal-backdrop"
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) closeManage();
              }}
            >
              <section className="fc-reply-modal">
                <div className="fc-modal-header">
                  <div>
                    <span className="fc-eyebrow">AUTOMATION · {active.name.toUpperCase()}</span>
                    <h3>Manage saved replies</h3>
                    <p>Define what {active.name} replies when you send a particular message.</p>
                  </div>
                  <button className="fc-close" onClick={closeManage} title="Close">
                    <Icon d={PATHS.close} size={20} />
                  </button>
                </div>

                <div className="fc-modal-content">
                  <div className="fc-rule-form">
                    <div className="fc-form-heading">
                      <strong>{editingId ? "Edit reply pair" : "Create a reply pair"}</strong>
                      <span>STEP 1 · TRIGGER</span>
                    </div>

                    <label className="fc-label">When I send</label>
                    <div className="fc-segment">
                      <button className={triggerType === "text" ? "selected" : ""} onClick={() => setTriggerType("text")}>
                        Text message
                      </button>
                      <button
                        className={triggerType === "photo" ? "selected" : ""}
                        onClick={() => {
                          setTriggerType("photo");
                          setTrigger("");
                        }}
                      >
                        Photo upload
                      </button>
                    </div>

                    {triggerType === "text" ? (
                      <>
                        <input
                          className="fc-field"
                          value={trigger}
                          onChange={(e) => setTrigger(e.target.value)}
                          placeholder="Example: Hi"
                        />
                        <label className="fc-label fc-mt">Match type</label>
                        <div className="fc-segment">
                          {(["exact", "contains", "starts"] as MatchMode[]).map((m) => (
                            <button key={m} className={match === m ? "selected" : ""} onClick={() => setMatch(m)}>
                              {m === "exact" ? "Exact" : m === "contains" ? "Contains" : "Starts with"}
                            </button>
                          ))}
                        </div>
                      </>
                    ) : (
                      <div className="fc-hint">Any photo uploaded in the chat will trigger this reply.</div>
                    )}

                    <div className="fc-form-heading fc-response-heading">
                      <strong>Contact should reply with</strong>
                      <span>STEP 2 · RESPONSE</span>
                    </div>

                    <div className="fc-segment">
                      <button className={responseType === "text" ? "selected" : ""} onClick={() => setResponseType("text")}>
                        Text reply
                      </button>
                      <button className={responseType === "photo" ? "selected" : ""} onClick={() => setResponseType("photo")}>
                        Photo reply
                      </button>
                    </div>

                    {responseType === "text" ? (
                      <textarea
                        className="fc-field fc-textarea"
                        value={responseText}
                        onChange={(e) => setResponseText(e.target.value)}
                        placeholder="Example: Hello! How are you?"
                        rows={3}
                      />
                    ) : (
                      <div className="fc-upload-box">
                        {responseImageId && images[responseImageId] ? (
                          <div className="fc-upload-preview">
                            <img src={images[responseImageId]} alt="Reply preview" />
                            <button onClick={() => setResponseImageId("")}>Remove photo</button>
                          </div>
                        ) : (
                          <>
                            <div className="fc-upload-icon">
                              <Icon d={PATHS.photo} size={30} />
                            </div>
                            <strong>Upload reply photo</strong>
                            <p>JPG, PNG, WEBP or GIF · Maximum 8 MB</p>
                            <button className="fc-btn fc-btn-light" onClick={() => responseFileRef.current?.click()}>
                              Choose photo
                            </button>
                          </>
                        )}
                        <input
                          ref={responseFileRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif"
                          hidden
                          onChange={(e) => chooseResponsePhoto(e.target.files?.[0])}
                        />
                      </div>
                    )}

                    <button className="fc-btn fc-btn-primary fc-save-rule" onClick={saveRule}>
                      {editingId ? "Save changes" : "Save message & reply"}
                    </button>
                    {editingId && (
                      <button className="fc-cancel-edit" onClick={resetRuleForm}>
                        Cancel editing
                      </button>
                    )}
                  </div>

                  <div className="fc-saved-section">
                    <div className="fc-saved-title">
                      <div>
                        <strong>Your saved pairs</strong>
                        <p>These are settings, not chat messages.</p>
                      </div>
                      <span className="fc-count-badge">{active.rules.length}</span>
                    </div>

                    {active.rules.length === 0 ? (
                      <div className="fc-empty-rules">
                        <div>✉</div>
                        <strong>No saved replies yet</strong>
                        <p>Create your first pair. For example, Hi → Hello.</p>
                      </div>
                    ) : (
                      <div className="fc-rule-list">
                        {active.rules.map((rule) => (
                          <div className="fc-rule-card" key={rule.id}>
                            <div className="fc-rule-pair">
                              <div className="fc-rule-trigger">
                                <small>YOU SEND{rule.triggerType === "text" ? ` · ${rule.match.toUpperCase()}` : ""}</small>
                                <strong>{rule.triggerType === "photo" ? "📷 Upload a photo" : rule.trigger}</strong>
                              </div>
                              <div className="fc-rule-arrow">↓</div>
                              <div className="fc-rule-response">
                                <small>THEY REPLY</small>
                                {rule.responseType === "photo" ? (
                                  <div className="fc-rule-photo">
                                    {images[rule.responseImageId] ? <img src={images[rule.responseImageId]} alt="Saved reply" /> : "📷"}
                                    <strong>Photo reply</strong>
                                  </div>
                                ) : (
                                  <strong>{rule.responseText}</strong>
                                )}
                              </div>
                            </div>
                            <div className="fc-rule-actions">
                              <button onClick={() => duplicateRule(rule)}>Duplicate</button>
                              <button onClick={() => editRule(rule)}>Edit</button>
                              <button className="delete" onClick={() => deleteRule(rule.id)}>
                                Delete
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="fc-random-note">
                      <Icon d={PATHS.spark} size={12} />
                      <span>
                        If several saved pairs match the same message, one matching reply is selected randomly. Exact matches win over partial ones.
                      </span>
                    </div>
                  </div>
                </div>
              </section>
            </div>,
            document.body
          )}

        {/* ---------- contact modal (portal) ---------- */}
        {contactModal &&
          createPortal(
            <div
              className="fc-modal-backdrop"
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) closeContactModal();
              }}
            >
              <section className="fc-settings-modal">
                <div className="fc-modal-header">
                  <div>
                    <span className="fc-eyebrow">CHAT PROFILE</span>
                    <h3>{contactModal === "new" ? "New contact" : "Contact settings"}</h3>
                    <p>Customize the fictional contact shown in the chat.</p>
                  </div>
                  <button className="fc-close" onClick={closeContactModal} title="Close">
                    <Icon d={PATHS.close} size={20} />
                  </button>
                </div>

                <div className="fc-settings-body">
                  <div className="fc-dp-block">
                    <div className="fc-dp-edit" onClick={() => avatarFileRef.current?.click()} title="Change profile photo">
                      {avatar(draft, 104)}
                      <span className="fc-dp-badge">
                        <Icon d={PATHS.camera} size={17} />
                      </span>
                    </div>
                    <div className="fc-dp-actions">
                      <button className="fc-btn fc-btn-light" onClick={() => avatarFileRef.current?.click()}>
                        {draft.avatarId ? "Change photo" : "Upload photo"}
                      </button>
                      {draft.avatarId && (
                        <button
                          className="fc-link-danger"
                          onClick={() => {
                            if (draft.avatarId !== originalAvatar) deleteImage(draft.avatarId).catch(() => undefined);
                            setDraft((d) => ({ ...d, avatarId: "" }));
                          }}
                        >
                          Remove photo
                        </button>
                      )}
                    </div>
                    <input
                      ref={avatarFileRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      hidden
                      onChange={(e) => chooseAvatar(e.target.files?.[0])}
                    />
                  </div>

                  <label className="fc-label">Contact name</label>
                  <input className="fc-field" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Enter contact name" />

                  <label className="fc-label fc-mt">Phone number</label>
                  <input className="fc-field" value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} placeholder="Enter phone number" />

                  <label className="fc-label fc-mt">About</label>
                  <input className="fc-field" value={draft.about} onChange={(e) => setDraft({ ...draft, about: e.target.value })} placeholder="Hey there! I am using WhatsApp." />

                  <label className="fc-label fc-mt">Status shown in header</label>
                  <div className="fc-segment">
                    <button className={draft.statusMode === "online" ? "selected" : ""} onClick={() => setDraft({ ...draft, statusMode: "online" })}>
                      Online
                    </button>
                    <button className={draft.statusMode === "lastseen" ? "selected" : ""} onClick={() => setDraft({ ...draft, statusMode: "lastseen" })}>
                      Last seen
                    </button>
                  </div>
                  {draft.statusMode === "lastseen" && (
                    <input className="fc-field" value={draft.lastSeenText} onChange={(e) => setDraft({ ...draft, lastSeenText: e.target.value })} placeholder="today at 9:41 PM" />
                  )}

                  <label className="fc-label fc-mt">Reply speed (typing time)</label>
                  <div className="fc-segment">
                    {[
                      [600, "Fast"],
                      [1200, "Normal"],
                      [2500, "Slow"],
                      [4000, "Very slow"],
                    ].map(([v, l]) => (
                      <button key={v} className={draft.delay === v ? "selected" : ""} onClick={() => setDraft({ ...draft, delay: v as number })}>
                        {l}
                      </button>
                    ))}
                  </div>

                  <label className="fc-label fc-mt">Default reply (when no saved message matches)</label>
                  <input className="fc-field" value={draft.fallback} onChange={(e) => setDraft({ ...draft, fallback: e.target.value })} placeholder="Optional. Example: Okay 👍" />

                  <button className="fc-btn fc-btn-primary fc-save-rule" onClick={saveContact}>
                    {contactModal === "new" ? "Create contact" : "Save contact"}
                  </button>
                </div>
              </section>
            </div>,
            document.body
          )}

        {/* global on purpose: helper-rendered JSX (avatar, ticks) and portal modals need these styles */}
        <style jsx global>{`
          .fc-root,
          .fc-modal-backdrop {
            --green: #087e65;
            --green-dark: #075e4b;
            --line: #e8ecef;
            --muted: #78838e;
            color: #202a33;
            font-family: inherit;
          }
          .fc-root button,
          .fc-root input,
          .fc-root textarea,
          .fc-modal-backdrop button,
          .fc-modal-backdrop input,
          .fc-modal-backdrop textarea {
            font-family: inherit;
          }
          .fc-root {
            position: relative;
          }
          .fc-root svg,
          .fc-modal-backdrop svg {
            flex-shrink: 0;
            display: block;
          }

          /* ---------- toolbar ---------- */
          .fc-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 18px; margin-bottom: 20px; }
          .fc-eyebrow { color: #07856b; font-size: 10px; font-weight: 800; letter-spacing: 1.35px; }
          .fc-toolbar h2 { margin: 5px 0; font-size: 25px; letter-spacing: -0.8px; }
          .fc-toolbar p { color: var(--muted); margin: 0; font-size: 13px; }
          .fc-toolbar-actions { display: flex; flex-wrap: wrap; gap: 9px; }
          .fc-btn { min-height: 40px; border: 1px solid transparent; border-radius: 9px; padding: 0 14px; font-weight: 700; font-size: 12px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 8px; transition: 0.18s ease; }
          .fc-btn-primary { color: white; background: var(--green); box-shadow: 0 6px 16px rgba(8, 126, 101, 0.22); }
          .fc-btn-primary:hover { background: var(--green-dark); transform: translateY(-1px); }
          .fc-btn-light { background: white; border-color: #dce3e7; color: #35434d; }
          .fc-btn-light:hover { background: #f6f9f8; }
          .fc-count, .fc-count-badge { display: inline-flex; align-items: center; justify-content: center; min-width: 21px; height: 21px; border-radius: 20px; background: rgba(255, 255, 255, 0.2); font-size: 11px; }

          /* ---------- workspace / sidebar ---------- */
          .fc-workspace { display: grid; grid-template-columns: 340px minmax(0, 1fr); height: 700px; border: 1px solid #dfe5e8; border-radius: 15px; overflow: hidden; background: white; box-shadow: 0 12px 35px rgba(24, 44, 55, 0.07); }
          .fc-chat-sidebar { display: flex; flex-direction: column; border-right: 1px solid var(--line); background: #fff; min-width: 0; min-height: 0; }
          .fc-sidebar-heading { height: 69px; flex: 0 0 69px; padding: 0 16px; display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid var(--line); background: #f0f2f5; }
          .fc-sidebar-heading h3 { font-size: 19px; margin: 3px 0 0; }
          .fc-icon-btn { width: 38px; height: 38px; border: 0; border-radius: 50%; background: transparent; color: #54656f; cursor: pointer; display: flex; align-items: center; justify-content: center; }
          .fc-icon-btn:hover { background: #e4e8ea; }
          .fc-search { margin: 8px 12px; height: 36px; border-radius: 8px; background: #f0f2f5; display: flex; align-items: center; gap: 12px; padding: 0 12px; color: #54656f; }
          .fc-search input { flex: 1; min-width: 0; border: 0; outline: none; background: transparent; font-size: 13px; color: #26342e; }
          .fc-contact-list { flex: 1; min-height: 0; overflow-y: auto; }
          .fc-no-result { padding: 24px; text-align: center; color: #8b9790; font-size: 12px; }
          .fc-contact { display: flex; gap: 14px; padding: 0 14px; height: 72px; align-items: center; cursor: pointer; transition: background 0.15s; }
          .fc-contact:hover { background: #f5f6f6; }
          .fc-contact.active { background: #f0f2f5; }
          .fc-contact-copy { min-width: 0; flex: 1; height: 100%; display: flex; flex-direction: column; justify-content: center; border-bottom: 1px solid #f0f2f2; }
          .fc-contact-line { display: flex; justify-content: space-between; align-items: baseline; gap: 6px; }
          .fc-contact-line strong { font-size: 16px; font-weight: 500; color: #111b21; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
          .fc-contact-line small { color: #667781; font-size: 12px; flex-shrink: 0; }
          .fc-contact-copy p { display: flex; align-items: center; gap: 3px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #667781; font-size: 14px; margin: 3px 0 0; }
          .fc-contact-copy p .fc-tick { margin-right: 2px; }
          .fc-typing-text { color: #00a884; font-weight: 500; }
          .fc-sidebar-note { display: flex; gap: 9px; margin: 12px; padding: 12px; border-radius: 9px; background: #f6f8f8; color: #687780; font-size: 11px; }
          .fc-sidebar-note strong { color: #46545d; }
          .fc-sidebar-note p { margin: 4px 0 0; line-height: 1.5; }

          /* ---------- avatar ---------- */
          .fc-avatar { border-radius: 50%; color: #08775e; display: flex; align-items: center; justify-content: center; font-weight: 600; overflow: hidden; flex-shrink: 0; line-height: 1; user-select: none; }
          .fc-avatar img { width: 100%; height: 100%; object-fit: cover; display: block; border-radius: 50%; }

          /* ---------- ticks ---------- */
          .fc-tick { color: #8696a0; }
          .fc-tick.read { color: #53bdeb; }

          /* ---------- chat ---------- */
          .fc-chat { position: relative; display: flex; flex-direction: column; min-width: 0; min-height: 0; background: #efeae2; }
          .fc-chat-header { position: relative; height: 69px; flex: 0 0 69px; background: #f0f2f5; border-bottom: 1px solid #e3e8e6; display: flex; align-items: center; gap: 14px; padding: 0 16px; }
          .fc-back { display: none; border: 0; background: transparent; color: #54656f; cursor: pointer; padding: 0; align-items: center; }
          .fc-chat-person { display: flex; flex-direction: column; gap: 2px; flex: 1; min-width: 0; cursor: pointer; }
          .fc-chat-person strong { font-size: 16px; font-weight: 500; color: #111b21; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
          .fc-chat-person span { font-size: 13px; color: #667781; }
          .fc-chat-header-actions { display: flex; gap: 4px; }
          .fc-chat-header-actions button { width: 40px; height: 40px; border: 0; background: transparent; border-radius: 50%; color: #54656f; cursor: pointer; display: flex; align-items: center; justify-content: center; }
          .fc-chat-header-actions button:hover { background: #e4e8ea; }
          .fc-menu-shield { position: fixed; inset: 0; z-index: 20; }
          .fc-menu { position: absolute; z-index: 21; top: 58px; right: 14px; min-width: 200px; padding: 8px 0; background: white; border-radius: 4px; box-shadow: 0 2px 5px rgba(11, 20, 26, 0.26), 0 2px 10px rgba(11, 20, 26, 0.16); }
          .fc-menu button { display: block; width: 100%; padding: 11px 24px; border: 0; background: transparent; text-align: left; font-size: 14.5px; color: #3b4a54; cursor: pointer; }
          .fc-menu button:hover { background: #f5f6f6; }
          .fc-menu button.danger { color: #c25252; }

          .fc-chat-body { flex: 1; min-height: 0; overflow-y: auto; padding: 14px clamp(12px, 7%, 80px) 10px; background-color: #efeae2; background-image: radial-gradient(#d6cfc3 0.7px, transparent 0.7px), radial-gradient(#ddd7cc 0.7px, transparent 0.7px); background-size: 22px 22px; background-position: 0 0, 11px 11px; }
          .fc-date-pill { width: fit-content; margin: 0 auto 12px; padding: 5px 12px; border-radius: 7.5px; background: #fff; color: #54656f; font-size: 12.5px; box-shadow: 0 1px 0.5px rgba(11, 20, 26, 0.13); }
          .fc-encryption { display: flex; gap: 6px; align-items: flex-start; max-width: 460px; margin: 0 auto 14px; padding: 6px 12px 7px; border-radius: 7.5px; background: #ffeecd; color: #54656f; text-align: center; font-size: 12.5px; line-height: 1.4; box-shadow: 0 1px 0.5px rgba(11, 20, 26, 0.13); }
          .fc-encryption svg { margin-top: 3px; }
          .fc-message-row { display: flex; margin: 2px 0; animation: fc-pop 0.18s ease; }
          .fc-message-row.gap { margin-top: 10px; }
          .fc-message-row.outgoing { justify-content: flex-end; }
          .fc-message-row.incoming { justify-content: flex-start; }
          @keyframes fc-pop { from { opacity: 0; transform: translateY(6px) scale(0.98); } to { opacity: 1; transform: none; } }

          .fc-bubble { position: relative; max-width: min(75%, 520px); min-width: 72px; padding: 6px 7px 6px 9px; border-radius: 7.5px; box-shadow: 0 1px 0.5px rgba(11, 20, 26, 0.13); overflow-wrap: anywhere; }
          .fc-bubble::after { content: ""; display: table; clear: both; }
          .fc-bubble-out { background: #d9fdd3; }
          .fc-bubble-in { background: #fff; }
          .fc-bubble.tail.fc-bubble-out { border-top-right-radius: 0; }
          .fc-bubble.tail.fc-bubble-in { border-top-left-radius: 0; }
          .fc-bubble.tail::before { content: ""; position: absolute; top: 0; width: 8px; height: 13px; }
          .fc-bubble.tail.fc-bubble-out::before { right: -8px; background: #d9fdd3; clip-path: polygon(0 0, 100% 0, 0 100%); }
          .fc-bubble.tail.fc-bubble-in::before { left: -8px; background: #fff; clip-path: polygon(100% 0, 0 0, 100% 100%); }
          .fc-message-text { white-space: pre-wrap; font-size: 14.2px; line-height: 19px; color: #111b21; }
          .fc-meta { float: right; display: inline-flex; align-items: center; gap: 3px; margin: 7px 0 -4px 12px; height: 15px; color: #667781; font-size: 11px; line-height: 15px; white-space: nowrap; }
          .fc-bubble.photo { padding: 3px; }
          .fc-photo-wrap { position: relative; line-height: 0; }
          .fc-chat-image { display: block; max-width: 100%; max-height: 300px; object-fit: contain; border-radius: 6px; }
          .fc-image-missing { padding: 22px; color: #7a858c; font-size: 11px; line-height: 1.4; }
          .fc-meta.on-photo { position: absolute; right: 6px; bottom: 5px; float: none; margin: 0; padding: 1px 6px; border-radius: 10px; color: #fff; background: rgba(0, 0, 0, 0.35); }
          .fc-meta.on-photo .fc-tick { color: #fff; }
          .fc-meta.on-photo .fc-tick.read { color: #53bdeb; }
          .fc-msg-del { position: absolute; top: -8px; right: -8px; z-index: 2; width: 20px; height: 20px; border: 0; border-radius: 50%; background: #54656f; color: white; font-size: 13px; line-height: 1; cursor: pointer; opacity: 0; transition: opacity 0.15s; }
          .fc-bubble:hover .fc-msg-del { opacity: 1; }
          .fc-typing { display: flex; align-items: center; gap: 4px; min-width: 55px; padding: 13px; }
          .fc-typing i { width: 6px; height: 6px; border-radius: 50%; background: #9ba6a0; animation: fc-bounce 0.9s infinite alternate; }
          .fc-typing i:nth-child(2) { animation-delay: 0.2s; }
          .fc-typing i:nth-child(3) { animation-delay: 0.4s; }
          @keyframes fc-bounce { to { transform: translateY(-4px); opacity: 0.5; } }

          .fc-emoji-panel { display: flex; flex-wrap: wrap; gap: 2px; padding: 8px 12px; background: #f7f9f8; border-top: 1px solid #e4e8e5; }
          .fc-emoji-panel button { width: 36px; height: 36px; border: 0; border-radius: 8px; background: transparent; font-size: 20px; cursor: pointer; }
          .fc-emoji-panel button:hover { background: #e9eeec; }
          .fc-chat-composer { display: flex; align-items: center; gap: 6px; min-height: 62px; padding: 10px 16px; background: #f0f2f5; }
          .fc-attach, .fc-send { flex: 0 0 40px; width: 40px; height: 40px; border: 0; border-radius: 50%; cursor: pointer; display: flex; align-items: center; justify-content: center; }
          .fc-attach { background: transparent; color: #54656f; }
          .fc-attach:hover, .fc-attach.on { background: #e4e8ea; }
          .fc-send { background: #00a884; color: white; transition: 0.15s; }
          .fc-send:hover { background: #008069; }
          .fc-message-input { flex: 1; min-width: 0; height: 42px; border: 0; outline: none; border-radius: 8px; background: white; padding: 0 12px; margin: 0 4px; color: #111b21; font-size: 15px; }

          /* ---------- modals ---------- */
          .fc-modal-backdrop { position: fixed; z-index: 9999; inset: 0; display: flex; align-items: center; justify-content: center; padding: 18px; background: rgba(17, 30, 27, 0.55); backdrop-filter: blur(4px); overscroll-behavior: contain; }
          .fc-reply-modal, .fc-settings-modal { display: flex; flex-direction: column; overflow: hidden; background: #fff; border-radius: 16px; box-shadow: 0 25px 80px rgba(0, 0, 0, 0.22); animation: fc-pop 0.2s ease; }
          .fc-reply-modal { width: min(920px, 100%); height: min(86vh, 720px); height: min(86dvh, 720px); }
          .fc-settings-modal { width: min(460px, 100%); max-height: min(90vh, 820px); max-height: min(90dvh, 820px); }
          .fc-modal-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 15px; padding: 20px 24px; border-bottom: 1px solid var(--line); flex: 0 0 auto; }
          .fc-modal-header h3 { font-size: 20px; margin: 5px 0; letter-spacing: -0.4px; }
          .fc-modal-header p { margin: 0; color: var(--muted); font-size: 12px; line-height: 1.5; }
          .fc-close { width: 34px; height: 34px; flex-shrink: 0; border: 0; border-radius: 50%; background: #f1f4f3; color: #5c6863; cursor: pointer; display: flex; align-items: center; justify-content: center; }
          .fc-close:hover { background: #e5eae8; }

          .fc-modal-content { flex: 1 1 auto; min-height: 0; display: grid; grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr); overflow: hidden; }
          .fc-rule-form, .fc-saved-section { min-height: 0; min-width: 0; overflow-y: auto; overscroll-behavior: contain; }
          .fc-rule-form { padding: 22px 24px; border-right: 1px solid var(--line); }
          .fc-saved-section { padding: 22px 23px; background: #fbfcfb; }
          .fc-form-heading { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 17px; }
          .fc-form-heading strong, .fc-saved-title strong { font-size: 13px; }
          .fc-form-heading span { color: #8b9690; font-size: 9px; font-weight: 800; letter-spacing: 0.7px; }
          .fc-label { display: block; margin-bottom: 7px; color: #45534d; font-size: 11px; font-weight: 700; }
          .fc-mt { margin-top: 15px; }
          .fc-segment { display: flex; gap: 5px; padding: 4px; margin-bottom: 12px; border-radius: 9px; background: #f1f5f3; }
          .fc-segment button { flex: 1; min-height: 34px; padding: 5px; border: 0; border-radius: 7px; background: transparent; color: #68766f; font-size: 11px; font-weight: 700; cursor: pointer; }
          .fc-segment button.selected { background: white; color: #087e65; box-shadow: 0 1px 4px rgba(0, 0, 0, 0.1); }
          .fc-field { width: 100%; box-sizing: border-box; min-height: 42px; padding: 10px 12px; border: 1px solid #dfe6e2; border-radius: 8px; outline: none; color: #293831; background: white; font-size: 13px; }
          .fc-field:focus { border-color: #70ad98; box-shadow: 0 0 0 3px rgba(8, 126, 101, 0.08); }
          .fc-textarea { min-height: 85px; resize: vertical; }
          .fc-response-heading { margin-top: 23px; }
          .fc-hint { padding: 11px; border-radius: 8px; background: #f5f8f7; color: #69776f; font-size: 11px; line-height: 1.5; }
          .fc-upload-box { min-height: 155px; padding: 15px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; border: 1px dashed #b9c9c1; border-radius: 10px; background: #f8fbf9; text-align: center; }
          .fc-upload-icon { color: #07856b; }
          .fc-upload-box strong { font-size: 12px; }
          .fc-upload-box p { margin: 0; color: #87938c; font-size: 10px; }
          .fc-upload-preview img { display: block; max-width: 190px; max-height: 145px; object-fit: contain; border-radius: 7px; margin: 0 auto; }
          .fc-upload-preview button, .fc-link-danger { margin-top: 9px; border: 0; background: transparent; color: #c34e4e; font-size: 12px; cursor: pointer; }
          .fc-save-rule { width: 100%; margin-top: 18px; }
          .fc-cancel-edit { display: block; margin: 10px auto 0; border: 0; background: transparent; color: #64736b; font-size: 11px; cursor: pointer; }
          .fc-saved-title { display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; }
          .fc-saved-title p { margin: 4px 0 0; color: #8a958f; font-size: 10px; }
          .fc-count-badge { background: #e4f3ed; color: #087e65; font-weight: 800; }
          .fc-empty-rules { min-height: 190px; display: flex; align-items: center; justify-content: center; flex-direction: column; text-align: center; color: #8b9790; }
          .fc-empty-rules div { font-size: 27px; margin-bottom: 8px; }
          .fc-empty-rules strong { color: #4b5b52; font-size: 12px; }
          .fc-empty-rules p { max-width: 220px; font-size: 10px; line-height: 1.5; }
          .fc-rule-list { display: flex; flex-direction: column; gap: 10px; }
          .fc-rule-card { padding: 12px; border: 1px solid #e5ebe7; border-radius: 10px; background: white; }
          .fc-rule-pair { display: grid; grid-template-columns: 1fr 22px 1fr; align-items: center; gap: 7px; }
          .fc-rule-trigger, .fc-rule-response { min-width: 0; display: flex; flex-direction: column; gap: 6px; padding: 9px; border-radius: 7px; }
          .fc-rule-trigger { background: #f2f5f4; }
          .fc-rule-response { background: #e9f6ef; }
          .fc-rule-trigger small, .fc-rule-response small { color: #85928b; font-size: 8px; font-weight: 800; letter-spacing: 0.6px; }
          .fc-rule-trigger strong, .fc-rule-response strong { overflow-wrap: anywhere; font-size: 11px; line-height: 1.45; }
          .fc-rule-arrow { text-align: center; color: #8a9890; font-size: 17px; transform: rotate(-90deg); }
          .fc-rule-photo { display: flex; align-items: center; gap: 7px; min-width: 0; }
          .fc-rule-photo img { width: 35px; height: 35px; object-fit: cover; border-radius: 5px; }
          .fc-rule-actions { display: flex; justify-content: flex-end; gap: 12px; margin-top: 9px; }
          .fc-rule-actions button { border: 0; padding: 3px; background: transparent; color: #087e65; font-size: 10px; font-weight: 700; cursor: pointer; }
          .fc-rule-actions button.delete { color: #c25252; }
          .fc-random-note { display: flex; gap: 8px; margin-top: 15px; padding: 10px; border-radius: 8px; background: #f0f5f2; color: #6d7b73; font-size: 10px; line-height: 1.5; }
          .fc-random-note svg { color: #07856b; margin-top: 2px; }

          .fc-settings-body { flex: 1 1 auto; min-height: 0; padding: 20px 24px 24px; overflow-y: auto; overscroll-behavior: contain; }
          .fc-dp-block { display: flex; flex-direction: column; align-items: center; gap: 12px; margin-bottom: 22px; }
          .fc-dp-edit { position: relative; width: 104px; height: 104px; cursor: pointer; border-radius: 50%; }
          .fc-dp-edit .fc-avatar { box-shadow: 0 0 0 4px #fff, 0 0 0 5px #e3e9e6; transition: filter 0.15s; }
          .fc-dp-edit:hover .fc-avatar { filter: brightness(0.93); }
          .fc-dp-badge { position: absolute; right: 0; bottom: 2px; width: 34px; height: 34px; border-radius: 50%; background: #00a884; color: #fff; display: flex; align-items: center; justify-content: center; box-shadow: 0 0 0 3px #fff; }
          .fc-dp-actions { display: flex; flex-direction: column; align-items: center; gap: 2px; }
          .fc-toast { position: fixed; z-index: 10001; bottom: 24px; left: 50%; transform: translateX(-50%); max-width: calc(100% - 30px); padding: 11px 17px; border-radius: 9px; background: #1e3029; color: white; box-shadow: 0 8px 30px rgba(0, 0, 0, 0.2); font-size: 12px; }

          @media (max-width: 760px) {
            .fc-toolbar { align-items: flex-start; flex-direction: column; }
            .fc-toolbar-actions { width: 100%; }
            .fc-toolbar-actions .fc-btn { flex: 1; }
            .fc-workspace { grid-template-columns: 1fr; height: min(720px, 78vh); }
            .fc-workspace .fc-chat { display: none; }
            .fc-workspace.show-chat .fc-chat { display: flex; }
            .fc-workspace.show-chat .fc-chat-sidebar { display: none; }
            .fc-back { display: flex; }
            .fc-chat-body { padding: 12px 12px 8px; }
            .fc-bubble { max-width: 85%; }

            .fc-modal-backdrop { padding: 10px; }
            .fc-reply-modal { height: min(94vh, 100%); height: min(94dvh, 100%); }
            .fc-modal-content { display: block; overflow-y: auto; overscroll-behavior: contain; }
            .fc-rule-form, .fc-saved-section { overflow: visible; }
            .fc-rule-form { border-right: 0; border-bottom: 1px solid var(--line); padding: 18px; }
            .fc-saved-section { padding: 18px; }
            .fc-modal-header { padding: 16px 18px; }
          }
          @media (max-width: 420px) {
            .fc-toolbar h2 { font-size: 22px; }
            .fc-toolbar-actions { flex-direction: column; }
            .fc-toolbar-actions .fc-btn { width: 100%; }
            .fc-rule-pair { grid-template-columns: 1fr 16px 1fr; gap: 4px; }
            .fc-rule-trigger, .fc-rule-response { padding: 7px; }
          }
        `}</style>
      </div>
    </ToolShell>
  );
}