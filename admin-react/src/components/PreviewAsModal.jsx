import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "./Icon";
import { loadAdminData } from "../lib/data";

const ROLE_LABELS = {
  COACH: "Coach",
  STUDENT: "Student-Athlete",
  PARENT: "Parent / Guardian"
};

function teamIdOfStudent(student) {
  return student.teamId || (Array.isArray(student.teamIds) ? student.teamIds[0] : "");
}

function studentsForTeam(teams, directory, teamId) {
  const team = teams.find((item) => String(item.id) === String(teamId));
  if (!team) return [];
  const byEmail = new Map();
  (team.roster || []).forEach((player) => {
    const email = String(player?.email || "").trim().toLowerCase();
    if (!email) return;
    const match = directory.find((student) => String(student.email || "").trim().toLowerCase() === email);
    byEmail.set(email, {
      id: match?.id || `preview-student:${email}`,
      name: player.name || match?.name || email,
      email: player.email || match?.email || email,
      grade: player.grade || match?.grade || ""
    });
  });
  directory
    .filter((student) => teamIdOfStudent(student) === team.id || (Array.isArray(student.teamIds) && student.teamIds.includes(team.id)))
    .forEach((student) => {
      const email = String(student.email || "").trim().toLowerCase();
      if (!email || byEmail.has(email)) return;
      byEmail.set(email, {
        id: student.id || `preview-student:${email}`,
        name: student.name || email,
        email: student.email || email,
        grade: student.grade || ""
      });
    });
  return [...byEmail.values()].sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
}

export function PreviewAsModal({ open, onClose }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [teamId, setTeamId] = useState("");
  const [role, setRole] = useState("COACH");
  const [studentEmail, setStudentEmail] = useState("");
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    setLoading(true);
    setError("");
    loadAdminData()
      .then((nextData) => {
        if (!active) return;
        setData(nextData);
        const teams = nextData?.payload?.teams || [];
        setTeamId((current) => current || String(teams[0]?.id || ""));
      })
      .catch((loadError) => {
        if (active) setError(loadError?.message || String(loadError));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    function handleKeyDown(event) {
      if (event.key === "Escape") onCloseRef.current();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  const teams = data?.payload?.teams || [];
  const directory = data?.payload?.studentDirectory || [];
  const students = useMemo(() => studentsForTeam(teams, directory, teamId), [teams, directory, teamId]);
  const team = teams.find((item) => String(item.id) === String(teamId)) || null;
  const student = students.find((item) => item.email === studentEmail) || students[0] || null;

  useEffect(() => {
    if (!students.length) {
      setStudentEmail("");
      return;
    }
    setStudentEmail((current) => students.some((item) => item.email === current) ? current : students[0].email);
  }, [students]);

  if (!open) return null;

  function startPreview() {
    if (!team) return;
    if (role === "STUDENT" && !student) return;
    const params = new URLSearchParams({
      previewRole: role,
      previewTeam: String(team.id),
      previewTeamName: String(team.name || ""),
      previewReturn: window.location.href
    });
    if (role === "COACH") {
      params.set("previewName", team.coach || "Coach Preview");
      params.set("previewEmail", team.email || "coach.preview@christwood.local");
    } else if (role === "STUDENT") {
      params.set("previewStudent", student.email);
      params.set("previewName", student.name || student.email);
      params.set("previewEmail", student.email);
    } else {
      params.set("previewName", "Preview Parent");
      params.set("previewEmail", "preview.parent@christwood.local");
    }
    const target = role === "COACH" ? "./shell.html" : "../index.html";
    const url = `${target}?${params.toString()}`;
    if (role !== "COACH" && window.parent !== window) window.top.location.assign(url);
    else window.location.href = url;
  }

  return (
    <div
      className="settings-overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="settings-dialog preview-as-dialog" role="dialog" aria-modal="true" aria-labelledby="preview-as-title">
        <div className="settings-head">
          <div>
            <p className="eyebrow">AD Preview</p>
            <h2 id="preview-as-title">Preview as</h2>
            <p>Open a sport and role portal exactly as a coach, student, or parent sees it. Preview mode is read-only.</p>
          </div>
          <button className="icon-button" type="button" aria-label="Close Preview as" title="Close" onClick={onClose}>
            <Icon name="close" size={18} />
          </button>
        </div>
        <div className="preview-as-body">
          {loading ? (
            <div className="settings-loading" role="status">
              <span className="spinner" />
              <span>Loading sports and rosters…</span>
            </div>
          ) : error ? (
            <div className="frame-error">
              <Icon name="alert" size={18} />
              <span>{error}</span>
            </div>
          ) : (
            <>
              <label className="preview-field">
                <span>Sport</span>
                <select value={teamId} onChange={(event) => setTeamId(event.target.value)}>
                  {teams.length ? teams.map((item) => (
                    <option key={item.id} value={item.id}>{item.name || "Program"}{item.season ? ` · ${item.season}` : ""}</option>
                  )) : <option value="">No sports available</option>}
                </select>
              </label>
              <label className="preview-field">
                <span>View as</span>
                <select value={role} onChange={(event) => setRole(event.target.value)}>
                  {Object.entries(ROLE_LABELS).map(([key, label]) => (
                    <option key={key} value={key}>{label}</option>
                  ))}
                </select>
              </label>
              {role === "STUDENT" ? (
                <label className="preview-field">
                  <span>Student</span>
                  <select value={studentEmail} onChange={(event) => setStudentEmail(event.target.value)}>
                    {students.length ? students.map((item) => (
                      <option key={item.email} value={item.email}>{item.name}{item.grade ? ` · Grade ${item.grade}` : ""}</option>
                    )) : <option value="">No athletes on this roster</option>}
                  </select>
                  <small>{students.length ? `${students.length} athlete${students.length === 1 ? "" : "s"} available for this sport.` : "Add athletes in Roster & Player Info before previewing a student."}</small>
                </label>
              ) : null}
              {role === "PARENT" ? (
                <p className="preview-note">Parent preview uses a sample family so no real student name or contact is shown.</p>
              ) : null}
              <p className="preview-note">Preview mode swaps your session temporarily and blocks every save. Your AD session is restored when you exit.</p>
              <div className="preview-as-actions">
                <button className="button button-ghost" type="button" onClick={onClose}>Cancel</button>
                <button className="button button-primary" type="button" onClick={startPreview} disabled={!team || (role === "STUDENT" && !student)}>
                  Start preview
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
