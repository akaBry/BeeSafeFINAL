import { NextRequest, NextResponse } from "next/server";

type FacilityOption = {
  facilityName: string;
  licenseId: string;
};

const ELDERLY_FACILITY_PATTERNS = [
  "nursing home",
  "nursing facility",
  "skilled nursing",
  "home for the aged",
  "elderly",
  "assisted living",
  "long-term care",
  "long term care",
];

function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (ch === "," && !inQuotes) {
      fields.push(current.trim());
      current = "";
      continue;
    }

    current += ch;
  }

  fields.push(current.trim());
  return fields;
}

function normalizeCsvCell(value: string): string {
  const trimmed = value.trim();
  // Some exports wrap values as ="..." for spreadsheet safety.
  const formulaWrapped = trimmed.match(/^="(.*)"$/);
  if (formulaWrapped) return formulaWrapped[1].trim();
  return trimmed.replace(/^"+|"+$/g, "").trim();
}

function findColumnIndex(
  headers: string[],
  preferred: string[],
  fallbackIncludes: string[],
): number {
  for (const exact of preferred) {
    const idx = headers.findIndex((h) => h === exact);
    if (idx >= 0) return idx;
  }
  return headers.findIndex((h) =>
    fallbackIncludes.some((needle) => h.includes(needle)),
  );
}

function looksLikeName(value: string): boolean {
  if (!value) return false;
  // Mostly digits/codes => probably not a human-readable facility name.
  if (/^[A-Z0-9\-\/]+$/.test(value) && !/[A-Za-z]{2,}/.test(value)) return false;
  return true;
}

function isElderlyCareFacility(haystack: string): boolean {
  const normalized = haystack.toLowerCase();
  return ELDERLY_FACILITY_PATTERNS.some((pattern) =>
    normalized.includes(pattern),
  );
}

function buildDownloadCsvUrl(search: string) {
  const params = new URLSearchParams({
    addrCity: "",
    addrCounty: "Any",
    addrZipcode: "",
    address: "",
    authorityCode: "0",
    licenseNo: "",
    licenseStatus: "0",
    licenseType: "0",
    licenseeEntity: search.trim(),
    oldLicenseNo: "",
    sortColumn: "Facility/DBA Name",
    sortDirection: "ascending",
    sortName: "",
  });

  return `https://statelicensing.apps.lara.state.mi.us/home/downloadCsv?${params.toString()}`;
}

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get("q") ?? "";

  try {
    const res = await fetch(buildDownloadCsvUrl(q), {
      method: "GET",
      redirect: "follow",
      headers: {
        "User-Agent": "beesafe-license-checker/1.0",
        Accept: "text/csv,text/plain,*/*",
      },
      cache: "no-store",
    });

    if (!res.ok) {
      return NextResponse.json({ facilities: [] as FacilityOption[] });
    }

    const text = await res.text();
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    if (lines.length < 2) {
      return NextResponse.json({ facilities: [] as FacilityOption[] });
    }

    const headerFields = parseCsvLine(lines[0]).map((v) =>
      normalizeCsvCell(v).toLowerCase(),
    );

    const facilityIdx = findColumnIndex(
      headerFields,
      ["facility/dba name", "facility / dba name", "dba name", "facility name"],
      ["dba name", "facility", "licensee entity"],
    );
    const licenseIdx = findColumnIndex(
      headerFields,
      ["license number", "license no"],
      ["license number", "license no", "license"],
    );
    const licenseTypeIdx = findColumnIndex(
      headerFields,
      ["license type", "license type description", "facility type"],
      ["license type", "facility type", "type"],
    );

    if (facilityIdx < 0 || licenseIdx < 0) {
      return NextResponse.json({ facilities: [] as FacilityOption[] });
    }

    const seen = new Set<string>();
    const facilities: FacilityOption[] = [];

    for (let i = 1; i < lines.length; i += 1) {
      const row = parseCsvLine(lines[i]);
      let facilityName = normalizeCsvCell(row[facilityIdx] ?? "");
      const licenseId = normalizeCsvCell(row[licenseIdx] ?? "");
      if (!facilityName || !licenseId) continue;

      // If chosen facility column looks like a numeric/code field, try a better fallback.
      if (!looksLikeName(facilityName)) {
        const dbaIdx = headerFields.findIndex((h) => h.includes("dba"));
        const entityIdx = headerFields.findIndex((h) =>
          h.includes("licensee entity"),
        );
        const altName = normalizeCsvCell(
          row[dbaIdx >= 0 ? dbaIdx : entityIdx >= 0 ? entityIdx : facilityIdx] ??
            "",
        );
        if (looksLikeName(altName)) {
          facilityName = altName;
        }
      }

      const licenseType = normalizeCsvCell(
        row[licenseTypeIdx >= 0 ? licenseTypeIdx : -1] ?? "",
      );
      const searchableText = `${facilityName} ${licenseType}`.trim();
      if (!isElderlyCareFacility(searchableText)) continue;

      const key = `${facilityName.toLowerCase()}::${licenseId.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);

      facilities.push({ facilityName, licenseId });
      if (facilities.length >= 250) break;
    }

    return NextResponse.json({ facilities });
  } catch {
    return NextResponse.json({ facilities: [] as FacilityOption[] });
  }
}
