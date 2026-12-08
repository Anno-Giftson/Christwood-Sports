(function (root) {
  const ATTENDANCE_STATUSES = ["Present", "Tardy", "Excused", "Absent"];

  function isAttendanceStatus(status) {
    return ATTENDANCE_STATUSES.includes(status);
  }

  function formatCsvCell(value) {
    const text = String(value ?? "");
    const safeText = /^[\s\uFEFF]*[=+\-@]/.test(text) ? `'${text}` : text;
    return `"${safeText.replace(/"/g, '""')}"`;
  }

  function summarizeAttendance(roster, practices) {
    return roster.map(student => {
      const email = String(student.email || "").trim().toLowerCase();
      const counts = { present: 0, tardy: 0, excused: 0, absent: 0, unmarked: 0 };

      practices.forEach(practice => {
        const status = practice.attendance?.[email] || "Unmarked";
        if (status === "Present") counts.present++;
        else if (status === "Tardy") counts.tardy++;
        else if (status === "Excused") counts.excused++;
        else if (status === "Absent") counts.absent++;
        else counts.unmarked++;
      });

      const marked = counts.present + counts.tardy + counts.excused + counts.absent;
      return {
        student,
        ...counts,
        percentage: marked === 0 ? null : Math.round(((counts.present + counts.tardy) / marked) * 100)
      };
    });
  }

  const ROSTER_GROUP_NAME_MAX_LENGTH = 40;
  const ROSTER_GROUP_LIMIT = 20;
  const ALL_ROSTER_GROUPS = "all";
  const UNASSIGNED_ROSTER_GROUP = "unassigned";

  function normalizeRosterGroupName(name) {
    return String(name ?? "").replace(/\s+/g, " ").trim();
  }

  function getRosterGroups(team) {
    return (Array.isArray(team?.rosterGroups) ? team.rosterGroups : [])
      .filter(group => group && typeof group.id === "string" && group.id && normalizeRosterGroupName(group.name));
  }

  function validateRosterGroupName(groups, name, excludeGroupId = null) {
    const normalized = normalizeRosterGroupName(name);
    if (!normalized) return { valid: false, error: "Enter a tab name." };
    if (normalized.length > ROSTER_GROUP_NAME_MAX_LENGTH) {
      return { valid: false, error: `Tab names must be ${ROSTER_GROUP_NAME_MAX_LENGTH} characters or fewer.` };
    }
    if ([ALL_ROSTER_GROUPS, UNASSIGNED_ROSTER_GROUP].includes(normalized.toLowerCase())) {
      return { valid: false, error: `"${normalized}" is reserved. Choose another tab name.` };
    }
    const existing = Array.isArray(groups) ? groups : [];
    if (!excludeGroupId && existing.length >= ROSTER_GROUP_LIMIT) {
      return { valid: false, error: `A sport can have up to ${ROSTER_GROUP_LIMIT} roster tabs.` };
    }
    if (existing.some(group => group.id !== excludeGroupId &&
        normalizeRosterGroupName(group.name).toLowerCase() === normalized.toLowerCase())) {
      return { valid: false, error: `A tab named "${normalized}" already exists for this sport.` };
    }
    return { valid: true, name: normalized };
  }

  function toRosterSavePayload(team) {
    const groups = getRosterGroups(team).map(({ id, name }) => ({ id, name: normalizeRosterGroupName(name) }));
    const groupIds = new Set(groups.map(group => group.id));
    const roster = (Array.isArray(team?.roster) ? team.roster : [])
      .filter(player => player && typeof player.email === "string" && player.email.trim())
      .map(({ name, grade, number, position, title, email, groupId }) => ({
        name, grade, number, position, title, email,
        ...(groupId && groupIds.has(groupId) ? { groupId } : {})
      }));
    return { p_team_id: team?.id, p_roster: roster, p_roster_groups: groups, p_expected_version: Number(team?.rosterVersion) || 0 };
  }

  function getRosterGroupEntries(roster, groups, groupId = ALL_ROSTER_GROUPS) {
    const groupIds = new Set((groups || []).map(group => group.id));
    return (Array.isArray(roster) ? roster : [])
      .map((player, index) => ({ player, index }))
      .filter(({ player }) => {
        if (groupId === ALL_ROSTER_GROUPS) return true;
        const assigned = player?.groupId && groupIds.has(player.groupId) ? player.groupId : null;
        return groupId === UNASSIGNED_ROSTER_GROUP ? assigned === null : assigned === groupId;
      });
  }

  root.TeamOperationsTools = {
    isAttendanceStatus,
    formatCsvCell,
    summarizeAttendance,
    ROSTER_GROUP_NAME_MAX_LENGTH,
    ALL_ROSTER_GROUPS,
    UNASSIGNED_ROSTER_GROUP,
    normalizeRosterGroupName,
    getRosterGroups,
    validateRosterGroupName,
    getRosterGroupEntries,
    toRosterSavePayload
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
