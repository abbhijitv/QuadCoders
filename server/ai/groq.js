import axios from "axios";
import dotenv from "dotenv";
import { rankDrivers } from "./engine.js";

dotenv.config();

const GROQ_API_BASE = process.env.GROQ_API_BASE || "https://api.groq.com/openai/v1";
const DEFAULT_GROQ_MODELS = ["llama-3.3-70b-versatile"];
const GROQ_TIMEOUT_MS = Number(process.env.GROQ_TIMEOUT_MS || 35000);

function modelCandidates() {
  const configured = (process.env.GROQ_MODEL || "")
    .split(",")
    .map((model) => model.trim())
    .filter(Boolean);

  return [...new Set([...configured, ...DEFAULT_GROQ_MODELS])];
}

function compactDriver(driver) {
  return {
    id: driver.id,
    name: driver.name,
    workStatus: driver.workStatus,
    hosRemaining: driver.hosRemaining,
    hosDisplay: driver.hos?.driveRemaining ?? null,
    milesFromPickup: driver.milesFromPickup,
    fuelEfficiency: driver.fuelEfficiency,
    safetyScore: driver.safetyScore,
    etaDelayMinutes: driver.etaDelayMinutes,
    routeDeviationMiles: driver.routeDeviationMiles,
    fatigueRisk: driver.fatigueRisk,
    location: driver.location
  };
}

function compactTrip(trip) {
  return {
    id: trip?.trip_id ?? trip?.id ?? trip?.load_id ?? null,
    pickup: trip?.pickup ?? trip?.origin ?? trip?.pickup_location ?? trip?.start_location ?? null,
    dropoff: trip?.dropoff ?? trip?.destination ?? trip?.delivery_location ?? trip?.end_location ?? null,
    miles: trip?.miles ?? trip?.distance ?? null,
    revenue: trip?.revenue ?? null,
    pickupWindow: trip?.pickupWindow ?? trip?.pickup_time ?? trip?.pickup_at ?? null,
    deliveryWindow: trip?.deliveryWindow ?? trip?.delivery_time ?? trip?.delivery_at ?? null,
    route: trip?.route ?? trip?.route_name ?? null
  };
}

function extractText(data) {
  return data?.choices?.[0]?.message?.content?.trim() || "";
}

function parseJson(text) {
  if (!text) return null;

  try {
    return JSON.parse(text);
  } catch {
    const match = text.match(/\{[\s\S]*\}/);
    return match ? JSON.parse(match[0]) : null;
  }
}

function displayScore(aiScore, localScore) {
  const ai = Number(aiScore);
  if (Number.isFinite(ai) && ai > 0) return Number(ai.toFixed(2));

  const local = Number(localScore);
  if (Number.isFinite(local) && local > 0) return Number(local.toFixed(2));

  return 1;
}

function validateGroqRankings(groqPayload, drivers, localRanked) {
  const driverIds = new Set(drivers.map((driver) => String(driver.id)));
  const localById = new Map(localRanked.map((item) => [String(item.driverId), item]));
  const seen = new Set();

  const ranked = Array.isArray(groqPayload?.ranked)
    ? groqPayload.ranked
        .filter((item) => driverIds.has(String(item.driverId)) && !seen.has(String(item.driverId)))
        .map((item) => {
          seen.add(String(item.driverId));
          const local = localById.get(String(item.driverId));
          return {
            driverId: local?.driverId ?? item.driverId,
            driverName: local?.driverName ?? item.driverName ?? "N/A",
            score: local?.eligible === false
              ? displayScore(local.score, 1)
              : displayScore(item.score, local?.score),
            eligible: local?.eligible ?? true,
            eligibilityReasons: local?.eligibilityReasons ?? [],
            explanation: local?.eligible === false
              ? local.explanation
              : Array.isArray(item.explanation) && item.explanation.length
                ? item.explanation.slice(0, 6).map(String)
                : local?.explanation ?? [],
            estimatedCostPerMile: local?.estimatedCostPerMile ?? null,
            aiProvider: "groq"
          };
        })
    : [];

  for (const local of localRanked) {
    if (!seen.has(String(local.driverId))) {
      ranked.push({ ...local, aiProvider: "local-fallback" });
    }
  }

  return ranked.sort((a, b) => {
    if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
    return b.score - a.score;
  });
}

export async function rankDriversWithGroq(drivers, trip) {
  const localRanked = rankDrivers(drivers, trip);

  if (!process.env.GROQ_API_KEY) {
    return {
      provider: "local-fallback",
      reason: "Missing GROQ_API_KEY",
      ranked: localRanked.map((item) => ({ ...item, aiProvider: "local-fallback" }))
    };
  }

  const prompt = JSON.stringify({
    task: "Rank best driver for this load. Return strict JSON only.",
    scoringPriorities: [
      "HOS enough to complete safely",
      "short pickup distance and low deadhead",
      "high safety score and low fatigue risk",
      "low ETA delay and route deviation",
      "better fuel efficiency when comparable"
    ],
    rules: [
      "Do not invent missing values",
      "If null, treat as uncertain in explanation",
      "Use only driverId values from input",
      "Never recommend a driver with fatigueRisk >= 0.7",
      "Never recommend a driver whose HOS is below the load requirement",
      "Score 0 to 100"
    ],
    outputShape: {
      bestDriverId: "driver id",
      ranked: [
        {
          driverId: "driver id",
          driverName: "name",
          score: 0,
          explanation: ["short reason", "short reason"]
        }
      ]
    },
    trip: compactTrip(trip),
    drivers: drivers.map(compactDriver),
    baselineRanking: localRanked.map((item) => ({
      driverId: item.driverId,
      driverName: item.driverName,
      score: item.score
    }))
  });

  let lastError = null;

  for (const model of modelCandidates()) {
    try {
      const { data } = await axios.post(
        `${GROQ_API_BASE}/chat/completions`,
        {
          model,
          messages: [
            {
              role: "system",
              content: "You are a freight dispatch optimization engine. Return valid JSON only."
            },
            {
              role: "user",
              content: prompt
            }
          ],
          temperature: 0.15,
          max_tokens: 900,
          response_format: { type: "json_object" }
        },
        {
          headers: {
            Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
            "Content-Type": "application/json"
          },
          timeout: GROQ_TIMEOUT_MS
        }
      );

      const payload = parseJson(extractText(data));
      const ranked = validateGroqRankings(payload, drivers, localRanked);

      return {
        provider: "groq",
        model,
        ranked
      };
    } catch (error) {
      lastError = error;
      const status = error.response?.status;
      const timedOut = error.code === "ECONNABORTED";
      if (![400, 404].includes(status) && !timedOut) break;
    }
  }

  if (lastError) {
    console.error("[Groq] driver recommendation failed", {
      status: lastError.response?.status,
      data: lastError.response?.data,
      message: lastError.message
    });
  }

  return {
    provider: "local-fallback",
    reason:
      lastError?.response?.data?.error?.message ||
      lastError?.message ||
      "Groq request failed",
    ranked: localRanked.map((item) => ({ ...item, aiProvider: "local-fallback" }))
  };
}
