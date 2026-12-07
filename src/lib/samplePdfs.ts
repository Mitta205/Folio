import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

export interface SamplePdfDefinition {
  id: string;
  title: string;
  subtitle: string;
  pages: number;
  category: string;
}

export const SAMPLE_PDF_CATALOG: SamplePdfDefinition[] = [
  {
    id: 'sample-proposal',
    title: 'Q3 Enterprise Cloud Proposal',
    subtitle: 'Executive brief, pricing schedule, and client sign-off',
    pages: 3,
    category: 'Business Proposal',
  },
  {
    id: 'sample-agreement',
    title: 'Master Services Agreement',
    subtitle: 'Commercial legal terms, billing clauses, and dual signature block',
    pages: 2,
    category: 'Legal Contract',
  },
  {
    id: 'sample-spec',
    title: 'Atlas Studio Design Specification',
    subtitle: 'Editorial product brief, architecture notes, and release milestones',
    pages: 2,
    category: 'Product Spec',
  },
];

function wrapLines(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    if (!current) {
      current = w;
    } else if ((current + ' ' + w).length <= maxChars) {
      current += ' ' + w;
    } else {
      lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export async function generateSamplePdfBytes(sampleId: string): Promise<Uint8Array> {
  switch (sampleId) {
    case 'sample-agreement':
      return buildServicesAgreementPdf();
    case 'sample-spec':
      return buildProductSpecPdf();
    case 'sample-proposal':
    default:
      return buildEnterpriseProposalPdf();
  }
}

async function buildEnterpriseProposalPdf(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const sans = await pdf.embedFont(StandardFonts.Helvetica);
  const sansBold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const sansItalic = await pdf.embedFont(StandardFonts.HelveticaOblique);
  const mono = await pdf.embedFont(StandardFonts.Courier);

  const W = 612;
  const H = 792;

  // --- PAGE 1 ---
  const p1 = pdf.addPage([W, H]);

  // Deep navy studio banner
  p1.drawRectangle({ x: 0, y: H - 156, width: W, height: 156, color: rgb(0.08, 0.14, 0.28) });
  p1.drawText('MERIDIAN INFRASTRUCTURE GROUP', {
    x: 52,
    y: H - 54,
    size: 9,
    font: sansBold,
    color: rgb(0.65, 0.76, 0.94),
  });
  p1.drawText('Q3 Enterprise Cloud Modernization Proposal', {
    x: 52,
    y: H - 92,
    size: 22,
    font: sansBold,
    color: rgb(1, 1, 1),
  });
  p1.drawText('Prepared for Northstar Logistics Holdings  |  Document Ref: MIG-2026-084', {
    x: 52,
    y: H - 122,
    size: 10.5,
    font: sans,
    color: rgb(0.84, 0.89, 0.96),
  });

  // Metadata strip on tinted light band
  p1.drawRectangle({ x: 52, y: H - 236, width: W - 104, height: 56, color: rgb(0.95, 0.96, 0.98) });
  p1.drawText('Prepared By', { x: 68, y: H - 200, size: 8.5, font: sansBold, color: rgb(0.38, 0.43, 0.52) });
  p1.drawText('Elena Vance, Principal Architect', { x: 68, y: H - 218, size: 10.5, font: sans, color: rgb(0.09, 0.12, 0.18) });

  p1.drawText('Submission Date', { x: 268, y: H - 200, size: 8.5, font: sansBold, color: rgb(0.38, 0.43, 0.52) });
  p1.drawText('September 14, 2026', { x: 268, y: H - 218, size: 10.5, font: sans, color: rgb(0.09, 0.12, 0.18) });

  p1.drawText('Proposal Validity', { x: 432, y: H - 200, size: 8.5, font: sansBold, color: rgb(0.38, 0.43, 0.52) });
  p1.drawText('60 Calendar Days', { x: 432, y: H - 218, size: 10.5, font: sans, color: rgb(0.09, 0.12, 0.18) });

  // Executive Summary
  p1.drawText('1. Executive Summary', { x: 52, y: H - 284, size: 15, font: sansBold, color: rgb(0.09, 0.15, 0.30) });

  const para1 =
    'Northstar Logistics operates seventeen regional distribution hubs relying on legacy on-premise database clusters. Over the past twelve months, peak holiday freight routing caused intermittent latency spikes exceeding four seconds during morning dispatch windows.';
  const para2 =
    'Meridian proposes a phased zero-downtime migration to a multi-region containerized architecture. Our approach preserves existing warehouse ERP integrations while cutting infrastructure overhead by an estimated 34 percent and establishing automated failover across two availability zones.';

  let y = H - 312;
  for (const line of wrapLines(para1, 82)) {
    p1.drawText(line, { x: 52, y, size: 11, font: sans, color: rgb(0.16, 0.20, 0.26) });
    y -= 17;
  }
  y -= 10;
  for (const line of wrapLines(para2, 82)) {
    p1.drawText(line, { x: 52, y, size: 11, font: sans, color: rgb(0.16, 0.20, 0.26) });
    y -= 17;
  }

  // Highlighted Callout Box
  y -= 18;
  p1.drawRectangle({ x: 52, y: y - 72, width: W - 104, height: 84, color: rgb(0.94, 0.96, 1.0) });
  p1.drawText('Key Delivery Commitment', {
    x: 68,
    y: y - 14,
    size: 11,
    font: sansBold,
    color: rgb(0.11, 0.31, 0.85),
  });
  const calloutLines = wrapLines(
    'All cutover rehearsals occur during scheduled Sunday maintenance windows. Production telemetry is verified for 14 consecutive days before legacy hardware decommissioning begins.',
    76
  );
  let cy = y - 34;
  for (const line of calloutLines) {
    p1.drawText(line, { x: 68, y: cy, size: 10.5, font: sans, color: rgb(0.14, 0.22, 0.38) });
    cy -= 15.5;
  }

  // Strategic Objectives
  y -= 110;
  p1.drawText('2. Core Migration Objectives', { x: 52, y, size: 15, font: sansBold, color: rgb(0.09, 0.15, 0.30) });
  y -= 28;
  const bullets = [
    'Reduce dispatch API p95 response latency from 4,100 ms to under 180 ms globally.',
    'Eliminate single-region database bottlenecks with automated read-replica scaling.',
    'Standardize observability dashboards, alerting policies, and SOC 2 audit logging.',
    'Train internal Northstar SRE staff through paired operational runbook workshops.',
  ];
  for (const b of bullets) {
    p1.drawText(`-  ${b}`, { x: 62, y, size: 10.5, font: sans, color: rgb(0.16, 0.20, 0.26) });
    y -= 21;
  }

  // Footer P1
  p1.drawLine({ start: { x: 52, y: 54 }, end: { x: W - 52, y: 54 }, thickness: 0.75, color: rgb(0.84, 0.86, 0.90) });
  p1.drawText('Meridian Infrastructure Group — Confidential Proposal', { x: 52, y: 36, size: 8.5, font: sansItalic, color: rgb(0.45, 0.50, 0.58) });
  p1.drawText('Page 1 of 3', { x: W - 102, y: 36, size: 8.5, font: mono, color: rgb(0.45, 0.50, 0.58) });

  // --- PAGE 2: Investment & Schedule ---
  const p2 = pdf.addPage([W, H]);
  p2.drawText('3. Investment & Phase Breakdown', { x: 52, y: H - 68, size: 16, font: sansBold, color: rgb(0.09, 0.15, 0.30) });
  p2.drawText('All pricing is fixed-fee based on the agreed discovery scope and excludes third-party cloud hosting.', {
    x: 52,
    y: H - 92,
    size: 10.5,
    font: sans,
    color: rgb(0.32, 0.37, 0.45),
  });

  // Table header
  const tableTop = H - 134;
  p2.drawRectangle({ x: 52, y: tableTop - 28, width: W - 104, height: 28, color: rgb(0.11, 0.17, 0.31) });
  p2.drawText('Phase & Deliverable', { x: 64, y: tableTop - 18, size: 9.5, font: sansBold, color: rgb(1, 1, 1) });
  p2.drawText('Duration', { x: 356, y: tableTop - 18, size: 9.5, font: sansBold, color: rgb(1, 1, 1) });
  p2.drawText('Fee (USD)', { x: 472, y: tableTop - 18, size: 9.5, font: sansBold, color: rgb(1, 1, 1) });

  const rows = [
    ['Phase 1: Infrastructure Audit & Blueprint', '3 Weeks', '$28,500'],
    ['Phase 2: Multi-Region Kubernetes Foundation', '5 Weeks', '$64,000'],
    ['Phase 3: Zero-Downtime Database Cutover', '4 Weeks', '$52,000'],
    ['Phase 4: Observability & Team Enablement', '2 Weeks', '$19,500'],
  ];

  let ry = tableTop - 28;
  rows.forEach((row, idx) => {
    ry -= 34;
    if (idx % 2 === 1) {
      p2.drawRectangle({ x: 52, y: ry, width: W - 104, height: 34, color: rgb(0.96, 0.97, 0.99) });
    }
    p2.drawLine({ start: { x: 52, y: ry }, end: { x: W - 52, y: ry }, thickness: 0.6, color: rgb(0.86, 0.88, 0.92) });
    p2.drawText(row[0], { x: 64, y: ry + 12, size: 10.5, font: sans, color: rgb(0.12, 0.15, 0.22) });
    p2.drawText(row[1], { x: 356, y: ry + 12, size: 10.5, font: sans, color: rgb(0.28, 0.33, 0.42) });
    p2.drawText(row[2], { x: 472, y: ry + 12, size: 10.5, font: mono, color: rgb(0.09, 0.12, 0.18) });
  });

  // Total row
  ry -= 38;
  p2.drawRectangle({ x: 52, y: ry, width: W - 104, height: 38, color: rgb(0.93, 0.95, 0.99) });
  p2.drawText('Total Fixed Engagement Investment', { x: 64, y: ry + 14, size: 11, font: sansBold, color: rgb(0.09, 0.15, 0.30) });
  p2.drawText('14 Weeks', { x: 356, y: ry + 14, size: 10.5, font: sansBold, color: rgb(0.09, 0.15, 0.30) });
  p2.drawText('$164,000', { x: 472, y: ry + 14, size: 11.5, font: mono, color: rgb(0.11, 0.31, 0.85) });

  // Billing notes
  const p2NotesY = ry - 48;
  p2.drawText('4. Payment Schedule & Assumptions', { x: 52, y: p2NotesY, size: 14, font: sansBold, color: rgb(0.09, 0.15, 0.30) });
  const notesText =
    'Invoices are issued at 30 percent upon contract execution, 40 percent upon staging sign-off at the completion of Phase 2, and the final 30 percent following production verification. Any out-of-scope custom ERP connector requests will be estimated separately via written change order.';
  let ny = p2NotesY - 26;
  for (const line of wrapLines(notesText, 82)) {
    p2.drawText(line, { x: 52, y: ny, size: 11, font: sans, color: rgb(0.16, 0.20, 0.26) });
    ny -= 17;
  }

  p2.drawLine({ start: { x: 52, y: 54 }, end: { x: W - 52, y: 54 }, thickness: 0.75, color: rgb(0.84, 0.86, 0.90) });
  p2.drawText('Meridian Infrastructure Group — Confidential Proposal', { x: 52, y: 36, size: 8.5, font: sansItalic, color: rgb(0.45, 0.50, 0.58) });
  p2.drawText('Page 2 of 3', { x: W - 102, y: 36, size: 8.5, font: mono, color: rgb(0.45, 0.50, 0.58) });

  // --- PAGE 3: Authorization & Sign-Off ---
  const p3 = pdf.addPage([W, H]);
  p3.drawText('5. Client Authorization & Acceptance', { x: 52, y: H - 68, size: 16, font: sansBold, color: rgb(0.09, 0.15, 0.30) });
  const authText =
    'By signing below, the authorized representative of Northstar Logistics Holdings accepts the scope, delivery timeline, and fixed-fee investment detailed in this proposal. Upon receipt of a countersigned copy, Meridian will schedule the Phase 1 technical kickoff within five business days.';
  let ay = H - 102;
  for (const line of wrapLines(authText, 82)) {
    p3.drawText(line, { x: 52, y: ay, size: 11, font: sans, color: rgb(0.16, 0.20, 0.26) });
    ay -= 17;
  }

  // Two clean signature blocks
  const sigTop = H - 240;
  p3.drawRectangle({ x: 52, y: sigTop - 150, width: 240, height: 150, borderColor: rgb(0.84, 0.86, 0.90), borderWidth: 1, color: rgb(0.99, 0.99, 1) });
  p3.drawText('CLIENT ACCEPTANCE', { x: 68, y: sigTop - 24, size: 8.5, font: sansBold, color: rgb(0.38, 0.43, 0.52) });
  p3.drawText('Northstar Logistics Holdings', { x: 68, y: sigTop - 42, size: 10.5, font: sansBold, color: rgb(0.09, 0.12, 0.18) });
  p3.drawLine({ start: { x: 68, y: sigTop - 104 }, end: { x: 274, y: sigTop - 104 }, thickness: 0.75, color: rgb(0.65, 0.70, 0.78) });
  p3.drawText('Authorized Signature & Date', { x: 68, y: sigTop - 120, size: 8.5, font: sans, color: rgb(0.45, 0.50, 0.58) });

  p3.drawRectangle({ x: 320, y: sigTop - 150, width: 240, height: 150, borderColor: rgb(0.84, 0.86, 0.90), borderWidth: 1, color: rgb(0.99, 0.99, 1) });
  p3.drawText('PROVIDER ACCEPTANCE', { x: 336, y: sigTop - 24, size: 8.5, font: sansBold, color: rgb(0.38, 0.43, 0.52) });
  p3.drawText('Meridian Infrastructure Group', { x: 336, y: sigTop - 42, size: 10.5, font: sansBold, color: rgb(0.09, 0.12, 0.18) });
  p3.drawLine({ start: { x: 336, y: sigTop - 104 }, end: { x: 542, y: sigTop - 104 }, thickness: 0.75, color: rgb(0.65, 0.70, 0.78) });
  p3.drawText('Elena Vance — Principal Architect', { x: 336, y: sigTop - 120, size: 8.5, font: sans, color: rgb(0.45, 0.50, 0.58) });

  p3.drawLine({ start: { x: 52, y: 54 }, end: { x: W - 52, y: 54 }, thickness: 0.75, color: rgb(0.84, 0.86, 0.90) });
  p3.drawText('Meridian Infrastructure Group — Confidential Proposal', { x: 52, y: 36, size: 8.5, font: sansItalic, color: rgb(0.45, 0.50, 0.58) });
  p3.drawText('Page 3 of 3', { x: W - 102, y: 36, size: 8.5, font: mono, color: rgb(0.45, 0.50, 0.58) });

  return pdf.save();
}

async function buildServicesAgreementPdf(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const serif = await pdf.embedFont(StandardFonts.TimesRoman);
  const serifBold = await pdf.embedFont(StandardFonts.TimesRomanBold);
  const serifItalic = await pdf.embedFont(StandardFonts.TimesRomanItalic);

  const W = 612;
  const H = 792;

  const p1 = pdf.addPage([W, H]);
  p1.drawText('MASTER SERVICES AGREEMENT', { x: 172, y: H - 72, size: 18, font: serifBold, color: rgb(0.10, 0.12, 0.16) });
  p1.drawLine({ start: { x: 64, y: H - 86 }, end: { x: W - 64, y: H - 86 }, thickness: 1.2, color: rgb(0.16, 0.18, 0.22) });

  let y = H - 118;
  const intro =
    'This Master Services Agreement (the "Agreement") is entered into as of October 1, 2026, by and between Aldergrove Consulting LLC, a Delaware limited liability company ("Provider"), and Veridian Manufacturing Corp., an Illinois corporation ("Client").';
  for (const line of wrapLines(intro, 80)) {
    p1.drawText(line, { x: 64, y, size: 11.5, font: serif, color: rgb(0.12, 0.14, 0.18) });
    y -= 18;
  }

  const sections = [
    {
      title: '1. Scope of Professional Services',
      body: 'Provider shall perform the consulting, engineering, and advisory services set forth in one or more mutually executed Statements of Work referencing this Agreement. Provider shall allocate qualified personnel and apply commercially reasonable industry standards in delivering all project milestones.',
    },
    {
      title: '2. Compensation and Invoicing',
      body: 'Client shall pay Provider the fees specified in each Statement of Work within thirty (30) calendar days of receiving an undisputed invoice. Approved travel and out-of-pocket expenses shall be billed at actual cost with itemized documentation attached.',
    },
    {
      title: '3. Intellectual Property Ownership',
      body: 'Upon full payment of all applicable fees, all custom deliverables created exclusively for Client under a Statement of Work shall become the sole property of Client. Provider retains ownership of pre-existing methodologies, libraries, and generic tools.',
    },
    {
      title: '4. Confidentiality Obligations',
      body: 'Each party agrees to hold the other party\'s proprietary technical, financial, and business information in strict confidence for a period of three (3) years following termination of this Agreement and to use such information solely for fulfilling obligations hereunder.',
    },
  ];

  y -= 14;
  for (const sec of sections) {
    p1.drawText(sec.title, { x: 64, y, size: 12.5, font: serifBold, color: rgb(0.08, 0.10, 0.14) });
    y -= 20;
    for (const line of wrapLines(sec.body, 80)) {
      p1.drawText(line, { x: 64, y, size: 11.5, font: serif, color: rgb(0.14, 0.16, 0.20) });
      y -= 17.5;
    }
    y -= 14;
  }

  p1.drawText('Page 1 of 2', { x: 280, y: 42, size: 9.5, font: serifItalic, color: rgb(0.42, 0.45, 0.50) });

  const p2 = pdf.addPage([W, H]);
  let y2 = H - 78;
  p2.drawText('5. Term and Termination', { x: 64, y: y2, size: 12.5, font: serifBold, color: rgb(0.08, 0.10, 0.14) });
  y2 -= 22;
  const termBody =
    'This Agreement remains in effect for an initial term of twelve (12) months and renews automatically for successive annual periods unless either party provides thirty (30) days prior written notice of non-renewal. Either party may terminate for material breach if uncured fifteen (15) days after written notice.';
  for (const line of wrapLines(termBody, 80)) {
    p2.drawText(line, { x: 64, y: y2, size: 11.5, font: serif, color: rgb(0.14, 0.16, 0.20) });
    y2 -= 17.5;
  }

  y2 -= 28;
  p2.drawText('IN WITNESS WHEREOF, the parties have executed this Agreement as of the Effective Date:', {
    x: 64,
    y: y2,
    size: 11.5,
    font: serifItalic,
    color: rgb(0.14, 0.16, 0.20),
  });

  y2 -= 60;
  p2.drawText('ALDERGROVE CONSULTING LLC', { x: 64, y: y2, size: 10.5, font: serifBold, color: rgb(0.10, 0.12, 0.16) });
  p2.drawText('VERIDIAN MANUFACTURING CORP.', { x: 332, y: y2, size: 10.5, font: serifBold, color: rgb(0.10, 0.12, 0.16) });

  y2 -= 64;
  p2.drawLine({ start: { x: 64, y: y2 }, end: { x: 268, y: y2 }, thickness: 0.8, color: rgb(0.25, 0.28, 0.34) });
  p2.drawLine({ start: { x: 332, y: y2 }, end: { x: 536, y: y2 }, thickness: 0.8, color: rgb(0.25, 0.28, 0.34) });

  y2 -= 18;
  p2.drawText('Name: Marcus Holloway, Managing Partner', { x: 64, y: y2, size: 10, font: serif, color: rgb(0.25, 0.28, 0.34) });
  p2.drawText('Name: Claire Bennett, VP Operations', { x: 332, y: y2, size: 10, font: serif, color: rgb(0.25, 0.28, 0.34) });

  p2.drawText('Page 2 of 2', { x: 280, y: 42, size: 9.5, font: serifItalic, color: rgb(0.42, 0.45, 0.50) });

  return pdf.save();
}

async function buildProductSpecPdf(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const sans = await pdf.embedFont(StandardFonts.Helvetica);
  const sansBold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const mono = await pdf.embedFont(StandardFonts.Courier);

  const W = 612;
  const H = 792;

  const p1 = pdf.addPage([W, H]);
  p1.drawText('ATLAS HARDWARE STUDIO  /  SPECIFICATION 4.2', {
    x: 52,
    y: H - 58,
    size: 9,
    font: mono,
    color: rgb(0.35, 0.40, 0.48),
  });
  p1.drawText('Acoustic Field Recorder — Mechanical & Firmware Brief', {
    x: 52,
    y: H - 92,
    size: 20,
    font: sansBold,
    color: rgb(0.08, 0.10, 0.15),
  });
  p1.drawLine({ start: { x: 52, y: H - 108 }, end: { x: W - 52, y: H - 108 }, thickness: 1, color: rgb(0.85, 0.87, 0.91) });

  let y = H - 140;
  p1.drawText('Product Overview', { x: 52, y, size: 13.5, font: sansBold, color: rgb(0.11, 0.31, 0.85) });
  y -= 24;
  const overview =
    'The Atlas Field Recorder is a dual-channel 32-bit float audio capture unit milled from bead-blasted 6061 aluminum. Engineered for documentary sound mixers and acoustic researchers, it achieves a -131 dBu equivalent input noise floor while running fourteen hours on two AA lithium cells.';
  for (const line of wrapLines(overview, 82)) {
    p1.drawText(line, { x: 52, y, size: 11, font: sans, color: rgb(0.16, 0.20, 0.26) });
    y -= 17;
  }

  y -= 22;
  p1.drawText('Hardware Target Matrix', { x: 52, y, size: 13.5, font: sansBold, color: rgb(0.11, 0.31, 0.85) });
  y -= 28;

  const specs = [
    ['Chassis Dimensions', '118 mm x 64 mm x 22 mm (182 g net weight)'],
    ['Preamp Architecture', 'Dual discrete Class-A input stage with +48V phantom power'],
    ['Sample Rate Support', '48 kHz / 96 kHz / 192 kHz at 32-bit floating point'],
    ['Storage Interface', 'Dual redundant UHS-II SDXC slots with real-time mirroring'],
    ['Timecode Generator', 'Temperature-compensated crystal oscillator (< 0.2 ppm drift)'],
  ];

  for (let i = 0; i < specs.length; i++) {
    if (i % 2 === 0) {
      p1.drawRectangle({ x: 52, y: y - 8, width: W - 104, height: 28, color: rgb(0.96, 0.97, 0.98) });
    }
    p1.drawText(specs[i][0], { x: 64, y: y + 2, size: 10, font: sansBold, color: rgb(0.14, 0.17, 0.23) });
    p1.drawText(specs[i][1], { x: 220, y: y + 2, size: 10, font: mono, color: rgb(0.22, 0.26, 0.34) });
    y -= 30;
  }

  p1.drawText('Page 1 of 2', { x: W - 102, y: 36, size: 8.5, font: mono, color: rgb(0.45, 0.50, 0.58) });

  const p2 = pdf.addPage([W, H]);
  p2.drawText('Firmware Release Milestones', { x: 52, y: H - 72, size: 15, font: sansBold, color: rgb(0.08, 0.10, 0.15) });
  let y2 = H - 106;
  const body2 =
    'Engineering Verification Test (EVT) units will run Firmware 0.9 featuring USB-C class-compliant audio interface mode, high-contrast sunlight-readable OLED metering, and instantaneous metadata tagging via rotary encoder click.';
  for (const line of wrapLines(body2, 82)) {
    p2.drawText(line, { x: 52, y: y2, size: 11, font: sans, color: rgb(0.16, 0.20, 0.26) });
    y2 -= 17;
  }

  p2.drawText('Page 2 of 2', { x: W - 102, y: 36, size: 8.5, font: mono, color: rgb(0.45, 0.50, 0.58) });

  return pdf.save();
}
