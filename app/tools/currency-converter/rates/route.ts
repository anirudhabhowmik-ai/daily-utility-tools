import { NextResponse } from "next/server";

const API_BASE = "https://api.frankfurter.app";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const list = searchParams.get("list");

  if (list === "1") {
    try {
      const response = await fetch(`${API_BASE}/currencies`, { next: { revalidate: 86400 } });
      if (!response.ok) return NextResponse.json({ error: "Currency list is currently unavailable." }, { status: 502 });
      return NextResponse.json(await response.json(), {
        headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=3600" },
      });
    } catch {
      return NextResponse.json({ error: "Currency list is currently unavailable." }, { status: 502 });
    }
  }

  const from = searchParams.get("from")?.toUpperCase() ?? "";
  const to = searchParams.get("to")?.toUpperCase() ?? "";
  if (!/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to)) {
    return NextResponse.json({ error: "Provide valid three-letter currency codes." }, { status: 400 });
  }

  try {
    const url = new URL(`${API_BASE}/latest`);
    url.searchParams.set("from", from);
    url.searchParams.set("to", to);
    const response = await fetch(url, { next: { revalidate: 3600 } });
    if (!response.ok) return NextResponse.json({ error: "The exchange-rate service could not complete this conversion." }, { status: 502 });
    return NextResponse.json(await response.json(), {
      headers: { "Cache-Control": "public, max-age=900, s-maxage=3600, stale-while-revalidate=3600" },
    });
  } catch {
    return NextResponse.json({ error: "The exchange-rate service is currently unavailable." }, { status: 502 });
  }
}
