import axios from "axios";
import dotenv from "dotenv";

dotenv.config();

const api = axios.create({
  baseURL: process.env.NAVPRO_BASE_URL,
  timeout: 15000,
  headers: {
    Authorization: `Bearer ${process.env.NAVPRO_JWT}`,
    "Content-Type": "application/json",
    "X-Client-Id": process.env.NAVPRO_CLIENT_ID || ""
  }
});

function logNavproError(label, error) {
  console.error(`[NavPro] ${label} failed`, {
    status: error.response?.status,
    data: error.response?.data,
    message: error.message
  });
}

function arr(v) {
  return Array.isArray(v) ? v : [];
}

function navproIso(date) {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function timeRange(daysBack) {
  const end = new Date();
  const start = new Date(end.getTime() - daysBack * 24 * 60 * 60 * 1000);

  return {
    start_time: navproIso(start),
    end_time: navproIso(end)
  };
}

function portalToken() {
  const raw = process.env.NAVPRO_PORTAL_TOKEN;
  if (!raw) return "";

  try {
    return JSON.parse(raw);
  } catch {
    return raw.replace(/^"|"$/g, "");
  }
}

export async function queryDrivers() {
  try {
    const { data } = await api.post("/api/driver/query", {
      page: 0,
      size: 100,
      driver_status: "ACTIVE"
    });
    return arr(data.data);
  } catch (error) {
    logNavproError("queryDrivers", error);
    throw error;
  }
}

export async function queryDriverPerformance(driverId) {
  try {
    const { data } = await api.post("/api/driver/performance/query", {
      page: 0,
      page_size: 20,
      driver_id: driverId,
      time_range: timeRange(7)
    });

    return arr(data.data);
  } catch (error) {
    logNavproError(`queryDriverPerformance(${driverId})`, error);
    throw error;
  }
}

export async function queryVehicles() {
  const { data } = await api.post("/api/vehicle/query", {
    page: 0,
    size: 100
  });
  return arr(data.data);
}

export async function queryTracking(driverId) {
  if (driverId == null) return null;

  try {
    const { data } = await api.post("/api/tracking/get/driver-dispatch", {
      driver_id: driverId,
      time_range: timeRange(1)
    });
    return data.data ?? null;
  } catch (error) {
    logNavproError(`queryTracking(${driverId})`, error);
    throw error;
  }
}

export async function queryDriverHos(driverId) {
  const token = portalToken();
  if (!token || driverId == null) {
    return {
      __error: !token ? "Missing NAVPRO_PORTAL_TOKEN" : "Missing driver id"
    };
  }

  try {
    const { data } = await axios.get(
      `${process.env.NAVPRO_COMMAND_BASE_URL || "https://api.truckerpath.com/command-center"}/zuul/driver/detail`,
      {
        params: { driverId },
        timeout: 15000,
        headers: {
          "Content-Type": "application/json",
          "portal-token": token,
          "system-source": "fleet"
        }
      }
    );

    return data?.data?.hos ?? null;
  } catch (error) {
    logNavproError(`queryDriverHos(${driverId})`, error);
    return {
      __error: error.response?.status
        ? `Command Center HOS request failed with ${error.response.status}`
        : error.message
    };
  }
}

export async function queryDocuments() {
  try {
    const { data } = await api.post("/api/document/query", {
      page: 0,
      size: 100
    });
    return arr(data.data);
  } catch (error) {
    logNavproError("queryDocuments", error);
    throw error;
  }
}

export async function queryUsers() {
  const { data } = await api.get("/api/users/get/all");
  return arr(data.data);
}

export async function queryRoutingProfiles() {
  const { data } = await api.get("/api/routing-profile/list");
  return arr(data.data);
}

/**
 * Replace this once you confirm the exact trip list/query endpoint.
 */
export async function queryTrips() {
  try {
    const { data } = await api.post("/api/trip/query", {
      page: 0,
      size: 100
    });
    return arr(data.data);
  } catch (error) {
    logNavproError("queryTrips", error);
    return [];
  }
}

export async function createTrip(payload) {
  const { data } = await api.post("/api/trip/create", payload);
  return data;
}

export async function addDocument(payload) {
  const { data } = await api.post("/api/document/add", payload);
  return data;
}

export async function editDocument(payload) {
  const { data } = await api.post("/api/document/edit", payload);
  return data;
}
