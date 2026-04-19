function firstValue(...values) {
  return values.find((value) => value !== undefined && value !== null && value !== "");
}

function durationHours(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string") return null;

  const trimmed = value.trim();
  if (!trimmed || trimmed === "--") return null;

  const clock = trimmed.match(/^(\d+(?:\.\d+)?):(\d{1,2})$/);
  if (clock) {
    return Number(clock[1]) + Number(clock[2]) / 60;
  }

  const hours = trimmed.match(/(\d+(?:\.\d+)?)\s*h/i);
  if (hours) return Number(hours[1]);

  const numeric = Number(trimmed);
  return Number.isFinite(numeric) ? numeric : null;
}

function numberValue(...values) {
  for (const value of values) {
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim() !== "") {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) return parsed;
    }
  }

  return null;
}

function requiredHosHours(trip) {
  const miles = numberValue(trip?.miles, trip?.distance, trip?.route_miles);
  if (!miles) return 2;
  return Math.min(11, Math.max(2, miles / 50 + 1));
}

function normalizeHos(hos = null, perf = null) {
  if (hos?.__error) {
    return {
      connected: false,
      source: "unavailable",
      error: hos.__error
    };
  }

  const breakRemaining = firstValue(hos?.timeRemainingBreak, hos?.breakTime);
  const driveRemaining = firstValue(
    hos?.driveRemainingDuration,
    hos?.driveTime,
    perf?.hos_remaining_hours
  );
  const shiftRemaining = firstValue(hos?.shiftRemainingDuration, hos?.shiftTime);
  const cycleRemaining = firstValue(hos?.cycle, hos?.cycleTime);
  const availableToday = firstValue(hos?.cycleLeftToday, hos?.cycleToday);
  const availableTomorrow = firstValue(hos?.cycleLeftTomorrow, hos?.cycleTomorrow);
  const cycleRule = firstValue(hos?.cycleRule, hos?.cycle_rule);

  const hasEldHos = [
    breakRemaining,
    driveRemaining,
    shiftRemaining,
    cycleRemaining,
    availableToday,
    availableTomorrow,
    cycleRule
  ].some((value) => value !== undefined && value !== null && value !== "");

  return {
    connected: Boolean(hos?.driverConnectedEld ?? hos?.connectELD ?? hasEldHos),
    breakRemaining,
    driveRemaining,
    shiftRemaining,
    cycleRemaining,
    availableToday,
    availableTomorrow,
    cycleRule,
    source: hos?.source ?? (hasEldHos ? "eld" : "unavailable"),
    updatedAt: hos?.updatedAt
  };
}

export function normalizeDriver(driver, perf = null, tracking = null, hosData = null) {
  const first = driver?.basic_info?.driver_first_name ?? "";
  const last = driver?.basic_info?.driver_last_name ?? "";
  const hos = normalizeHos(firstValue(hosData, driver?.hos), perf);
  const hosRemaining = durationHours(hos.driveRemaining) ?? perf?.hos_remaining_hours ?? null;
  const latitude = numberValue(
    tracking?.latitude,
    tracking?.lat,
    tracking?.driver_latitude,
    tracking?.driverLatitude,
    tracking?.current_latitude,
    tracking?.currentLatitude,
    driver?.driver_location?.latitude,
    driver?.driver_location?.lat,
    driver?.driver_location?.driver_latitude
  );
  const longitude = numberValue(
    tracking?.longitude,
    tracking?.lng,
    tracking?.lon,
    tracking?.driver_longitude,
    tracking?.driverLongitude,
    tracking?.current_longitude,
    tracking?.currentLongitude,
    driver?.driver_location?.longitude,
    driver?.driver_location?.lng,
    driver?.driver_location?.lon,
    driver?.driver_location?.driver_longitude
  );

  return {
    id: driver.driver_id,
    name: `${first} ${last}`.trim() || "N/A",
    workStatus: driver?.basic_info?.work_status ?? "UNKNOWN",
    phone: driver?.basic_info?.driver_phone_number ?? "",
    email: driver?.basic_info?.driver_email ?? "",
    location: driver?.driver_location?.last_known_location ?? null,
    latitude,
    longitude,
    latestUpdate: driver?.driver_location?.latest_update ?? null,
    hosRemaining,
    hos,
    fatigueRisk: perf?.fatigue_risk ?? null,
    safetyScore: perf?.safety_score ?? null,
    fuelEfficiency: perf?.fuel_efficiency_mpg ?? null,
    milesFromPickup: tracking?.miles_from_pickup ?? null,
    etaDelayMinutes: tracking?.current_eta_delay_minutes ?? null,
    routeDeviationMiles: tracking?.route_deviation_miles ?? null
  };
}

