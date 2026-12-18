// Volunteer service verification PDF. The PDF is built in the browser with
// base PDF fonts, so it works offline and needs no external PDF library.
(function (root) {
  "use strict";

  const PAGE_WIDTH = 595;
  const PAGE_HEIGHT = 842;
  const MARGIN = 50;

  function pdfText(value) {
    return String(value ?? "")
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/[^\x20-\x7e]/g, "?")
      .replace(/\\/g, "\\\\")
      .replace(/\(/g, "\\(")
      .replace(/\)/g, "\\)");
  }

  function formatDate(value) {
    const date = value instanceof Date ? value : new Date(value || Date.now());
    if (Number.isNaN(date.getTime())) return String(value || "");
    return date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  }

  function formatHours(value) {
    const hours = Number(value);
    if (!Number.isFinite(hours)) return "0";
    return hours.toFixed(2).replace(/\.00$/, "").replace(/(\.\d)0$/, "$1");
  }

  function wrapText(value, maxChars = 95) {
    const words = String(value || "").split(/\s+/).filter(Boolean);
    const lines = [];
    let line = "";
    words.forEach(word => {
      if (!line) {
        line = word;
      } else if (`${line} ${word}`.length <= maxChars) {
        line += ` ${word}`;
      } else {
        lines.push(line);
        line = word;
      }
    });
    if (line) lines.push(line);
    return lines.length ? lines : [""];
  }

  function buildPdfFromPages(pages) {
    const objects = [];
    objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
    objects[2] = `<< /Type /Pages /Kids [${pages.map((_, index) => `${5 + index * 2} 0 R`).join(" ")}] /Count ${pages.length} >>`;
    objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
    objects[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
    pages.forEach((commands, index) => {
      const pageObject = 5 + index * 2;
      const contentObject = pageObject + 1;
      const content = commands.join("\n");
      objects[pageObject] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObject} 0 R >>`;
      objects[contentObject] = `<< /Length ${content.length} >>\nstream\n${content}\nendstream`;
    });

    let output = "%PDF-1.4\n";
    const offsets = [0];
    for (let index = 1; index < objects.length; index += 1) {
      offsets[index] = output.length;
      output += `${index} 0 obj\n${objects[index]}\nendobj\n`;
    }
    const xrefOffset = output.length;
    output += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
    for (let index = 1; index < objects.length; index += 1) {
      output += `${String(offsets[index]).padStart(10, "0")} 00000 n \n`;
    }
    output += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
    return new TextEncoder().encode(output);
  }

  function buildVolunteerProofPdf(data = {}) {
    const pages = [];
    let current = [];
    let y = 0;

    function startPage() {
      current = [];
      pages.push(current);
      y = PAGE_HEIGHT - 60;
    }

    function ensure(space) {
      if (y - space >= 60) return;
      startPage();
      current.push(`BT /F2 9 Tf ${MARGIN} ${y} Td (${pdfText("Christwood School · Volunteer Service Verification (continued)")}) Tj ET`);
      y -= 18;
    }

    function text(value, options = {}) {
      const font = options.font || "F1";
      const size = options.size || 11;
      const gap = options.gap || 16;
      const x = options.x ?? MARGIN;
      ensure(gap);
      current.push(`BT /${font} ${size} Tf ${x} ${y} Td (${pdfText(value)}) Tj ET`);
      y -= gap;
    }

    function rule(gap = 16) {
      ensure(gap);
      current.push(`0.6 w ${MARGIN} ${y + 4} m ${PAGE_WIDTH - MARGIN} ${y + 4} l S`);
      y -= gap;
    }

    function tableHeader() {
      ensure(20);
      current.push(`BT /F2 9 Tf ${MARGIN} ${y} Td (${pdfText("DATE")}) Tj ET`);
      current.push(`BT /F2 9 Tf 135 ${y} Td (${pdfText("EVENT")}) Tj ET`);
      current.push(`BT /F2 9 Tf 390 ${y} Td (${pdfText("ROLE")}) Tj ET`);
      current.push(`BT /F2 9 Tf 525 ${y} Td (${pdfText("HOURS")}) Tj ET`);
      y -= 15;
      rule(8);
    }

    const rows = Array.isArray(data.rows) ? [...data.rows] : [];
    rows.sort((left, right) => String(left.eventDate || "").localeCompare(String(right.eventDate || "")));
    const totalHours = Number(data.totalHours || rows.reduce((sum, row) => sum + Number(row.hours || 0), 0));
    const volunteerName = String(data.volunteerName || "Volunteer");
    const volunteerEmail = String(data.volunteerEmail || "");

    startPage();
    text("CHRISTWOOD SCHOOL", { font: "F2", size: 18, gap: 22 });
    text("Athletics Department", { size: 11, gap: 14 });
    text("No 23, Vengadamangalam Main Road, Ponmar, Chennai 600 048", { size: 9, gap: 12 });
    text("christwood.edu.in", { size: 9, gap: 22 });
    text("VOLUNTEER SERVICE VERIFICATION", { font: "F2", size: 15, gap: 22 });
    text(`Date issued: ${formatDate(data.issuedAt || new Date())}`, { size: 10, gap: 18 });

    wrapText(`This letter confirms that ${volunteerName}${volunteerEmail ? ` (${volunteerEmail})` : ""} contributed ${formatHours(totalHours)} verified volunteer hours to Christwood School Athletics.`, 98)
      .forEach(line => text(line, { size: 10, gap: 13 }));

    y -= 4;
    text(`Volunteer: ${volunteerName}`, { font: "F2", size: 11, gap: 15 });
    if (volunteerEmail) text(`Email: ${volunteerEmail}`, { size: 10, gap: 14 });
    text(`Total verified hours: ${formatHours(totalHours)}`, { font: "F2", size: 11, gap: 20 });

    tableHeader();
    if (!rows.length) {
      text("No completed volunteer shifts are recorded for this letter.", { size: 10, gap: 14 });
    } else {
      rows.forEach(row => {
        ensure(16);
        if (y < 60) tableHeader();
        const date = formatDate(row.eventDate);
        const event = String(row.eventTitle || "Volunteer event").slice(0, 42);
        const role = String(row.role || "—").slice(0, 22);
        current.push(`BT /F1 9 Tf ${MARGIN} ${y} Td (${pdfText(date)}) Tj ET`);
        current.push(`BT /F1 9 Tf 135 ${y} Td (${pdfText(event)}) Tj ET`);
        current.push(`BT /F1 9 Tf 390 ${y} Td (${pdfText(role)}) Tj ET`);
        current.push(`BT /F1 9 Tf 525 ${y} Td (${pdfText(formatHours(row.hours))}) Tj ET`);
        y -= 14;
      });
    }

    y -= 6;
    rule(18);
    text(`Verified by: ${String(data.issuedBy || "Athletics Office")}`, { size: 10, gap: 14 });
    text(`Issued: ${formatDate(data.issuedAt || new Date())}`, { size: 10, gap: 28 });
    text("Authorized signature: ______________________________", { size: 10, gap: 30 });
    text("This letter was generated by the Christwood Athletics Portal for school and service records.", { size: 8, gap: 12 });

    return buildPdfFromPages(pages);
  }

  function safeFileName(value) {
    return String(value || "volunteer")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || "volunteer";
  }

  function pdfFileName(data) {
    return `christwood-volunteer-proof-${safeFileName(data.volunteerName || data.volunteerEmail)}.pdf`;
  }

  function makeFile(data) {
    const bytes = buildVolunteerProofPdf(data);
    if (typeof File !== "function") return null;
    return new File([bytes], pdfFileName(data), { type: "application/pdf" });
  }

  function download(data) {
    const bytes = buildVolunteerProofPdf(data);
    const blob = new Blob([bytes], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = pdfFileName(data);
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function share(data) {
    const file = makeFile(data);
    if (!file || typeof navigator === "undefined" || typeof navigator.share !== "function" || typeof navigator.canShare !== "function" || !navigator.canShare({ files: [file] })) {
      return false;
    }
    try {
      await navigator.share({
        files: [file],
        title: "Christwood volunteer service verification",
        text: `Volunteer service verification for ${data.volunteerName || "volunteer"}.`
      });
      return true;
    } catch (error) {
      if (error?.name === "AbortError") return true;
      return false;
    }
  }

  async function send(data) {
    if (await share(data)) return true;
    download(data);
    if (data.volunteerEmail) {
      const subject = encodeURIComponent("Christwood volunteer service verification");
      const body = encodeURIComponent(`Hello ${data.volunteerName || "Volunteer"},\n\nYour Christwood Athletics volunteer service verification letter has been downloaded. Please attach the PDF to this email before sending.\n\nThank you for supporting Christwood School Athletics.`);
      window.location.href = `mailto:${encodeURIComponent(data.volunteerEmail)}?subject=${subject}&body=${body}`;
    }
    return false;
  }

  root.VolunteerProof = {
    buildVolunteerProofPdf,
    download,
    send,
    share,
    pdfText,
    formatHours,
    pdfFileName
  };
})(typeof window !== "undefined" ? window : globalThis);
