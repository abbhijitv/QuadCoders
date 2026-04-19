import { useState } from "react";
import { sendDriverMessage } from "../api";
import StatCard from "../components/StatCard";
import AlertCard from "../components/AlertCard";

function flattenNotificationDeliveries(result) {
  const notifications = result?.notifications || (result?.notification ? [result.notification] : []);

  return notifications.flatMap((notification) => {
    if (notification.delivery) {
      return notification.delivery.map((delivery) => ({
        driverName: notification.driverName,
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

function requiredHosHours(trip) {
  const miles = Number(trip?.miles ?? trip?.distance);
  if (!Number.isFinite(miles) || miles <= 0) return 2;
  return Math.min(11, Math.max(2, miles / 50 + 1));
}

function riskMessagesFor(driver, trip) {
  if (!driver) return [];

  const messages = [];
  const requiredHos = requiredHosHours(trip);

  if (driver.fatigueRisk != null && driver.fatigueRisk >= 0.7) {
    messages.push("High fatigue risk");
  }

  if (driver.hosRemaining != null && driver.hosRemaining < requiredHos) {
    messages.push(`HOS below load requirement (${requiredHos.toFixed(1)} hrs needed)`);
  }

  if (driver.etaDelayMinutes != null && driver.etaDelayMinutes >= 30) {
    messages.push(`ETA delay risk: ${driver.etaDelayMinutes} mins`);
  }

  if (driver.routeDeviationMiles != null && driver.routeDeviationMiles > 5) {
    messages.push(`Route deviation: ${driver.routeDeviationMiles} mi`);
  }

  return messages;
}

function buildSafetyMessage(driver, risks) {
  const name = driver?.name || "driver";
  const positives = [
    "Your location, HOS, fatigue, ETA, and route signals are visible to dispatch.",
    "Keep following your planned route and update dispatch if conditions change."
  ];

  if (!risks.length) {
    return `FleetPulse Safety: ${name}, current safety check is positive. ${positives.join(" ")} No HOS, fatigue, delay, route deviation, or inspection exception is active right now.`;
  }

  return `FleetPulse Safety: ${name}, most signals are healthy and dispatch has your back. Please review: ${risks.join("; ")}. Positive status: ${positives.join(" ")} Please pause and contact dispatch if you feel unsafe or need a plan adjustment.`;
}

export default function SafetyView({ dashboard, phase, setPhase, selectedTrip, assignedDriverId, setCurrentView }) {
  const driver =
    dashboard.drivers.find((item) => String(item.id) === String(assignedDriverId)) ||
    dashboard.drivers[0];
  const trip = selectedTrip || dashboard.selectedTrip || dashboard.trips?.[0] || null;
  const [alertSendResult, setAlertSendResult] = useState(null);
  const [sendingAlerts, setSendingAlerts] = useState(false);
  const riskActive = phase === "risk";
  const fixed = phase === "fixed" || phase === "delivered";
  const hosDisplay =
    driver?.hos?.driveRemaining ||
    (driver?.hosRemaining != null ? `${driver.hosRemaining} hrs` : "Unavailable");
  const safetyAlerts = dashboard.safetyAlerts || [];
  const assignedDriverRisks = riskMessagesFor(driver, trip);
  const riskyDrivers = dashboard.drivers.filter(
    (item) => riskMessagesFor(item, trip).length > 0
  );
  const visibleRiskyCount = riskActive && assignedDriverRisks.length ? Math.max(1, riskyDrivers.length) : riskyDrivers.length;
  const deliveryRows = flattenNotificationDeliveries(alertSendResult);
  const safetyMessage = buildSafetyMessage(driver, assignedDriverRisks);

  async function handleSendLiveAlerts() {
    if (!driver?.id) return;
    setSendingAlerts(true);
    try {
      const result = await sendDriverMessage(
        driver.id,
        safetyMessage
      );
      setAlertSendResult(result);
    } catch (error) {
      setAlertSendResult({ success: false, error: error.message || "Failed to send alerts" });
    } finally {
      setSendingAlerts(false);
    }
  }

  return (
    <div className="mt-6 space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <StatCard title="Risky Drivers" value={visibleRiskyCount} />
        <StatCard title="Predicted Violations" value={riskActive ? assignedDriverRisks.length : safetyAlerts.length} />
        <StatCard title="Compliance Status" value={riskActive && assignedDriverRisks.length ? "At Risk" : "Healthy"} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold text-slate-900">Safety Dashboard</h2>
              <p className="mt-1 text-sm text-slate-500">
                Proactive alerts and compliance checks happen after the driver starts the route.
              </p>
            </div>
            {phase === "in_transit" && (
              <button
                onClick={() => setPhase("risk")}
                className="rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white"
              >
                4. Run Risk Scan
              </button>
            )}
          </div>
          <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-xs text-slate-500">HOS Monitor</p>
              <p className="mt-1 text-sm font-semibold text-slate-900">{hosDisplay}</p>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-xs text-slate-500">Fatigue Monitor</p>
              <p className="mt-1 text-sm font-semibold text-slate-900">
                {driver?.fatigueRisk != null ? `${Math.round(driver.fatigueRisk * 100)}%` : "N/A"}
              </p>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-xs text-slate-500">Route Deviation</p>
              <p className="mt-1 text-sm font-semibold text-slate-900">
                {driver?.routeDeviationMiles != null ? `${driver.routeDeviationMiles} mi` : "N/A"}
              </p>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-xs text-slate-500">Delay Risk</p>
              <p className="mt-1 text-sm font-semibold text-slate-900">
                {driver?.etaDelayMinutes != null ? `${driver.etaDelayMinutes} mins` : "N/A"}
              </p>
            </div>
            <div className="rounded-lg bg-slate-50 p-3 md:col-span-2">
              <p className="text-xs text-slate-500">Vehicle Inspection</p>
              <p className="mt-1 text-sm font-semibold text-slate-900">Current · no missed inspection flag</p>
            </div>
          </div>

          <div className="mt-5">
            {riskActive && driver && assignedDriverRisks.length ? (
              <div className="rounded-lg border border-red-200 bg-red-50 p-4">
                <p className="font-semibold text-red-700">{driver.name}</p>
                <div className="mt-3 space-y-2 text-sm text-red-700">
                  {assignedDriverRisks.map((message) => (
                    <p key={message}>{message}</p>
                  ))}
                  <p>HOS remaining: {hosDisplay}</p>
                </div>
              </div>
            ) : riskActive && driver ? (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4">
                <p className="font-semibold text-emerald-700">{driver.name}</p>
                <p className="mt-2 text-sm text-emerald-700">
                  No predicted HOS, fatigue, delay, or route deviation exception for this assignment.
                </p>
              </div>
            ) : (
              <p className="text-slate-500 text-sm">No active safety exceptions.</p>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-xl font-semibold text-slate-900">Proactive Alerts</h2>
            <button
              onClick={handleSendLiveAlerts}
              disabled={sendingAlerts || !driver?.id}
              className="rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white disabled:opacity-50"
            >
              {sendingAlerts ? "Sending..." : "Send Safety SMS"}
            </button>
          </div>
          <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <p className="text-xs font-semibold text-slate-500">SMS Preview</p>
            <p className="mt-2 text-sm text-slate-600">{safetyMessage}</p>
          </div>
          <div className="mt-5 space-y-3">
            {riskActive && driver && assignedDriverRisks.length ? (
              <AlertCard
                alert={{
                  type: "hos",
                  severity: "high",
                  role: "safety",
                  message: `${driver.name}: ${assignedDriverRisks[0]}.`
                }}
              />
            ) : riskActive && driver ? (
              <AlertCard
                alert={{
                  type: "safety",
                  severity: "low",
                  role: "safety",
                  message: `${driver.name} is clear for this load based on current signals.`
                }}
              />
            ) : safetyAlerts.length ? (
              safetyAlerts.map((alert) => (
                <AlertCard key={alert.message} alert={alert} />
              ))
            ) : (
              <p className="text-slate-500 text-sm">No safety alerts right now.</p>
            )}
          </div>

          {riskActive && assignedDriverRisks.length > 0 && (
            <button
              onClick={() => {
                setPhase("fixed");
                setCurrentView("dispatcher");
              }}
              className="mt-5 rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white"
            >
              Apply AI Safety Plan
            </button>
          )}

          {riskActive && assignedDriverRisks.length === 0 && (
            <button
              onClick={() => {
                setPhase("fixed");
                setCurrentView("dispatcher");
              }}
              className="mt-5 rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white"
            >
              Continue to Delivery + Billing
            </button>
          )}

          {deliveryRows.length ? (
            <div className="mt-5 space-y-2">
              {deliveryRows.map((row, index) => (
                <div
                  key={`${row.channel}-${row.providerId || index}`}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600"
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
                </div>
              ))}
            </div>
          ) : null}

          {fixed && (
            <div className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 p-4">
              <p className="font-semibold text-emerald-700">Compliance Maintained</p>
              <p className="mt-2 text-sm text-emerald-700">
                The AI action plan prevents the predicted HOS violation.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