export function scoreDriver(driver, trip) {
  const hosDisplay =
    driver.hos?.driveRemaining ?? (driver.hosRemaining != null ? `${driver.hosRemaining} hrs` : "Unavailable");
  const hosHours = driver.hosRemaining ?? 6;
  const milesFromPickup = driver.milesFromPickup ?? 50;
  const fuelEfficiency = driver.fuelEfficiency ?? 7.5;
  const safetyRating = driver.safetyScore ?? 90;
  const etaDelayMinutes = driver.etaDelayMinutes ?? 0;
  const fatigueRisk = driver.fatigueRisk ?? 0.25;
  const requiredHos = requiredHosHours(trip);
  const eligibilityReasons = [];

  if (driver.fatigueRisk != null && driver.fatigueRisk >= 0.7) {
    eligibilityReasons.push("High fatigue risk");
  }

  if (driver.hosRemaining != null && driver.hosRemaining < requiredHos) {
    eligibilityReasons.push(`Needs ${requiredHos.toFixed(1)} hrs HOS for this load`);
  }

  const hosScore = Math.min(hosHours / 8, 1) * 30;
  const proximityScore = Math.max(0, 1 - milesFromPickup / 50) * 25;
  const fuelScore = Math.min(fuelEfficiency / 10, 1) * 15;
  const safetyScore = (safetyRating / 100) * 20;
  const delayPenalty = Math.min(etaDelayMinutes / 60, 1) * 10;
  const fatiguePenalty = fatigueRisk * 20;
  const rawTotal =
    hosScore + proximityScore + fuelScore + safetyScore - delayPenalty - fatiguePenalty;
  const total = eligibilityReasons.length ? Math.min(69, rawTotal * 0.65) : rawTotal;

  return {
    driverId: driver.id,
    driverName: driver.name,
    score: Math.max(1, Number(total.toFixed(2))),
    eligible: eligibilityReasons.length === 0,
    eligibilityReasons,
    explanation: [
      ...(eligibilityReasons.length ? eligibilityReasons.map((reason) => `Not eligible: ${reason}`) : []),
      `${hosDisplay} HOS left`,
      `${driver.milesFromPickup ?? "N/A"} miles from pickup`,
      `${driver.fuelEfficiency ?? "N/A"} mpg efficiency`,
      `Safety score ${driver.safetyScore ?? "N/A"}`,
      `Delay risk ${driver.etaDelayMinutes ?? "N/A"} mins`,
      `Fatigue risk ${driver.fatigueRisk != null ? Math.round(driver.fatigueRisk * 100) : "N/A"}%`
    ],
    estimatedCostPerMile: Number((2.05 + milesFromPickup * 0.01).toFixed(2))
  };
}

export function rankDrivers(drivers, trip) {
  return drivers.map((d) => scoreDriver(d, trip)).sort((a, b) => {
    if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
    return b.score - a.score;
  });
}

export function buildSafetyAlerts(drivers) {
  const alerts = [];

  for (const d of drivers) {
    if (d.fatigueRisk != null && d.fatigueRisk >= 0.7) {
      alerts.push({
        type: "fatigue",
        severity: "high",
        role: "safety",
        driverId: d.id,
        dataSource: d.signalSource?.performance ?? "unknown",
        message: `${d.name} has high fatigue risk`
      });
    }

    if (d.hosRemaining != null && d.hosRemaining < 2) {
      alerts.push({
        type: "hos",
        severity: "high",
        role: "safety",
        driverId: d.id,
        dataSource: d.signalSource?.hos ?? "unknown",
        message: `${d.name} is nearing HOS limit`
      });
    }
  }

  return alerts;
}

export function buildDispatcherAlerts(drivers) {
  const alerts = [];

  for (const d of drivers) {
    if (d.etaDelayMinutes != null && d.etaDelayMinutes > 30) {
      alerts.push({
        type: "delay",
        severity: "high",
        role: "dispatcher",
        driverId: d.id,
        dataSource: d.signalSource?.tracking ?? "unknown",
        message: `${d.name} may be delayed by ${d.etaDelayMinutes} mins`
      });
    } else if (d.etaDelayMinutes != null && d.etaDelayMinutes >= 10) {
      alerts.push({
        type: "delay",
        severity: "medium",
        role: "dispatcher",
        driverId: d.id,
        dataSource: d.signalSource?.tracking ?? "unknown",
        message: `${d.name} has an ETA drift of ${d.etaDelayMinutes} mins`
      });
    }

    if (d.routeDeviationMiles != null && d.routeDeviationMiles > 5) {
      alerts.push({
        type: "route",
        severity: "medium",
        role: "dispatcher",
        driverId: d.id,
        dataSource: d.signalSource?.tracking ?? "unknown",
        message: `${d.name} deviated ${d.routeDeviationMiles} miles`
      });
    }
  }

  return alerts;
}
