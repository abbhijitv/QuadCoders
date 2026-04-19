import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import axios from "axios";
import * as navpro from "./services/navproService.js";
import {
  normalizeDriver,
  rankDrivers,
  buildSafetyAlerts,
  buildDispatcherAlerts
} from "./ai/engine.js";
import { rankDriversWithGroq } from "./ai/groq.js";
import { demoDrivers, demoDocs, demoSignalFor, demoTrips, isEmptyPayload } from "./demoData.js";
import { sendDriverMessage, sendProactiveAlerts } from "./services/notificationService.js";

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

async function optionalRows(promise) {
  try {
    return await promise;
  } catch {
    return [];
  }
}

function withFallbackRows(rows, fallbackRows) {
  return Array.isArray(rows) && rows.length ? rows : fallbackRows;
}

function hasAnyField(source, fields) {
  return fields.some((field) => source?.[field] !== undefined && source?.[field] !== null);
}

function numberValue(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function milesBetween(a, b) {
  const toRad = (value) => (value * Math.PI) / 180;
  const earthMiles = 3958.8;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;

  const miles = earthMiles * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  if (miles < 1) return Number(miles.toFixed(1));
  if (miles < 10) return Number(miles.toFixed(1));
  return Math.round(miles);
}

function withTripPickupDistance(drivers, trip) {
  const pickupLat = numberValue(trip?.pickupLat ?? trip?.pickup_latitude ?? trip?.origin_latitude);
  const pickupLng = numberValue(trip?.pickupLng ?? trip?.pickup_longitude ?? trip?.origin_longitude);

  if (pickupLat == null || pickupLng == null) return drivers;

  return drivers.map((driver) => {
    const lat = numberValue(driver.latitude);
    const lng = numberValue(driver.longitude);

    if (lat == null || lng == null) return driver;

    return {
      ...driver,
      milesFromPickup: milesBetween({ lat, lng }, { lat: pickupLat, lng: pickupLng })
    };
  });
}

async function getUnifiedDrivers() {
  let rawDrivers = [];
  try {
    rawDrivers = await navpro.queryDrivers();
  } catch {
    rawDrivers = [];
  }

  const sourceDrivers = withFallbackRows(rawDrivers, demoDrivers);

  const normalized = await Promise.all(
    sourceDrivers.map(async (driver, index) => {
      const fallback = demoSignalFor(index);
      let perf = null;
      try {
        const perfRows = await navpro.queryDriverPerformance(driver.driver_id);
        perf = perfRows[0] ?? null;
      } catch {
        perf = null;
      }

      let tracking = null;
      try {
        tracking = await navpro.queryTracking(driver.driver_id);
      } catch {
        tracking = null;
      }

      let hos = null;
      try {
        hos = await navpro.queryDriverHos(driver.driver_id);
      } catch {
        hos = null;
      }

      const hasPerf = hasAnyField(perf, ["hos_remaining_hours", "fatigue_risk", "safety_score", "fuel_efficiency_mpg"]);
      const hasTracking = hasAnyField(tracking, ["miles_from_pickup", "current_eta_delay_minutes", "route_deviation_miles"]);
      const hasHos = !hos?.__error && !isEmptyPayload(hos);
      const normalized = normalizeDriver(
        driver,
        hasPerf ? perf : fallback.perf,
        hasTracking ? tracking : fallback.tracking,
        hasHos ? hos : fallback.hos
      );

      return {
        ...normalized,
        signalSource: {
          performance: hasPerf ? "navpro" : "demo-fallback",
          tracking: hasTracking ? "navpro" : "demo-fallback",
          hos: hasHos ? "navpro" : "demo-fallback"
        }
      };
    })
  );

  return normalized;
}

app.get("/api/dashboard", async (_req, res) => {
  try {
    const [drivers, navproTrips, navproDocs] = await Promise.all([
      getUnifiedDrivers(),
      optionalRows(navpro.queryTrips()),
      optionalRows(navpro.queryDocuments())
    ]);

    const trips = withFallbackRows(navproTrips, demoTrips);
    const docs = withFallbackRows(navproDocs, demoDocs);
    const trip = trips[0] ?? null;
    const recommendations = trip ? rankDrivers(drivers, trip) : [];
    const dispatcherAlerts = buildDispatcherAlerts(drivers);
    const safetyAlerts = buildSafetyAlerts(drivers);

    res.json({
      drivers,
      trips,
      selectedTrip: trip,
      recommendations,
      dispatcherAlerts,
      safetyAlerts,
      docs,
      aiProvider: "local-baseline",
      aiModel: null,
      aiFallbackReason: null,
      dataStatus: {
        drivers: drivers.length ? "ready" : "empty",
        trips: navproTrips.length ? "navpro" : "demo-fallback",
        docs: navproDocs.length ? "navpro" : "demo-fallback"
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

app.post("/api/ai/recommend-driver", async (req, res) => {
  try {
    const { tripId, trip: requestedTrip } = req.body;
    const [drivers, navproTrips] = await Promise.all([
      getUnifiedDrivers(),
      optionalRows(navpro.queryTrips())
    ]);

    const trips = withFallbackRows(navproTrips, demoTrips);
    const trip =
      requestedTrip ||
      trips.find((t) => String(t.trip_id) === String(tripId)) ||
      trips[0];
    if (!trip) {
      return res.status(404).json({ success: false, error: "No trip found" });
    }

    const driversForTrip = withTripPickupDistance(drivers, trip);
    const aiResult = await rankDriversWithGroq(driversForTrip, trip);
    const ranked = aiResult.ranked;
    res.json({
      success: true,
      trip,
      best: ranked[0] ?? null,
      ranked,
      aiProvider: aiResult.provider,
      aiModel: aiResult.model ?? null,
      aiFallbackReason: aiResult.reason ?? null
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.get("/api/ai/dispatcher-summary", async (_req, res) => {
  try {
    const [drivers, navproTrips] = await Promise.all([
      getUnifiedDrivers(),
      optionalRows(navpro.queryTrips())
    ]);

    const trips = withFallbackRows(navproTrips, demoTrips);
    const trip = trips[0] ?? null;
    const aiResult = trip ? await rankDriversWithGroq(drivers, trip) : null;
    const ranked = aiResult?.ranked ?? [];
    const alerts = buildDispatcherAlerts(drivers);

    res.json({
      success: true,
      trip,
      bestDriver: ranked[0] ?? null,
      ranked,
      alerts,
      aiProvider: aiResult?.provider ?? "none",
      aiModel: aiResult?.model ?? null,
      aiFallbackReason: aiResult?.reason ?? null,
      estimatedSavings: ranked[0] ? 320 : 0
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post("/api/alerts/proactive", async (req, res) => {
  try {
    const [drivers, navproTrips] = await Promise.all([
      getUnifiedDrivers(),
      optionalRows(navpro.queryTrips())
    ]);

    const trips = withFallbackRows(navproTrips, demoTrips);
    const trip = trips[0] ?? null;
    const alerts = [
      ...buildDispatcherAlerts(drivers),
      ...buildSafetyAlerts(drivers)
    ];

    const filteredAlerts = req.body?.driverId
      ? alerts.filter((alert) => String(alert.driverId) === String(req.body.driverId))
      : alerts;

    const notifications = await sendProactiveAlerts(filteredAlerts, drivers, trip);

    res.json({
      success: true,
      alerts: filteredAlerts,
      notifications
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post("/api/alerts/driver-message", async (req, res) => {
  try {
    const { driverId, message } = req.body || {};
    const [drivers, navproTrips] = await Promise.all([
      getUnifiedDrivers(),
      optionalRows(navpro.queryTrips())
    ]);

    const driver = driverId
      ? drivers.find((item) => String(item.id) === String(driverId)) ?? null
      : drivers[0] ?? null;

    if (!driver) {
      return res.status(404).json({
        success: false,
        error: driverId
          ? "Requested driver was not available from NavPro in this request"
          : "No driver found"
      });
    }

    const trips = withFallbackRows(navproTrips, demoTrips);
    const trip = trips[0] ?? null;
    const notification = await sendDriverMessage(driver, trip, message);

    res.json({
      success: true,
      driver,
      notification
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.get("/api/ai/safety-summary", async (_req, res) => {
  try {
    const drivers = await getUnifiedDrivers();
    const alerts = buildSafetyAlerts(drivers);

    res.json({
      success: true,
      riskyDrivers: drivers.filter(
        (d) => d.fatigueRisk >= 0.7 || (d.hosRemaining != null && d.hosRemaining < 2)
      ),
      alerts
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.get("/api/ai/driver-view/:driverId", async (req, res) => {
  try {
    const drivers = await getUnifiedDrivers();
    const driver = drivers.find((d) => String(d.id) === String(req.params.driverId));

    if (!driver) {
      return res.status(404).json({ success: false, error: "Driver not found" });
    }

    res.json({
      success: true,
      driver,
      alerts: [
        ...(driver.fatigueRisk >= 0.7
          ? [{ type: "fatigue", message: "High fatigue risk detected" }]
          : []),
        ...(driver.hosRemaining != null && driver.hosRemaining < 2
          ? [{ type: "hos", message: "You are nearing HOS limit" }]
          : [])
      ]
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

const languageLabels = {
  en: "English",
  es: "Spanish",
  hi: "Hindi",
  ta: "Tamil",
  te: "Telugu",
  zh: "Mandarin Chinese",
  fr: "French",
  ar: "Arabic"
};

const elevenLabsAudioCache = new Map();
const elevenLabsDubCache = new Map();

function elevenLabsError(error) {
  const raw = error.response?.data;
  if (Buffer.isBuffer(raw)) {
    const text = raw.toString("utf8");
    try {
      const parsed = JSON.parse(text);
      return parsed?.detail?.message || parsed?.message || text;
    } catch {
      return text;
    }
  }
  try {
    const parsed = JSON.parse(error.message);
    return parsed?.detail?.message || parsed?.message || error.message;
  } catch {
    // Non-JSON error messages are handled below.
  }
  return (
    raw?.message ||
    raw?.detail?.message ||
    raw?.error?.message ||
    error.message ||
    "ElevenLabs voice generation failed"
  );
}

function elevenLabsHeaders(apiKey) {
  return {
    "xi-api-key": apiKey
  };
}

async function generateElevenLabsSpeech(text) {
  const apiKey = process.env.ELEVENLABS_API_KEY;
  const voiceId = process.env.ELEVENLABS_VOICE_ID || "JBFqnCBsd6RMkjVDRZzb";
  const modelId = process.env.ELEVENLABS_MODEL_ID || "eleven_multilingual_v2";
  const outputFormat = process.env.ELEVENLABS_OUTPUT_FORMAT || "mp3_44100_128";

  const response = await axios.post(
    `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`,
    {
      text,
      model_id: modelId,
      voice_settings: {
        stability: 0.55,
        similarity_boost: 0.75,
        style: 0.15,
        use_speaker_boost: true
      }
    },
    {
      params: { output_format: outputFormat },
      headers: {
        ...elevenLabsHeaders(apiKey),
        "Content-Type": "application/json",
        Accept: "audio/mpeg"
      },
      responseType: "arraybuffer",
      timeout: Number(process.env.ELEVENLABS_TIMEOUT_MS || 20000)
    }
  );

  return {
    data: Buffer.from(response.data),
    contentType: response.headers["content-type"] || "audio/mpeg"
  };
}

async function createElevenLabsDub(sourceAudio, language) {
  const apiKey = process.env.ELEVENLABS_API_KEY;
  const form = new FormData();
  form.append("file", new Blob([sourceAudio], { type: "audio/mpeg" }), "fleetpulse-read-page.mp3");
  form.append("name", `FleetPulse ${languageLabels[language] || language} accessibility read`);
  form.append("source_lang", "en");
  form.append("target_lang", language);
  form.append("num_speakers", "1");
  form.append("watermark", "false");
  form.append("drop_background_audio", "true");

  const response = await fetch("https://api.elevenlabs.io/v1/dubbing", {
    method: "POST",
    headers: elevenLabsHeaders(apiKey),
    body: form
  });

  if (!response.ok) {
    const raw = await response.text();
    try {
      const parsed = JSON.parse(raw);
      throw new Error(parsed?.detail?.message || parsed?.message || raw);
    } catch (error) {
      if (error instanceof SyntaxError) throw new Error(raw);
      throw error;
    }
  }

  return response.json();
}

async function waitForElevenLabsDub(dubbingId, language) {
  const apiKey = process.env.ELEVENLABS_API_KEY;
  const maxAttempts = Number(process.env.ELEVENLABS_DUBBING_POLLS || 12);
  const pollDelayMs = Number(process.env.ELEVENLABS_DUBBING_POLL_MS || 3000);

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const response = await axios.get(`https://api.elevenlabs.io/v1/dubbing/${dubbingId}`, {
      headers: elevenLabsHeaders(apiKey),
      timeout: Number(process.env.ELEVENLABS_TIMEOUT_MS || 20000)
    });

    if (response.data?.status === "dubbed") {
      const audio = await axios.get(
        `https://api.elevenlabs.io/v1/dubbing/${dubbingId}/audio/${language}`,
        {
          headers: elevenLabsHeaders(apiKey),
          responseType: "arraybuffer",
          timeout: Number(process.env.ELEVENLABS_TIMEOUT_MS || 20000)
        }
      );

      return {
        data: Buffer.from(audio.data),
        contentType: audio.headers["content-type"] || "audio/mpeg"
      };
    }

    if (response.data?.status === "failed") {
      throw new Error(response.data?.error || "ElevenLabs dubbing failed");
    }

    await new Promise((resolve) => setTimeout(resolve, pollDelayMs));
  }

  const error = new Error("ElevenLabs dubbing is still processing. Click Read Page again in a few seconds.");
  error.status = 202;
  throw error;
}

app.post("/api/voice/elevenlabs", async (req, res) => {
  try {
    const apiKey = process.env.ELEVENLABS_API_KEY;
    if (!apiKey) {
      return res.status(503).json({
        success: false,
        error: "Missing ELEVENLABS_API_KEY"
      });
    }

    const language = String(req.body?.language || "en");
    const textLimit = language === "en" ? 3500 : 900;
    const text = String(req.body?.text || "").replace(/\s+/g, " ").trim().slice(0, textLimit);
    if (!text) {
      return res.status(400).json({ success: false, error: "Text is required" });
    }

    const cacheKey = `${language}:${text}`;
    if (elevenLabsAudioCache.has(cacheKey)) {
      const cached = elevenLabsAudioCache.get(cacheKey);
      res.setHeader("Content-Type", cached.contentType);
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-FleetPulse-Voice-Provider", cached.provider);
      return res.send(cached.data);
    }

    const sourceAudio = await generateElevenLabsSpeech(text);
    let audio = { ...sourceAudio, provider: "elevenlabs-tts" };

    if (language !== "en") {
      let dub = elevenLabsDubCache.get(cacheKey);
      if (!dub) {
        dub = await createElevenLabsDub(sourceAudio.data, language);
        elevenLabsDubCache.set(cacheKey, dub);
      }

      audio = {
        ...(await waitForElevenLabsDub(dub.dubbing_id, language)),
        provider: "elevenlabs-dubbing"
      };
    }

    elevenLabsAudioCache.set(cacheKey, audio);
    if (elevenLabsAudioCache.size > 12) {
      elevenLabsAudioCache.delete(elevenLabsAudioCache.keys().next().value);
    }

    res.setHeader("Content-Type", audio.contentType);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-FleetPulse-Voice-Provider", audio.provider);
    res.send(audio.data);
  } catch (error) {
    res.status(error.status || error.response?.status || 500).json({
      success: false,
      error: elevenLabsError(error)
    });
  }
});

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => {
  console.log(`Pure NavPro API server running on http://localhost:${PORT}`);
});
