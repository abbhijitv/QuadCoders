export default function DriverCard({ driver, selectedId, onSelect }) {
  const hos = driver.hos || {};
  const hosDisplay =
    hos.driveRemaining || (driver.hosRemaining != null ? `${driver.hosRemaining} hrs` : "N/A");
  const fatigueDisplay =
    driver.fatigueRisk != null ? `${Math.round(driver.fatigueRisk * 100)}%` : "N/A";
  const delayDisplay =
    driver.etaDelayMinutes != null ? `${driver.etaDelayMinutes} mins` : "N/A";

  return (
    <button
      onClick={() => onSelect(driver)}
      className={`w-full rounded-lg border p-4 text-left transition ${
        selectedId === driver.id
          ? "border-indigo-500 bg-indigo-50"
          : "border-slate-200 bg-white hover:bg-slate-50"
      }`}
    >
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-slate-900">{driver.name}</h3>
        <span className="rounded-full bg-amber-50 px-2 py-1 text-xs text-amber-600">
          {driver.workStatus}
        </span>
      </div>

      <div className="mt-3 space-y-1 text-sm text-slate-500">
        <p>{driver.location || "N/A"}</p>
        <p>HOS: {hosDisplay}</p>
        <p>Fatigue: {fatigueDisplay}</p>
        <p>Delay: {delayDisplay}</p>
      </div>
    </button>
  );
}
