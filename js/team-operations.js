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

  root.TeamOperationsTools = { isAttendanceStatus, formatCsvCell, summarizeAttendance };
})(typeof globalThis !== "undefined" ? globalThis : window);
