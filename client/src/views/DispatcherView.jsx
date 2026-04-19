import { useState } from "react";
import { recommendDriver, sendDriverMessage } from "../api";
import StatCard from "../components/StatCard";
import DriverCard from "../components/DriverCard";
import AlertCard from "../components/AlertCard";
import FleetMap from "../components/FleetMap";

function tripValue(trip, keys, fallback = "-") {
  for (const key of keys) {
    if (trip?.[key] != null && trip[key] !== "") return trip[key];
  }
  return fallback;
}

function tripLabel(trip) {
  if (!trip) return "No trip";
  const pickup = tripValue(trip, ["pickup", "origin", "pickup_location", "start_location"]);
  const dropoff = tripValue(trip, ["dropoff", "destination", "delivery_location", "end_location"]);
  if (pickup === "-" && dropoff === "-") return "No trip";
  return `${shortAddress(pickup)} → ${shortAddress(dropoff)}`;
}

function formatMoney(value) {
  const number = Number(value);
  return Number.isFinite(number) ? `$${number.toLocaleString()}` : "N/A";
}

function shortAddress(value) {
  const parts = String(value || "N/A")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);

  if (parts.length <= 3) return parts.join(", ") || "N/A";
  return `${parts.slice(0, 3).join(", ")}...`;
}

function nextActionFor(phase, recommendation, docsComplete) {
  if (phase === "new") return "Build a route from pickup and dropoff";
  if (phase === "route_ready") return "Compare eligible drivers";
  if (phase === "recommended" && recommendation) return `Assign ${recommendation.driverName}`;
  if (phase === "assigned") return "Driver starts route";
  if (phase === "in_transit") return "Run safety scan";
  if (phase === "risk") return "Apply safety plan";
  if (phase === "fixed") return "Complete delivery and open billing";
  if (phase === "delivered" && !docsComplete) return "Collect BOL, POD, fuel receipts, and rate confirmation";
  if (phase === "delivered") return "Reconcile invoice";
  return "Monitor load";
}

const addressBook = [
  { address: "920 S Terrace Rd, Tempe, AZ", lat: 33.4195, lng: -111.9346 },
  { address: "1050 S Terrace Rd, Tempe, AZ", lat: 33.4178, lng: -111.9347 },
  { address: "5929 W Blue Sky Dr, Phoenix, AZ", lat: 33.7369, lng: -112.1876 },
  { address: "Arizona State University, Tempe, AZ", lat: 33.4242, lng: -111.9281 },
  { address: "Chandler Fashion Center, Chandler, AZ", lat: 33.3016, lng: -111.8987 },
  { address: "Buckeye, AZ", lat: 33.3703, lng: -112.5838 },
  { address: "Phoenix Sky Harbor, Phoenix, AZ", lat: 33.4352, lng: -112.0101 },
  { address: "Downtown Phoenix, AZ", lat: 33.4484, lng: -112.074 },
  { address: "Tucson, AZ", lat: 32.2226, lng: -110.9747 },
  { address: "Ontario Distribution Center, Ontario, CA", lat: 34.0633, lng: -117.6509 },
  { address: "Los Angeles, CA", lat: 34.0522, lng: -118.2437 },
  { address: "Las Vegas, NV", lat: 36.1716, lng: -115.1391 }
];

function normalizeText(value) {
  return String(value || "").trim().toLowerCase();
}

function compactAddress(value) {
  return normalizeText(value).replace(/[^a-z0-9]/g, "");
}

function geocodeAddress(value) {
  const query = normalizeText(value);
  if (!query) return null;
  const compactQuery = compactAddress(query);

  const match =
    addressBook.find((place) => normalizeText(place.address) === query) ||
    addressBook.find((place) => compactAddress(place.address).includes(compactQuery)) ||
    addressBook.find((place) => compactQuery.includes(compactAddress(place.address))) ||
    addressBook.find((place) => normalizeText(place.address).includes(query)) ||
    addressBook.find((place) => query.includes(normalizeText(place.address)));

  if (match) return match;

  if (query.includes("terrace") && query.includes("tempe")) {
    return { address: "1050 S Terrace Rd, Tempe, AZ", lat: 33.4178, lng: -111.9347 };
  }

  if (query.includes("blue sky")) {
    return { address: "5929 W Blue Sky Dr, Phoenix, AZ", lat: 33.7369, lng: -112.1876 };
  }

  return null;
}

