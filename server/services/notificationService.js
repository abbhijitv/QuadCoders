import axios from "axios";

function normalizePhone(phone) {
  if (!phone) return "";
  const trimmed = String(phone).trim();
  if (trimmed.startsWith("+")) return trimmed;

  const digits = trimmed.replace(/\D/g, "");
  const defaultCountryCode = (process.env.TWILIO_DEFAULT_COUNTRY_CODE || "+1").trim();
  const countryCode = defaultCountryCode.startsWith("+")
    ? defaultCountryCode
    : `+${defaultCountryCode}`;

  if (digits.length === 10) return `${countryCode}${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return "";
}

function driverForAlert(alert, drivers) {
  return drivers.find((driver) => String(driver.id) === String(alert.driverId)) ?? null;
}

function alertSubject(alert) {
  const severity = String(alert.severity || "info").toUpperCase();
  return `FleetPulse ${severity} alert: ${alert.type || "driver update"}`;
}

function alertBody(alert, driver, trip) {
  const tripId = trip?.trip_id ?? trip?.id ?? trip?.load_id ?? "current load";
  const pickup = trip?.pickup ?? trip?.origin ?? trip?.pickup_location ?? "pickup";
  const dropoff = trip?.dropoff ?? trip?.destination ?? trip?.delivery_location ?? "drop";

  return [
    `FleetPulse AI alert for ${driver?.name || "driver"}.`,
    alert.message,
    `Load: ${tripId}`,
    `Route: ${pickup} to ${dropoff}`,
    "Please review and update dispatch if action is needed."
  ].join("\n");
}

async function sendTwilioSms(to, body) {
  const {
    TWILIO_ACCOUNT_SID,
    TWILIO_AUTH_TOKEN,
    TWILIO_FROM_PHONE,
    TWILIO_MESSAGING_SERVICE_SID
  } = process.env;

  if (!TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN || (!TWILIO_FROM_PHONE && !TWILIO_MESSAGING_SERVICE_SID)) {
    return {
      channel: "sms",
      status: "skipped",
      reason: "Twilio env vars not configured"
    };
  }

  const params = new URLSearchParams({
    To: to,
    Body: body
  });

  if (TWILIO_MESSAGING_SERVICE_SID) {
    params.append("MessagingServiceSid", TWILIO_MESSAGING_SERVICE_SID);
  } else {
    params.append("From", TWILIO_FROM_PHONE);
  }

  const { data } = await axios.post(
    `https://api.twilio.com/2010-04-01/Accounts/${TWILIO_ACCOUNT_SID}/Messages.json`,
    params,
    {
      auth: {
        username: TWILIO_ACCOUNT_SID,
        password: TWILIO_AUTH_TOKEN
      },
      timeout: 15000
    }
  );

  return {
    channel: "sms",
    status: "submitted",
    provider: "twilio",
    providerId: data.sid,
    providerStatus: data.status,
    to: data.to,
    from: data.from,
    warning:
      "Submitted to Twilio. Carrier delivery still depends on Twilio message status, A2P 10DLC registration, trial account limits, and recipient eligibility."
  };
}

async function sendSendGridEmail(to, subject, body) {
  const {
    SENDGRID_API_KEY,
    ALERT_EMAIL_FROM
  } = process.env;

  if (!SENDGRID_API_KEY || !ALERT_EMAIL_FROM) {
    return { channel: "email", status: "skipped", reason: "SendGrid env vars not configured" };
  }

  const response = await axios.post(
    "https://api.sendgrid.com/v3/mail/send",
    {
      personalizations: [{ to: [{ email: to }] }],
      from: { email: ALERT_EMAIL_FROM },
      subject,
      content: [{ type: "text/plain", value: body }]
    },
    {
      headers: {
        Authorization: `Bearer ${SENDGRID_API_KEY}`,
        "Content-Type": "application/json"
      },
      timeout: 15000
    }
  );

  return {
    channel: "email",
    status: "accepted",
    provider: "sendgrid",
    providerStatus: response.status,
    warning: "Accepted by SendGrid. Inbox delivery can still be affected by spam filtering and sender authentication."
  };
}

async function sendOneAlert(alert, driver, trip) {
  const phone = normalizePhone(driver?.phone);
  const email = driver?.email || "";
  const body = alertBody(alert, driver, trip);
  const subject = alertSubject(alert);
  const results = [];

  if (phone) {
    try {
      results.push(await sendTwilioSms(phone, body));
    } catch (error) {
      results.push({
        channel: "sms",
        status: "failed",
        statusCode: error.response?.status,
        message: error.response?.data?.message || error.message
      });
    }
  } else {
    results.push({ channel: "sms", status: "skipped", reason: "No valid phone on NavPro driver" });
  }

  if (email) {
    try {
      results.push(await sendSendGridEmail(email, subject, body));
    } catch (error) {
      results.push({
        channel: "email",
        status: "failed",
        statusCode: error.response?.status,
        message: error.response?.data?.errors?.[0]?.message || error.message
      });
    }
  } else {
    results.push({ channel: "email", status: "skipped", reason: "No email on NavPro driver" });
  }

  return {
    alert,
    driverId: driver?.id ?? alert.driverId,
    driverName: driver?.name ?? "N/A",
    contact: {
      phone: phone ? `${phone.slice(0, 3)}****${phone.slice(-2)}` : null,
      email: email ? email.replace(/(^.).*(@.*$)/, "$1***$2") : null
    },
    delivery: results
  };
}

export async function sendDriverMessage(driver, trip, message) {
  const alert = {
    type: "driver-message",
    severity: "info",
    role: "dispatcher",
    driverId: driver?.id,
    message: message || "FleetPulse AI test alert. Please confirm you received this message."
  };

  return sendOneAlert(alert, driver, trip);
}

export async function sendProactiveAlerts(alerts, drivers, trip) {
  const results = [];

  for (const alert of alerts) {
    if (alert.dataSource !== "navpro") {
      results.push({
        alert,
        status: "skipped",
        reason: "Alert is not backed by a live NavPro signal"
      });
      continue;
    }

    const driver = driverForAlert(alert, drivers);
    if (!driver) {
      results.push({
        alert,
        status: "skipped",
        reason: "Alert has no matching NavPro driver"
      });
      continue;
    }

    results.push(await sendOneAlert(alert, driver, trip));
  }

  return results;
}
