import { NextRequest, NextResponse } from "next/server";
import { isPlausibleLicenseId } from "@/src/lib/licenseValidation";

function buildDownloadCsvUrl(licenseNo: string) {
  const params = new URLSearchParams({
    addrCity: "",
    addrCounty: "Any",
    addrZipcode: "",
    address: "",
    authorityCode: "0",
    licenseNo: licenseNo.trim(),
    licenseStatus: "0",
    licenseType: "0",
    licenseeEntity: "",
    oldLicenseNo: "",
    sortColumn: "Facility/DBA Name",
    sortDirection: "ascending",
    sortName: "",
  });

  return `https://statelicensing.apps.lara.state.mi.us/home/downloadCsv?${params.toString()}`;
}

async function facilityLicenseExists(licenseNo: string): Promise<boolean> {
  const res = await fetch(buildDownloadCsvUrl(licenseNo), {
    method: "GET",
    redirect: "follow",
    headers: {
      "User-Agent": "beesafe-license-checker/1.0",
      Accept: "text/csv,text/plain,*/*",
    },
    cache: "no-store",
  });

  if (!res.ok) return false;

  const text = await res.text();
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) return false;

  const header = lines[0].toLowerCase();
  return header.includes("license number");
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { licenseId?: unknown };
  const licenseId = String(body.licenseId ?? "").trim();

  if (!isPlausibleLicenseId(licenseId)) {
    return NextResponse.json(false);
  }

  try {
    const exists = await facilityLicenseExists(licenseId);
    return NextResponse.json(exists);
  } catch {
    return NextResponse.json(false);
  }
}
