export default function AlertCard({ alert }) {
  const styles =
    alert.severity === "high"
      ? "border-red-200 bg-red-50 text-red-700"
      : "border-amber-200 bg-amber-50 text-amber-700";

  return (
    <div className={`rounded-lg border p-3 ${styles}`}>
      <p className="font-medium text-sm">{alert.message}</p>
      <p className="text-xs opacity-70 mt-1">
        {alert.type} · {alert.role}
      </p>
    </div>
  );
}
