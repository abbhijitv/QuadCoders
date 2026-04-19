const now = new Date();
const inHours = (hours) => new Date(now.getTime() + hours * 60 * 60 * 1000).toISOString();

export const demoTrips = [
  {
    trip_id: "FP-DEMO-1042",
    load_id: "LD-1042",
    origin: "Phoenix, AZ",
    destination: "Ontario, CA",
    pickup: "Phoenix, AZ",
    dropoff: "Ontario, CA",
    pickupLat: 33.4484,
    pickupLng: -112.074,
    dropoffLat: 34.0633,
    dropoffLng: -117.6509,
    miles: 336,
    distance: 336,
    revenue: 1850,
    pickupWindow: inHours(3),
    deliveryWindow: inHours(12),
    route: "I-10 W",
    customer: "Southwest Retail DC",
    weight_lbs: 32800
  }
];

export const demoDocs = [
  {
    document_id: "DOC-DEMO-BOL-1042",
    type: "BOL",
    status: "missing",
    trip_id: "FP-DEMO-1042",
    driver_id: "demo-driver-1"
  },
  {
    document_id: "DOC-DEMO-POD-1042",
    type: "POD",
    status: "pending",
    trip_id: "FP-DEMO-1042",
    driver_id: "demo-driver-2"
  }
];

export const demoDrivers = [
  {
    driver_id: "demo-driver-1",
    basic_info: {
      driver_first_name: "Shashwat",
      driver_last_name: "Rao Balaji",
      work_status: "AVAILABLE",
      driver_phone_number: "555-0101",
      driver_email: "shashwat@example.com"
    },
    driver_location: {
      last_known_location: "Buckeye, AZ",
      latitude: 33.3703,
      longitude: -112.5838,
      latest_update: now.toISOString()
    }
  },
  {
    driver_id: "demo-driver-2",
    basic_info: {
      driver_first_name: "Swetha",
      driver_last_name: "Sridharan",
      work_status: "AVAILABLE",
      driver_phone_number: "555-0102",
      driver_email: "swetha@example.com"
    },
    driver_location: {
      last_known_location: "Chandler, AZ",
      latitude: 33.3062,
      longitude: -111.8413,
      latest_update: now.toISOString()
    }
  },
  {
    driver_id: "demo-driver-3",
    basic_info: {
      driver_first_name: "Maya",
      driver_last_name: "Patel",
      work_status: "ON_DUTY",
      driver_phone_number: "555-0103",
      driver_email: "maya@example.com"
    },
    driver_location: {
      last_known_location: "Tucson, AZ",
      latitude: 32.2226,
      longitude: -110.9747,
      latest_update: now.toISOString()
    }
  }
];

const demoSignals = [
  {
    perf: {
      hos_remaining_hours: 8.4,
      fatigue_risk: 0.18,
      safety_score: 96,
      fuel_efficiency_mpg: 8.7
    },
    tracking: {
      miles_from_pickup: 18,
      latitude: 33.3703,
      longitude: -112.5838,
      current_eta_delay_minutes: 0,
      route_deviation_miles: 0
    },
    hos: {
      driverConnectedEld: false,
      driveRemainingDuration: "8:24",
      shiftRemainingDuration: "11:10",
      cycle: "52:30",
      cycleRule: "70hr/8day",
      source: "demo-fallback"
    }
  },
  {
    perf: {
      hos_remaining_hours: 5.8,
      fatigue_risk: 0.35,
      safety_score: 91,
      fuel_efficiency_mpg: 7.9
    },
    tracking: {
      miles_from_pickup: 42,
      latitude: 33.3062,
      longitude: -111.8413,
      current_eta_delay_minutes: 14,
      route_deviation_miles: 1.2
    },
    hos: {
      driverConnectedEld: false,
      driveRemainingDuration: "5:48",
      shiftRemainingDuration: "8:05",
      cycle: "44:15",
      cycleRule: "70hr/8day",
      source: "demo-fallback"
    }
  },
  {
    perf: {
      hos_remaining_hours: 1.6,
      fatigue_risk: 0.82,
      safety_score: 77,
      fuel_efficiency_mpg: 6.8
    },
    tracking: {
      miles_from_pickup: 23,
      latitude: 32.2226,
      longitude: -110.9747,
      current_eta_delay_minutes: 46,
      route_deviation_miles: 7.4
    },
    hos: {
      driverConnectedEld: false,
      driveRemainingDuration: "1:36",
      shiftRemainingDuration: "2:05",
      cycle: "18:40",
      cycleRule: "70hr/8day",
      source: "demo-fallback"
    }
  }
];

export function demoSignalFor(index = 0) {
  return demoSignals[index % demoSignals.length];
}

export function isEmptyPayload(value) {
  return value == null || (Array.isArray(value) && value.length === 0);
}
