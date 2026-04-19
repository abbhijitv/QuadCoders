export const API = import.meta.env.VITE_API_URL || "http://localhost:4000/api";

async function handle(res) {
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "Request failed");
  }
  return data;
}

export async function getDashboard() {
  return handle(await fetch(`${API}/dashboard`));
}

export async function getDispatcherSummary() {
  return handle(await fetch(`${API}/ai/dispatcher-summary`));
}

export async function getSafetySummary() {
  return handle(await fetch(`${API}/ai/safety-summary`));
}

export async function recommendDriver(tripId, trip = null) {
  return handle(
    await fetch(`${API}/ai/recommend-driver`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tripId, trip })
    })
  );
}

export async function sendProactiveAlerts(driverId = null) {
  return handle(
    await fetch(`${API}/alerts/proactive`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(driverId ? { driverId } : {})
    })
  );
}

export async function sendDriverMessage(driverId, message) {
  return handle(
    await fetch(`${API}/alerts/driver-message`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ driverId, message })
    })
  );
}

export async function getDriverView(driverId) {
  return handle(await fetch(`${API}/ai/driver-view/${driverId}`));
}
