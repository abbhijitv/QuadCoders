import { useState } from "react";

const VIEW_W = 1000;
const VIEW_H = 560;
const TILE_SIZE = 256;
const MIN_ZOOM = 2;
const MAX_ZOOM = 17;

const namedFallbacks = {
  "Phoenix, AZ": { lat: 33.4484, lng: -112.074 },
  "Ontario, CA": { lat: 34.0633, lng: -117.6509 },
  "Buckeye, AZ": { lat: 33.3703, lng: -112.5838 },
  "Chandler, AZ": { lat: 33.3062, lng: -111.8413 },
  "Tucson, AZ": { lat: 32.2226, lng: -110.9747 }
};

function numeric(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function fromTrip(trip, type) {
  const isPickup = type === "pickup";
  const label =
    (isPickup
      ? trip?.pickup ?? trip?.origin ?? trip?.pickup_location ?? trip?.start_location
      : trip?.dropoff ?? trip?.destination ?? trip?.delivery_location ?? trip?.end_location) || "";
  const lat = numeric(
    isPickup
      ? trip?.pickupLat ?? trip?.pickup_latitude ?? trip?.origin_latitude
      : trip?.dropoffLat ?? trip?.dropoff_latitude ?? trip?.destination_latitude
  );
  const lng = numeric(
    isPickup
      ? trip?.pickupLng ?? trip?.pickup_longitude ?? trip?.origin_longitude
      : trip?.dropoffLng ?? trip?.dropoff_longitude ?? trip?.destination_longitude
  );
  const fallback = namedFallbacks[label];

  return {
    label: isPickup ? "Pickup" : "Drop",
    detail: label || "N/A",
    lat: lat ?? fallback?.lat ?? null,
    lng: lng ?? fallback?.lng ?? null
  };
}

function fromDriver(driver) {
  const fallback = namedFallbacks[driver?.location];
  return {
    label: "Driver",
    detail: driver?.name || "N/A",
    lat: numeric(driver?.latitude) ?? fallback?.lat ?? null,
    lng: numeric(driver?.longitude) ?? fallback?.lng ?? null
  };
}

function project(lat, lng, zoom) {
  const sinLat = Math.sin((lat * Math.PI) / 180);
  const scale = TILE_SIZE * 2 ** zoom;

  return {
    x: ((lng + 180) / 360) * scale,
    y:
      (0.5 -
        Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) *
      scale
  };
}

function tileUrl(x, y, z) {
  return `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function zoomForPoints(points) {
  if (points.length < 2) return 14;

  const projected = points.map((point) => project(point.lat, point.lng, 0));
  const xs = projected.map((point) => point.x);
  const ys = projected.map((point) => point.y);
  const dx = Math.max(...xs) - Math.min(...xs);
  const dy = Math.max(...ys) - Math.min(...ys);
  const fitX = dx ? (VIEW_W * 0.9) / dx : 2 ** MAX_ZOOM;
  const fitY = dy ? (VIEW_H * 0.9) / dy : 2 ** MAX_ZOOM;
  const zoom = Math.floor(Math.log2(Math.min(fitX, fitY))) + 1;

  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));
}

function shortLabel(value) {
  const parts = String(value || "N/A")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);

  if (parts.length <= 3) return parts.join(", ") || "N/A";
  return `${parts.slice(0, 3).join(", ")}...`;
}

function markerClass(kind) {
  if (kind === "driver") return "border-cyan-200 bg-cyan-400 text-slate-950 shadow-[0_0_14px_#67e8f9]";
  if (kind === "risk") return "border-red-100 bg-red-300 text-slate-950 shadow-[0_0_14px_#fca5a5]";
  if (kind === "drop") return "border-emerald-100 bg-emerald-300 text-slate-950 shadow-[0_0_14px_#86efac]";
  return "border-amber-100 bg-amber-300 text-slate-950 shadow-[0_0_14px_#fde68a]";
}

function markerLetter(kind) {
  if (kind === "driver") return "D";
  if (kind === "risk") return "!";
  if (kind === "drop") return "B";
  return "A";
}

export default function FleetMap({
  trip,
  driver,
  risk = false,
  title = "Route Map",
  showHeader = true,
  showPointLabels = true
}) {
  const [zoomOffset, setZoomOffset] = useState(0);
  const [mapTheme, setMapTheme] = useState("standard");
  const pickup = fromTrip(trip, "pickup");
  const drop = fromTrip(trip, "dropoff");
  const driverPoint = fromDriver(driver);
  const points = [pickup, drop, driverPoint].filter(
    (point) => point.lat != null && point.lng != null
  );
  const zoom = clamp(zoomForPoints(points) + zoomOffset, MIN_ZOOM, MAX_ZOOM);

  const center = points.length
    ? {
        lat: points.reduce((sum, point) => sum + point.lat, 0) / points.length,
        lng: points.reduce((sum, point) => sum + point.lng, 0) / points.length
      }
    : { lat: 33.4242, lng: -111.9281 };
  const centerPx = project(center.lat, center.lng, zoom);
  const centerTile = {
    x: Math.floor(centerPx.x / TILE_SIZE),
    y: Math.floor(centerPx.y / TILE_SIZE)
  };

  function toView(point) {
    const px = project(point.lat, point.lng, zoom);
    return {
      x: VIEW_W / 2 + (px.x - centerPx.x),
      y: VIEW_H / 2 + (px.y - centerPx.y)
    };
  }

  const pickupView = pickup.lat != null ? toView(pickup) : null;
  const dropView = drop.lat != null ? toView(drop) : null;
  const driverView = driverPoint.lat != null ? toView(driverPoint) : null;
  const routeLine =
    pickupView && dropView
      ? `${pickupView.x},${pickupView.y} ${dropView.x},${dropView.y}`
      : "";

  const tiles = [];
  for (let dx = -2; dx <= 2; dx += 1) {
    for (let dy = -2; dy <= 2; dy += 1) {
      const x = centerTile.x + dx;
      const y = centerTile.y + dy;
      tiles.push({
        key: `${x}-${y}`,
        x,
        y,
        left: VIEW_W / 2 + x * TILE_SIZE - centerPx.x,
        top: VIEW_H / 2 + y * TILE_SIZE - centerPx.y
      });
    }
  }

  return (
    <div
      className="relative min-h-80 overflow-hidden rounded-lg border border-slate-800 bg-slate-950"
      role="img"
      aria-label={`${title}. Map showing pickup, dropoff${driver ? ", and driver position" : ""}.`}
    >
      {showHeader ? (
        <div className="absolute left-4 top-4 z-20 rounded-lg border border-slate-700 bg-slate-950/90 px-3 py-2 shadow-lg">
          <p className="text-sm font-semibold text-white">{title}</p>
          <p className="text-xs text-slate-400">
            {driver?.signalSource?.tracking === "navpro"
              ? "Live NavPro tracking"
              : "NavPro-ready route view"}
          </p>
        </div>
      ) : null}
      <div className="absolute right-4 top-4 z-20 flex overflow-hidden rounded-lg border border-slate-700 bg-slate-950/90 shadow-lg">
        <button
          type="button"
          onClick={() => setZoomOffset((value) => Math.max(value - 1, MIN_ZOOM - zoomForPoints(points)))}
          className="px-3 py-2 text-sm font-semibold text-white hover:bg-slate-800"
          aria-label="Zoom out"
        >
          -
        </button>
        <button
          type="button"
          onClick={() => setZoomOffset(0)}
          className="border-x border-slate-700 px-3 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800"
        >
          Fit
        </button>
        <button
          type="button"
          onClick={() => setZoomOffset((value) => Math.min(value + 1, MAX_ZOOM - zoomForPoints(points)))}
          className="px-3 py-2 text-sm font-semibold text-white hover:bg-slate-800"
          aria-label="Zoom in"
        >
          +
        </button>
        <button
          type="button"
          onClick={() => setMapTheme((value) => (value === "dark" ? "standard" : "dark"))}
          className="border-l border-slate-700 px-3 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800"
          aria-label={mapTheme === "dark" ? "Switch map to standard mode" : "Switch map to dark mode"}
        >
          {mapTheme === "dark" ? "Dark" : "Std"}
        </button>
      </div>

      <svg className="absolute inset-0 h-full w-full" viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}>
        <defs>
          <filter id="mapGlow">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <radialGradient id="mapVignette" cx="50%" cy="50%" r="70%">
            <stop offset="0%" stopColor="#0f172a" stopOpacity="0" />
            <stop offset="100%" stopColor="#020617" stopOpacity="1" />
          </radialGradient>
        </defs>

        {tiles.map((tile) => (
          <image
            key={tile.key}
            href={tileUrl(tile.x, tile.y, zoom)}
            x={tile.left}
            y={tile.top}
            width={TILE_SIZE}
            height={TILE_SIZE}
            opacity={mapTheme === "dark" ? "0.7" : "0.95"}
          />
        ))}
        <rect
          width={VIEW_W}
          height={VIEW_H}
          fill={mapTheme === "dark" ? "#020617" : "#f8fafc"}
          opacity={mapTheme === "dark" ? "0.46" : "0"}
        />
        <rect
          width={VIEW_W}
          height={VIEW_H}
          fill="url(#mapVignette)"
          opacity={mapTheme === "dark" ? "0.36" : "0"}
        />
        {routeLine ? (
          <polyline
            points={routeLine}
            fill="none"
            stroke={risk ? "#f87171" : "#22d3ee"}
            strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray={risk ? "16 10" : "0"}
            filter="url(#mapGlow)"
          />
        ) : null}
      </svg>

      {[
        [pickup, pickupView, "pickup"],
        [drop, dropView, "drop"],
        [driverPoint, driverView, risk ? "risk" : "driver"]
      ].map(([point, view, kind]) =>
        view ? (
          <div
            key={`${kind}-${point.label}`}
            className="absolute z-30 -translate-x-1/2 -translate-y-1/2"
            style={{
              left: `${(view.x / VIEW_W) * 100}%`,
              top: `${(view.y / VIEW_H) * 100}%`
            }}
          >
            <div
              className={`mx-auto flex h-4 w-4 items-center justify-center rounded-full border text-[9px] font-bold ${markerClass(kind)}`}
              aria-label={`${point.label}: ${shortLabel(point.detail)}`}
            >
              {markerLetter(kind)}
            </div>
            {showPointLabels ? (
              <div className="mt-1 max-w-48 rounded-md border border-slate-700 bg-slate-950/90 px-2 py-1 text-[11px] shadow-lg">
                <p className="font-semibold text-white">{point.label}</p>
                <p className="truncate text-slate-300" title={point.detail}>
                  {shortLabel(point.detail)}
                </p>
              </div>
            ) : null}
          </div>
        ) : null
      )}

      {risk ? (
        <div className="absolute bottom-4 right-4 z-20 rounded-lg border border-red-400/30 bg-red-500/20 px-3 py-2 text-sm text-red-100">
          HOS risk on planned route
        </div>
      ) : null}
    </div>
  );
}