async function geocodeWorldAddress(value) {
  const local = geocodeAddress(value);
  if (local) return local;

  const query = String(value || "").trim();
  if (!query) return null;

  try {
    const response = await fetch(
      `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`
    );
    if (!response.ok) return null;

    const rows = await response.json();
    const best = rows?.[0];
    if (!best) return null;

    const lat = Number(best.lat);
    const lng = Number(best.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

    return {
      address: best.display_name || query,
      lat,
      lng
    };
  } catch {
    return null;
  }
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

function requiredHosHours(trip) {
  const miles = Number(trip?.miles ?? trip?.distance);
  if (!Number.isFinite(miles) || miles <= 0) return 2;
  return Math.min(11, Math.max(2, miles / 50 + 1));
}

function withPickupDistance(drivers, pickup) {
  if (!pickup) return drivers;

  return drivers.map((driver) => {
    const lat = Number(driver.latitude);
    const lng = Number(driver.longitude);
    const milesFromPickup =
      Number.isFinite(lat) && Number.isFinite(lng)
        ? milesBetween({ lat, lng }, pickup)
        : driver.milesFromPickup;

    return {
      ...driver,
      milesFromPickup
    };
  });
}

function buildLocalRankings(drivers, pickup = null, activeTrip = null) {
  const driversWithDistance = withPickupDistance(drivers, pickup);
  return drivers
    .map((driver) => driversWithDistance.find((item) => String(item.id) === String(driver.id)) || driver)
    .map((driver) => {
      const requiredHos = requiredHosHours(activeTrip || {});
      const eligibilityReasons = [];

      if (driver.fatigueRisk != null && driver.fatigueRisk >= 0.7) {
        eligibilityReasons.push("High fatigue risk");
      }

      if (driver.hosRemaining != null && driver.hosRemaining < requiredHos) {
        eligibilityReasons.push(`Needs ${requiredHos.toFixed(1)} hrs HOS for this load`);
      }

      const hosScore =
        driver.hosRemaining != null ? Math.min(driver.hosRemaining / 8, 1) * 30 : 0;
      const proximityScore = Math.max(0, 1 - (driver.milesFromPickup || 0) / 100) * 25;
      const fuelScore = Math.min((driver.fuelEfficiency || 0) / 10, 1) * 15;
      const safetyScore = ((driver.safetyScore || 80) / 100) * 20;
      const fatiguePenalty = (driver.fatigueRisk || 0) * 10;
      const delayPenalty = Math.min((driver.etaDelayMinutes || 0) / 60, 1) * 10;
      const rawScore = hosScore + proximityScore + fuelScore + safetyScore - fatiguePenalty - delayPenalty;
      const score = eligibilityReasons.length ? Math.min(69, rawScore * 0.65) : rawScore;

      return {
        driverId: driver.id,
        driverName: driver.name,
        score: Math.max(1, Math.round(score)),
        eligible: eligibilityReasons.length === 0,
        eligibilityReasons,
        estimatedCostPerMile: Number((2.05 + (driver.milesFromPickup || 0) * 0.01).toFixed(2)),
        explanation: [
          ...eligibilityReasons.map((reason) => `Not eligible: ${reason}`),
          `${driver.hos?.driveRemaining || `${driver.hosRemaining ?? "Unknown"} hrs`} HOS left`,
          `${driver.milesFromPickup} miles from pickup`,
          `${driver.fuelEfficiency} mpg efficiency`,
          `Safety score ${driver.safetyScore}`,
          `Fatigue risk ${Math.round((driver.fatigueRisk || 0) * 100)}%`
        ]
      };
    })
    .sort((a, b) => {
      if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
      return b.score - a.score;
    });
}

function buildLocalRecommendation(drivers, pickup = null, activeTrip = null) {
  const ranked = buildLocalRankings(drivers, pickup, activeTrip);
  return ranked[0] || null;
}

function flattenNotificationDeliveries(result) {
  const notifications = result?.notifications || (result?.notification ? [result.notification] : []);

  return notifications.flatMap((notification) => {
    if (notification.delivery) {
      return notification.delivery.map((delivery) => ({
        driverName: notification.driverName,
        contact: notification.contact,
        ...delivery
      }));
    }

    return [
      {
        channel: "alert",
        status: notification.status || "skipped",
        reason: notification.reason,
        driverName: notification.driverName || "N/A"
      }
    ];
  });
}

export default function DispatcherView({
  dashboard,
  phase,
  setPhase,
  recommendation,
  setRecommendation,
  selectedTrip,
  setSelectedTrip,
  assignedDriverId,
  setAssignedDriverId,
  uploadedDocs,
  setUploadedDocs,
  billingStatus,
  setBillingStatus,
  setCurrentView
}) {
  const baseTrip = dashboard.selectedTrip || dashboard.trips?.[0] || null;
  const trip = selectedTrip || (phase === "new" ? null : baseTrip);
  const [pickupAddress, setPickupAddress] = useState("");
  const [dropoffAddress, setDropoffAddress] = useState("");
  const [routeError, setRouteError] = useState("");
  const [buildingRoute, setBuildingRoute] = useState(false);
  const [pickupPoint, setPickupPoint] = useState(null);
  const compareDrivers =
    pickupPoint && phase === "route_ready"
      ? withPickupDistance(dashboard.drivers, pickupPoint)
      : dashboard.drivers;
  const driversWithPickupDistance = pickupPoint
    ? compareDrivers.filter((driver) => driver.milesFromPickup != null)
    : [];
  const assignedDriver =
    dashboard.drivers.find((driver) => String(driver.id) === String(assignedDriverId)) || null;
  const recommendedDriver =
    dashboard.drivers.find((driver) => String(driver.id) === String(recommendation?.driverId)) || null;
  const displayDriver = assignedDriver || recommendedDriver;
  const riskActive = phase === "risk";
  const fixed = phase === "fixed" || phase === "delivered";
  const delivered = phase === "delivered";
  const ranked = recommendation?.ranked || dashboard.recommendations || [];
  const documentIssues = (dashboard.docs || []).filter((doc) =>
    ["missing", "pending", "rejected"].includes(String(doc.status || "").toLowerCase())
  );
  const docItems = [
    ["bol", "BOL"],
    ["pod", "POD"],
    ["fuelReceipts", "Fuel Receipts"],
    ["rateConfirmation", "Rate Confirmation"]
  ];
  const completedDocCount = docItems.filter(([key]) => uploadedDocs?.[key]).length;
  const docsComplete = completedDocCount === docItems.length;
  const docTotal = docItems.length;
  const [alertSendResult, setAlertSendResult] = useState(null);
  const [sendingDriverMessage, setSendingDriverMessage] = useState(false);
  const deliveryRows = flattenNotificationDeliveries(alertSendResult);

  async function handleRecommend() {
    try {
      const hasDispatcherAddedDriver = compareDrivers.some((driver) =>
        String(driver.id).startsWith("local-driver-")
      );

      if (baseTrip?.trip_id && !hasDispatcherAddedDriver) {
        const data = await recommendDriver(baseTrip.trip_id, trip);
        const best = data.best || data.ranked?.[0] || null;
        setRecommendation(
          best
            ? {
                ...best,
                ranked: data.ranked || [],
                aiProvider: data.aiProvider || best.aiProvider,
                aiModel: data.aiModel || null,
                aiFallbackReason: data.aiFallbackReason || null
              }
            : null
        );
      } else {
        const ranked = buildLocalRankings(compareDrivers, pickupPoint, trip);
        const best = ranked[0] || null;
        setRecommendation(best ? { ...best, ranked } : null);
      }
    } catch {
      const ranked = buildLocalRankings(compareDrivers, pickupPoint, trip);
      const best = ranked[0] || null;
      setRecommendation(best ? { ...best, ranked } : null);
    }
    setPhase("recommended");
  }

  async function handleBuildRoute() {
    setBuildingRoute(true);
    setRouteError("");

    let pickup = null;
    let dropoff = null;

    try {
      pickup = await geocodeWorldAddress(pickupAddress);
      dropoff = await geocodeWorldAddress(dropoffAddress);
    } catch {
      pickup = null;
      dropoff = null;
    }

    if (!pickup || !dropoff) {
      setRouteError("Enter a valid pickup and drop address.");
      setBuildingRoute(false);
      return;
    }

    if (normalizeText(pickup.address) === normalizeText(dropoff.address)) {
      setRouteError("Pickup and drop cannot be the same address.");
      setBuildingRoute(false);
      return;
    }

    const miles = milesBetween(pickup, dropoff);
    const nextTrip = {
      ...(baseTrip || {}),
      trip_id: baseTrip?.trip_id || "FP-CUSTOM-LOAD",
      load_id: baseTrip?.load_id || "CUSTOM-LOAD",
      pickup: pickup.address,
      origin: pickup.address,
      dropoff: dropoff.address,
      destination: dropoff.address,
      pickupLat: pickup.lat,
      pickupLng: pickup.lng,
      dropoffLat: dropoff.lat,
      dropoffLng: dropoff.lng,
      miles,
      distance: miles,
      revenue: Math.max(900, Math.round(miles * 5.5)),
      route: `${pickup.address} to ${dropoff.address}`
    };

    setRouteError("");
    setPickupPoint(pickup);
    setSelectedTrip(nextTrip);
    setRecommendation(null);
    setAssignedDriverId(null);
    setPhase("route_ready");
    setBuildingRoute(false);
  }

  function handleAssign() {
    if (!recommendation) return;
    setAssignedDriverId(recommendation.driverId);
    setUploadedDocs({});
    setBillingStatus("assigned");
    setPhase("assigned");
    setCurrentView("driver");
  }

  function handleCompleteDelivery() {
    setPhase("delivered");
    setBillingStatus((current) => (current === "reconciled" ? current : "awaiting_docs"));
  }

  function handleReconcileInvoice() {
    if (!docsComplete) return;
    setBillingStatus("reconciled");
  }

  async function handleSendDriverMessage() {
    const targetDriver = displayDriver || dashboard.drivers[0];
    if (!targetDriver) return;

    setSendingDriverMessage(true);
    try {
      const result = await sendDriverMessage(
        targetDriver.id,
        `FleetPulse AI alert for ${targetDriver.name}: your dispatcher has assigned or reviewed a load. Please check your driver app for details.`
      );
      setAlertSendResult(result);
    } catch (error) {
      setAlertSendResult({ success: false, error: error.message || "Failed to send driver message" });
    } finally {
      setSendingDriverMessage(false);
    }
  }

  return (
    <div className="mt-6 space-y-6">
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="grid grid-cols-1 lg:grid-cols-[1.4fr_1fr_1fr]">
          <div className="border-b border-slate-200 p-5 lg:border-b-0 lg:border-r">
            <p className="text-sm font-semibold text-indigo-600">AI Copilot Briefing</p>
            <h2 className="mt-2 text-2xl font-semibold text-slate-900">
              {nextActionFor(phase, recommendation, docsComplete)}
            </h2>
            <p className="mt-2 text-sm text-slate-500">
              The system is connecting driver readiness, safety, delivery documents, and dispatcher billing into one handoff.
            </p>
          </div>
          <div className="border-b border-slate-200 p-5 lg:border-b-0 lg:border-r">
            <p className="text-sm text-slate-500">Eligible Drivers</p>
            <p className="mt-2 text-3xl font-bold text-slate-900">
              {compareDrivers.filter((driver) => {
                const requiredHos = requiredHosHours(trip || {});
                return (driver.fatigueRisk == null || driver.fatigueRisk < 0.7) &&
                  (driver.hosRemaining == null || driver.hosRemaining >= requiredHos);
              }).length}
            </p>
            <p className="mt-1 text-xs text-indigo-600">HOS and fatigue screened</p>
          </div>
          <div className="p-5">
            <p className="text-sm text-slate-500">Billing Readiness</p>
            <p className="mt-2 text-3xl font-bold text-slate-900">{completedDocCount}/{docTotal}</p>
            <p className="mt-1 text-xs text-emerald-600">
              {billingStatus === "reconciled" ? "Invoice reconciled" : "Docs required"}
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
        <StatCard
          title="Incoming Load"
          value={trip ? tripValue(trip, ["trip_id", "id", "load_id"], "Active") : "No trip"}
          subtext={trip ? tripLabel(trip) : "No trip returned from NavPro"}
        />
        <StatCard
          title="Estimated Revenue"
          value={formatMoney(trip?.revenue)}
        />
        <StatCard
          title="AI Savings"
          value={fixed ? "$320" : ranked[0] ? "$210 identified" : "-"}
          subtext={ranked[0] ? "Deadhead and delay opportunity" : ""}
        />
        <StatCard title="Compliance" value={riskActive ? "At Risk" : "Healthy"} />
      </div>

      {["new", "route_ready"].includes(phase) && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end">
            <div className="flex-1">
              <label className="text-sm font-semibold text-slate-700" htmlFor="pickup-place">
                Pickup Address
              </label>
              <input
                id="pickup-place"
                value={pickupAddress}
                onChange={(event) => setPickupAddress(event.target.value)}
                placeholder="Type pickup address"
                autoComplete="off"
                className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-3 text-slate-900 placeholder:text-slate-400"
              />
            </div>
            <div className="flex-1">
              <label className="text-sm font-semibold text-slate-700" htmlFor="dropoff-place">
                Drop Address
              </label>
              <input
                id="dropoff-place"
                value={dropoffAddress}
                onChange={(event) => setDropoffAddress(event.target.value)}
                placeholder="Type drop address"
                autoComplete="off"
                className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-3 text-slate-900 placeholder:text-slate-400"
              />
            </div>
            <button
              onClick={handleBuildRoute}
              disabled={buildingRoute || !pickupAddress.trim() || !dropoffAddress.trim()}
              className="rounded-lg bg-indigo-600 px-5 py-3 font-semibold text-white disabled:opacity-50"
            >
              {buildingRoute ? "Finding..." : "Build Route"}
            </button>
          </div>
          <p className="mt-3 text-sm text-slate-500">
            Type any pickup and drop address. The map will locate the route and the AI will compare every available driver.
          </p>
          <p className="mt-2 text-xs text-slate-400">
            Examples: 920 S Terrace Rd, Tempe, AZ · Times Square, New York · Heathrow Airport, London
          </p>
          {routeError ? (
            <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {routeError}
            </p>
          ) : null}
          {pickupPoint && phase === "route_ready" ? (
            <p className="mt-3 text-sm text-emerald-600">
              Route ready. {driversWithPickupDistance.length || compareDrivers.length} driver{(driversWithPickupDistance.length || compareDrivers.length) === 1 ? "" : "s"} available for AI comparison.
            </p>
          ) : null}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-xl font-semibold text-slate-900">Dispatcher Dashboard</h2>
              <p className="mt-1 text-sm text-slate-500">
              {trip ? tripLabel(trip) : "No trip returned from NavPro"}
              </p>
            </div>
            <span className="rounded-full bg-indigo-50 px-3 py-1 text-sm text-indigo-600">
              {delivered ? "Delivered" : assignedDriver ? "Assigned" : "Decision Needed"}
            </span>
          </div>

          <div className="mt-5 grid grid-cols-1 lg:grid-cols-5 gap-4">
            <div className="lg:col-span-3">
              <FleetMap
                trip={trip}
                risk={riskActive}
                title="NavPro Route"
              />
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 lg:col-span-2">
              <h3 className="font-semibold text-slate-900">Incoming Load</h3>
              <div className="mt-4 space-y-3 text-sm">
                <p className="text-slate-500">
                  Pickup{" "}
                  <span
                    className="block break-words text-slate-900"
                    title={tripValue(trip, ["pickup", "origin", "pickup_location", "start_location"], "N/A")}
                  >
                    {shortAddress(tripValue(trip, ["pickup", "origin", "pickup_location", "start_location"], "N/A"))}
                  </span>
                </p>
                <p className="text-slate-500">
                  Drop{" "}
                  <span
                    className="block break-words text-slate-900"
                    title={tripValue(trip, ["dropoff", "destination", "delivery_location", "end_location"], "N/A")}
                  >
                    {shortAddress(tripValue(trip, ["dropoff", "destination", "delivery_location", "end_location"], "N/A"))}
                  </span>
                </p>
                <p className="text-slate-500">
                  Miles <span className="block text-slate-900">{tripValue(trip, ["miles", "distance"], "N/A")}</span>
                </p>
                <p className="text-slate-500">
                  Window{" "}
                  <span className="block text-slate-900">
                    {tripValue(trip, ["pickupWindow", "pickup_time", "pickup_at"], "N/A")}
                  </span>
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-xl font-semibold text-slate-900">AI Decision Panel</h2>
          <div className="mt-4 flex flex-wrap gap-3">
            {phase === "route_ready" && (
              <button
                onClick={handleRecommend}
                disabled={!dashboard.drivers.length}
                className="rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white disabled:opacity-50"
              >
                1. Compare Drivers
              </button>
            )}
            {phase === "recommended" && recommendation && !assignedDriver && (
              <button
                onClick={handleAssign}
                className="rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white"
              >
                2. Assign Driver
              </button>
            )}
            {phase === "assigned" && (
              <button
                onClick={() => setCurrentView("driver")}
                className="rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white"
              >
                Continue In Driver App
              </button>
            )}
            {phase === "in_transit" && (
              <button
                onClick={() => setCurrentView("safety")}
                className="rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white"
              >
                Open Safety Monitor
              </button>
            )}
            {phase === "fixed" && !delivered && (
              <button
                onClick={handleCompleteDelivery}
                className="rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white"
              >
                5. Complete Delivery + Billing
              </button>
            )}
          </div>

          {recommendation ? (
            <div className="mt-5 rounded-xl border border-indigo-200 bg-indigo-50 p-4">
              <p className="font-semibold text-slate-900">
                Best Driver: {recommendation.driverName}
              </p>
              <p className="mt-1 text-sm text-indigo-600">
                Score: {Math.max(0, Number(recommendation.score) || 0)}
                {recommendation.aiProvider ? ` · ${recommendation.aiProvider}` : ""}
                {recommendation.aiModel ? ` · ${recommendation.aiModel}` : ""}
              </p>
              {recommendation.aiFallbackReason ? (
                <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700">
                  AI fallback: {recommendation.aiFallbackReason}
                </p>
              ) : null}
              <ul className="mt-3 ml-5 list-disc space-y-1 text-sm text-slate-600">
                {recommendation.explanation?.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="mt-5 text-sm text-slate-500">
              NavPro load and driver data are ready for AI ranking.
            </p>
          )}

          {ranked.length > 1 && (
            <div className="mt-5">
              <p className="text-sm font-semibold text-slate-200">Ranked Alternatives</p>
              <div className="mt-3 space-y-2">
                {ranked.slice(1, 4).map((item) => (
                  <div
                    key={item.driverId}
                    className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm"
                  >
                    <span className="text-slate-700">{item.driverName}</span>
                    <span className="text-slate-500">Score {Math.max(0, Number(item.score) || 0)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {phase === "delivered" && (
          <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-slate-900">Driver + Billing Message</p>
                <p className="mt-1 text-xs text-slate-500">
                  Uses phone and email from NavPro driver records.
                </p>
              </div>
              <button
                onClick={handleSendDriverMessage}
                disabled={sendingDriverMessage || !dashboard.drivers.length}
                className="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {sendingDriverMessage ? "Sending..." : "Notify Driver"}
              </button>
            </div>
            <p className="mt-3 text-xs text-slate-500">
              {phase === "delivered"
                ? "Billing handoff can remind the driver to upload BOL, POD, fuel receipts, and rate confirmation."
                : "Assignment notification is available after dispatch chooses a driver."}
            </p>
            {alertSendResult && (
              <div className="mt-3 space-y-2">
                {alertSendResult.success === false ? (
                  <p className="text-xs text-red-200">{alertSendResult.error}</p>
                ) : (
                  deliveryRows.map((row, index) => (
                    <div
                      key={`${row.channel}-${row.providerId || index}`}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold capitalize">
                          {row.channel} · {row.status}
                        </span>
                        {row.providerStatus ? (
                          <span className="text-slate-400">Provider: {row.providerStatus}</span>
                        ) : null}
                      </div>
                      <p className="mt-1 text-slate-500">
                        {row.driverName || "Driver"} {row.reason ? `- ${row.reason}` : ""}
                        {row.message ? `- ${row.message}` : ""}
                      </p>
                      {row.providerId ? (
                        <p className="mt-1 text-slate-400">Twilio SID: {row.providerId}</p>
                      ) : null}
                      {row.warning ? (
                        <p className="mt-1 text-amber-700">{row.warning}</p>
                      ) : null}
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
          )}

          {riskActive && (
            <div className="mt-5 space-y-3">
              <AlertCard
                alert={{
                  type: "hos",
                  severity: "high",
                  role: "dispatcher",
                  message: `${assignedDriver?.name || "Assigned driver"} may exceed HOS before delivery.`
                }}
              />
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
                <p className="font-semibold text-amber-700">Suggested Action</p>
                <p className="mt-2 text-sm text-amber-700">
                  Swap driver at midpoint and avoid the predicted violation.
                </p>
              </div>
            </div>
          )}

          {delivered && (
            <div className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-emerald-700">
              <p className="font-semibold">Delivery Complete</p>
              <p className="mt-2 text-sm">Delay avoided · Compliance maintained · Billing workflow opened</p>
            </div>
          )}
        </div>
      </div>

      {delivered && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-semibold text-slate-900">Driver Document Handoff</h2>
                <p className="mt-1 text-sm text-slate-500">
                  BOL, POD, fuel receipts, and rate confirmation must arrive before billing is reconciled.
                </p>
              </div>
              <button
                onClick={() => setBillingStatus("driver_upload_requested")}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white"
              >
                Request Driver Upload
              </button>
            </div>
            {billingStatus === "driver_upload_requested" ? (
              <p className="mt-4 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm text-indigo-700">
                Upload request queued. Logout and login as Driver to submit the delivery documents.
              </p>
            ) : null}
            <div className="mt-4 space-y-3">
              {docItems.map(([key, label]) => (
                <div
                  key={key}
                  className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm"
                >
                  <span className="text-slate-700">{label}</span>
                  <span className={uploadedDocs?.[key] ? "text-emerald-600" : "text-amber-600"}>
                    {uploadedDocs?.[key]?.name || "Waiting for driver"}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-xl font-semibold text-slate-900">Dispatcher Invoice Reconciliation</h2>
            <p className="mt-1 text-sm text-slate-500">
              Match load, delivery proof, fuel receipts, and rate confirmation before sending billing.
            </p>
            <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Load</p>
                <p className="mt-1 text-sm font-semibold text-slate-900">
                  {tripValue(trip, ["trip_id", "load_id"], "N/A")}
                </p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Docs</p>
                <p className="mt-1 text-sm font-semibold text-slate-900">{completedDocCount}/{docTotal} received</p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Invoice</p>
                <p className="mt-1 text-sm font-semibold text-slate-900">
                  {billingStatus === "reconciled" ? "Reconciled" : "Open"}
                </p>
              </div>
            </div>
            <button
              onClick={handleReconcileInvoice}
              disabled={!docsComplete || billingStatus === "reconciled"}
              className="mt-4 rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white disabled:opacity-50"
            >
              {billingStatus === "reconciled" ? "Invoice Reconciled" : "Reconcile Invoice"}
            </button>
            <p className="mt-3 text-xs text-slate-500">
              {docsComplete
                ? "Dispatcher can reconcile the invoice now."
                : "Waiting on driver-uploaded BOL, POD, fuel receipts, and rate confirmation."}
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {compareDrivers.map((driver) => (
          <DriverCard
            key={driver.id}
            driver={driver}
            selectedId={assignedDriver?.id}
            onSelect={() => {}}
          />
        ))}
      </div>
    </div>
  );
}
