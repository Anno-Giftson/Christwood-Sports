export function studentName(row) {
  return (
    row?.student_name ||
    row?.athlete_name ||
    row?.full_name ||
    row?.name ||
    row?.student_email ||
    row?.email ||
    "Unnamed athlete"
  );
}

export function studentEmail(row) {
  return String(row?.student_email || row?.athlete_email || row?.email || "").toLowerCase();
}

export function teamIdOf(row) {
  return row?.team_id || row?.teamId || row?.program_id || "";
}

export function mediaAllowed(row) {
  const value = row?.media_consent ?? row?.media_release ?? row?.photo_consent ?? row?.photo_release;
  if (typeof value === "boolean") return value;
  if (value == null || value === "") return true;
  return !["no", "false", "withheld", "denied", "declined", "0", "n"].includes(
    String(value).trim().toLowerCase()
  );
}

export function physicalState(row) {
  const raw =
    row?.physical_status ||
    row?.physical_state ||
    row?.medical_status ||
    row?.physical ||
    row?.physical_expires_on ||
    row?.physical_expiration ||
    "";
  const value = String(raw).trim().toLowerCase();
  if (!value) return "Not recorded";
  if (["valid", "current", "cleared", "approved", "complete", "completed"].includes(value)) return "Current";
  if (["expired", "lapsed"].includes(value)) return "Expired";
  if (["pending", "missing", "awaiting", "submitted", "in review", "in_review"].includes(value)) return "Pending";
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) {
    return value < new Date().toISOString().slice(0, 10) ? "Expired" : "Current";
  }
  return raw;
}

export function eligibilityState(row) {
  const raw = row?.eligibility_status || row?.status || row?.clearance_status || "";
  return raw ? String(raw) : "Not recorded";
}

export function needsAttention(row) {
  const physical = physicalState(row).toLowerCase();
  const eligibility = eligibilityState(row).toLowerCase();
  return (
    !mediaAllowed(row) ||
    physical === "expired" ||
    physical === "pending" ||
    physical === "not recorded" ||
    ["pending", "incomplete", "missing", "not eligible", "hold"].some((value) => eligibility.includes(value))
  );
}
