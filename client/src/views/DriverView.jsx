import AlertCard from "../components/AlertCard";
import FleetMap from "../components/FleetMap";

function tripValue(trip, keys, fallback = "-") {
  for (const key of keys) {
    if (trip?.[key] != null && trip[key] !== "") return trip[key];
  }
  return fallback;
}

export default function DriverView({
  dashboard,
  phase,
  setPhase,
  selectedTrip,
  assignedDriverId,
  userRole,
  uploadedDocs,
  setUploadedDocs,
  billingStatus,
  setBillingStatus,
  setCurrentView
}) {
  const driver =
    dashboard.drivers.find((item) => String(item.id) === String(assignedDriverId)) ||
    (userRole === "driver" ? dashboard.drivers[0] : null);
  const trip = selectedTrip || dashboard.selectedTrip || dashboard.trips?.[0] || null;

  if (!driver) {
    return (
      <div className="mt-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-xl font-semibold text-slate-900">Driver View Locked</h2>
        <p className="mt-2 text-sm text-slate-500">
          Dispatch must compare drivers and assign the load before the driver app receives anything.
        </p>
      </div>
    );
  }

  const assigned = Boolean(assignedDriverId || userRole === "driver");
  const inTransit = ["in_transit", "risk", "fixed", "delivered"].includes(phase);
  const risk = phase === "risk";
  const hosDisplay =
    driver.hos?.driveRemaining ||
    (driver.hosRemaining != null ? `${driver.hosRemaining} hrs` : "Unavailable");
  const fatigueDisplay =
    driver.fatigueRisk != null ? `${Math.round(driver.fatigueRisk * 100)}%` : "N/A";
  const delayDisplay =
    driver.etaDelayMinutes != null ? `${driver.etaDelayMinutes} mins` : "N/A";
  const docItems = [
    ["bol", "BOL"],
    ["pod", "POD"],
    ["fuelReceipts", "Fuel Receipts"],
    ["rateConfirmation", "Rate Confirmation"]
  ];
  const docsComplete = docItems.every(([key]) => uploadedDocs?.[key]);

  function handleDocUpload(key, file) {
    if (!file) return;
    setUploadedDocs((current) => ({
      ...current,
      [key]: {
        name: file.name,
        size: file.size,
        uploadedAt: new Date().toISOString()
      }
    }));
    setBillingStatus("docs_in_progress");
  }

  function handleSubmitDocs() {
    if (!docsComplete) return;
    setBillingStatus("docs_submitted");
    setCurrentView("dispatcher");
  }

  const alerts = risk
    ? [
        {
          type: "hos",
          severity: "high",
          role: "driver",
          message: "HOS risk detected before delivery."
        }
      ]
    : [];

  return (
    <div className="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-6">
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold text-slate-900">Driver View</h2>
            <p className="mt-1 text-sm text-slate-500">{driver.name}</p>
          </div>
          <span className="rounded-full bg-indigo-50 px-3 py-1 text-sm text-indigo-600">
            {assigned ? "ASSIGNED" : driver.workStatus}
          </span>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3">
          <div className="rounded-lg bg-slate-50 p-3">
            <p className="text-xs text-slate-500">Location</p>
            <p className="mt-1 text-sm font-semibold text-slate-900">{driver.location || "N/A"}</p>
          </div>
          <div className="rounded-lg bg-slate-50 p-3">
            <p className="text-xs text-slate-500">Work Status</p>
            <p className="mt-1 text-sm font-semibold text-slate-900">{driver.workStatus || "N/A"}</p>
          </div>
          <div className="rounded-lg bg-slate-50 p-3">
            <p className="text-xs text-slate-500">Fatigue Risk</p>
            <p className={risk ? "mt-1 text-sm font-semibold text-red-600" : "mt-1 text-sm font-semibold text-slate-900"}>
              {risk ? "High" : fatigueDisplay}
            </p>
          </div>
          <div className="rounded-lg bg-slate-50 p-3">
            <p className="text-xs text-slate-500">Delay Risk</p>
            <p className="mt-1 text-sm font-semibold text-slate-900">{delayDisplay}</p>
          </div>
        </div>

        <div className="mt-5 rounded-xl bg-slate-50 p-4">
          {assigned ? (
            <>
              <p className="text-lg font-semibold text-slate-900">
                {inTransit ? "Load In Progress" : "New Load Assigned"}
              </p>
              <div className="mt-4 grid grid-cols-2 gap-4 text-sm">
                <p className="text-slate-500">
                  Pickup{" "}
                  <span className="block text-slate-900">
                    {tripValue(trip, ["pickup", "origin", "pickup_location", "start_location"], "N/A")}
                  </span>
                </p>
                <p className="text-slate-500">
                  Drop{" "}
                  <span className="block text-slate-900">
                    {tripValue(trip, ["dropoff", "destination", "delivery_location", "end_location"], "N/A")}
                  </span>
                </p>
                <p className="text-slate-500">
                  Route <span className="block text-slate-900">{tripValue(trip, ["route", "route_name"], "N/A")}</span>
                </p>
                <p className="text-slate-500">
                  HOS Remaining{" "}
                  <span className={risk ? "block text-red-600" : "block text-slate-900"}>
                    {hosDisplay}
                  </span>
                </p>
              </div>
              {phase === "assigned" && (
                <button
                  onClick={() => {
                    setPhase("in_transit");
                    setCurrentView("safety");
                  }}
                  className="mt-5 rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white"
                >
                  3. Start Route + Safety Monitoring
                </button>
              )}
            </>
          ) : (
            <p className="text-slate-500">No active assignment.</p>
          )}
        </div>

        {phase === "delivered" && (
          <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
            <p className="text-sm font-semibold text-emerald-700">Delivery Docs Upload</p>
            <p className="mt-1 text-xs text-emerald-700">
              Upload BOL, POD, fuel receipts, and rate confirmation so dispatch can reconcile billing.
            </p>
            <div className="mt-4 space-y-3">
              {docItems.map(([key, label]) => (
                <label
                  key={key}
                  className="block rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-600"
                >
                  <span className="font-semibold text-slate-900">{label}</span>
                  <input
                    type="file"
                    onChange={(event) => handleDocUpload(key, event.target.files?.[0])}
                    className="mt-2 block w-full text-xs text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-indigo-600 file:px-3 file:py-2 file:font-semibold file:text-white"
                  />
                  {uploadedDocs?.[key] ? (
                    <span className="mt-2 block text-xs text-emerald-600">
                      Uploaded: {uploadedDocs[key].name}
                    </span>
                  ) : null}
                </label>
              ))}
            </div>
            <button
              onClick={handleSubmitDocs}
              disabled={!docsComplete}
              className="mt-4 rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white disabled:opacity-50"
            >
              Submit Docs to Dispatch
            </button>
            <p className="mt-3 text-xs text-emerald-700">
              {billingStatus === "docs_submitted"
                ? "Documents sent to dispatcher for invoice reconciliation."
                : docsComplete
                  ? "Ready to send documents to dispatch."
                  : "Waiting for all delivery documents."}
            </p>
          </div>
        )}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-xl font-semibold text-slate-900">Route Preview</h2>
        <div className="mt-5">
          <FleetMap
            trip={trip}
            risk={risk}
            title="NavPro Route"
          />
        </div>

        <div className="mt-4 space-y-3">
          {alerts.length ? (
            alerts.map((alert) => <AlertCard key={alert.message} alert={alert} />)
          ) : (
            <p className="text-sm text-slate-500">No active driver alerts.</p>
          )}
        </div>
      </div>
    </div>
  );
}
