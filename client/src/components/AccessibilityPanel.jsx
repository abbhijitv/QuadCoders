import { useState } from "react";
import { API } from "../api";

const textSizes = [
  { id: "normal", label: "A" },
  { id: "large", label: "A+" },
  { id: "xlarge", label: "A++" }
];

const languages = [
  { code: "en", label: "English", speech: "en-US" },
  { code: "es", label: "Spanish", speech: "es-ES" },
  { code: "hi", label: "Hindi", speech: "hi-IN" },
  { code: "ta", label: "Tamil", speech: "ta-IN" },
  { code: "te", label: "Telugu", speech: "te-IN" },
  { code: "zh", label: "Mandarin", speech: "zh-CN" },
  { code: "fr", label: "French", speech: "fr-FR" },
  { code: "ar", label: "Arabic", speech: "ar-SA" }
];

export default function AccessibilityPanel({
  textSize,
  setTextSize,
  highContrast,
  setHighContrast,
  colorBlind,
  setColorBlind,
  className = ""
}) {
  const [open, setOpen] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [language, setLanguage] = useState("en");
  const [voiceStatus, setVoiceStatus] = useState("");
  const [audio, setAudio] = useState(null);

  function pageText() {
    const clone = document.body.cloneNode(true);
    clone.querySelector("#accessibility-panel")?.remove();
    clone.querySelector("[data-accessibility-trigger]")?.remove();
    return clone.innerText.replace(/\s+/g, " ").trim().slice(0, 3500);
  }

  function stopVoice() {
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
    }
    if (window.speechSynthesis.speaking) {
      window.speechSynthesis.cancel();
    }
    setSpeaking(false);
    setVoiceStatus("");
  }

  async function readWithElevenLabs(text) {
    setVoiceStatus(language === "en" ? "Generating ElevenLabs voice..." : "Dubbing with ElevenLabs...");
    const response = await fetch(`${API}/voice/elevenlabs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, language })
    });

    if (!response.ok) {
      let message = "ElevenLabs unavailable";
      try {
        const data = await response.json();
        message = data.error || message;
      } catch {
        // Audio endpoints can fail without JSON; browser voice will handle fallback.
      }
      throw new Error(message);
    }

    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const nextAudio = new Audio(url);
    nextAudio.onended = () => {
      URL.revokeObjectURL(url);
      setSpeaking(false);
      setVoiceStatus("");
    };
    nextAudio.onerror = () => {
      URL.revokeObjectURL(url);
      setSpeaking(false);
      setVoiceStatus("Audio playback failed");
    };
    setAudio(nextAudio);
    setSpeaking(true);
    setVoiceStatus("Playing ElevenLabs voice");
    await nextAudio.play();
  }

  async function handleReadPage() {
    if (speaking || window.speechSynthesis.speaking) {
      stopVoice();
      return;
    }

    const text = pageText();
    if (!text) return;

    try {
      await readWithElevenLabs(text);
    } catch (error) {
      setSpeaking(false);
      setVoiceStatus(error.message);
    }
  }

  function handleLanguageChange(event) {
    if (speaking || window.speechSynthesis.speaking) {
      stopVoice();
      setVoiceStatus(`Voice stopped. Click Read Page to continue in ${languages.find((item) => item.code === event.target.value)?.label || "the selected language"}.`);
    }
    setLanguage(event.target.value);
  }

  return (
    <div className={`relative z-[70] inline-block ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        className="rounded-lg border border-cyan-300/50 bg-cyan-500 px-4 py-2 text-sm font-bold text-slate-950 shadow-xl hover:bg-cyan-300"
        aria-expanded={open}
        aria-controls="accessibility-panel"
        data-accessibility-trigger
      >
        Accessibility
      </button>

      {open ? (
        <aside
          id="accessibility-panel"
          className="absolute right-0 mt-3 w-[min(92vw,390px)] rounded-lg border border-slate-700 bg-slate-950/95 p-3 shadow-2xl backdrop-blur"
          aria-label="Accessibility controls"
        >
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-semibold text-white">Accessibility</p>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
            >
              Close
            </button>
          </div>

        <button
          type="button"
          onClick={handleReadPage}
          className="mt-3 w-full rounded-lg bg-cyan-500 px-3 py-2 text-sm font-semibold text-slate-950"
          aria-pressed={speaking}
        >
          {speaking ? "Stop Voice" : "Read Page"}
        </button>

      <div className="mt-3 grid grid-cols-3 gap-2" aria-label="Text size">
        {textSizes.map((size) => (
          <button
            key={size.id}
            type="button"
            onClick={() => setTextSize(size.id)}
            className={`rounded-lg border px-3 py-2 text-sm font-semibold ${
              textSize === size.id
                ? "border-cyan-300 bg-cyan-500 text-slate-950"
                : "border-slate-700 bg-slate-900 text-slate-200"
            }`}
            aria-pressed={textSize === size.id}
          >
            {size.label}
          </button>
        ))}
      </div>

      <label className="mt-3 block text-xs font-semibold uppercase tracking-wide text-slate-400">
        Language
        <select
          value={language}
          onChange={handleLanguageChange}
          className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm normal-case text-white"
        >
          {languages.map((item) => (
            <option key={item.code} value={item.code}>
              {item.label}
            </option>
          ))}
        </select>
      </label>

      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="flex items-center justify-between gap-3 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-200">
          High Contrast
          <input
            type="checkbox"
            checked={highContrast}
            onChange={(event) => setHighContrast(event.target.checked)}
            className="h-5 w-5 accent-cyan-400"
          />
        </label>
        <label className="flex items-center justify-between gap-3 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-200">
          Color Blind
          <input
            type="checkbox"
            checked={colorBlind}
            onChange={(event) => setColorBlind(event.target.checked)}
            className="h-5 w-5 accent-cyan-400"
          />
        </label>
      </div>
      {voiceStatus ? (
        <p className="mt-2 text-xs text-slate-300" aria-live="polite">
          {voiceStatus}
        </p>
      ) : null}
        </aside>
      ) : null}
    </div>
  );
}
