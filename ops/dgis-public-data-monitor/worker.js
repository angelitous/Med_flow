const DGIS_INDEX_URL = "https://www.dgis.salud.gob.mx/contenidos/basesdedatos/da_recursos_gobmx.html";
const DGIS_HOST = "www.dgis.salud.gob.mx";
const SINAISCAP_URL = "https://sinaiscap.salud.gob.mx/DGIS/";
const SINAISCAP_HOST = "sinaiscap.salud.gob.mx";
const MAX_INDEX_CHARS = 2_000_000;
const REQUEST_TIMEOUT_MS = 20_000;

export const PINNED_DGIS_SOURCES = Object.freeze([
  {
    id: "dgis_resources_sectorial_2025",
    fileName: "Recursos_Salud_Sectorial_2025.zip",
    revision: "2026.09.23",
    url: "https://www.dgis.salud.gob.mx/descargas/datosabiertos/recursosSalud/Recursos_Salud_Sectorial_2025.zip?V=2026.09.23",
    institutionalUniverse: "SECTOR_WIDE_AS_PUBLISHED"
  },
  {
    id: "dgis_resources_ssa_imb_2025",
    fileName: "Recursos_Secretaria_Salud_2025.zip",
    revision: "2026.09.29",
    url: "https://www.dgis.salud.gob.mx/descargas/datosabiertos/recursosSalud/Recursos_Secretaria_Salud_2025.zip?V=2026.09.29",
    institutionalUniverse: "SSA_AND_IMSS_BIENESTAR_ONLY"
  },
  {
    id: "dgis_resource_catalogues",
    fileName: "Catalogos_Recursos.zip",
    revision: "2025.06.12",
    url: "https://www.dgis.salud.gob.mx/descargas/datosabiertos/recursosSalud/Catalogos_Recursos.zip?V=2025.06.12",
    institutionalUniverse: "REFERENCE_CATALOGUES"
  },
  {
    id: "dgis_resource_descriptors",
    fileName: "Descriptores_Recursos.xlsx",
    revision: "2025.09.08",
    url: "https://www.dgis.salud.gob.mx/descargas/datosabiertos/recursosSalud/Descriptores_Recursos.xlsx?V=2025.09.08",
    institutionalUniverse: "REFERENCE_DESCRIPTORS"
  },
  {
    id: "dgis_clues_annual_2025",
    fileName: "CLUES_2025.csv",
    revision: "2026.05.12",
    url: "https://www.dgis.salud.gob.mx/descargas/datosabiertos/recursosSalud/CLUES_2025.csv?V=2026.05.12",
    institutionalUniverse: "ESTABLISHMENT_REGISTRY_ANNUAL_2025"
  }
]);

function safeError(error) {
  const message = String(error?.message || error || "Unknown network error").slice(0, 500);
  return {
    name: String(error?.name || "Error").slice(0, 80),
    message
  };
}

function extractLinks(html, baseUrl) {
  const hrefs = [];
  for (const match of html.matchAll(/\bhref\s*=\s*(["'])(.*?)\1/gi)) {
    // Decode the supported ampersand references once. A sequential pair
    // of replacements would recursively decode nested references (for example
    // &amp;#38;) and can change the URL's query/fragment boundaries.
    const raw = match[2].replace(/&(?:amp|#38);/gi, "&").trim();
    if (!raw) continue;
    try {
      hrefs.push(new URL(raw, baseUrl));
    } catch {
      // Ignore malformed links; the exact pinned filenames are checked below.
    }
  }
  return hrefs;
}

export function inspectDgisIndexHtml(html) {
  if (typeof html !== "string" || html.length > MAX_INDEX_CHARS) {
    return { status: "invalid_index_document", sources: [] };
  }

  const links = extractLinks(html, DGIS_INDEX_URL);
  const sources = PINNED_DGIS_SOURCES.map((source) => {
    const candidates = links.filter((link) =>
      link.pathname.split("/").at(-1)?.toLowerCase() === source.fileName.toLowerCase()
    );

    if (candidates.length !== 1) {
      return {
        id: source.id,
        status: candidates.length === 0 ? "link_missing" : "link_ambiguous",
        candidateCount: candidates.length,
        pinnedRevision: source.revision
      };
    }

    const candidate = candidates[0];
    if (candidate.protocol !== "https:" || candidate.hostname !== DGIS_HOST) {
      return {
        id: source.id,
        status: "unsafe_published_link",
        candidateUrl: candidate.href,
        pinnedRevision: source.revision
      };
    }

    if (candidate.href !== source.url) {
      return {
        id: source.id,
        status: "release_drift",
        candidateUrl: candidate.href,
        pinnedUrl: source.url,
        pinnedRevision: source.revision
      };
    }

    return {
      id: source.id,
      status: "pinned_release_matches",
      publishedUrl: candidate.href,
      revision: source.revision,
      institutionalUniverse: source.institutionalUniverse
    };
  });

  const statuses = new Set(sources.map((source) => source.status));
  const status = statuses.size === 1 && statuses.has("pinned_release_matches")
    ? "pinned_releases_match"
    : "review_required";

  return { status, sources };
}

export function inspectSinaiscapHtml(html) {
  if (typeof html !== "string" || html.length > MAX_INDEX_CHARS) {
    return {
      status: "invalid_secondary_reference",
      sourceUrl: SINAISCAP_URL,
      usableAsDgisPackageReplacement: false
    };
  }

  const cutoffMatch = html.match(/datos\s+estimados\s+al\s+(\d{1,2}\s+de\s+[a-záéíóú]+\s+de\s+\d{4})/i);
  return {
    status: "secondary_dashboard_available",
    sourceUrl: SINAISCAP_URL,
    displayedEstimateCutoff: cutoffMatch?.[1] || null,
    usableAsDgisPackageReplacement: false,
    note: "Dashboard summary is a separate secondary reference; it is not the DGIS 2025 resource ZIP or its workbook schema."
  };
}

async function fetchText(url, expectedHost, fetchImpl) {
  let currentUrl = new URL(url);
  for (let redirects = 0; redirects <= 2; redirects += 1) {
    if (currentUrl.protocol !== "https:" || currentUrl.hostname !== expectedHost) {
      throw new Error("Source URL or redirect left the approved HTTPS host");
    }

    const response = await fetchImpl(currentUrl.href, {
      method: "GET",
      redirect: "manual",
      headers: {
        "Accept": "text/html,application/xhtml+xml",
        "User-Agent": "MEDFLOW-public-source-monitor/1.0"
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) throw new Error("Redirect response omitted its Location header");
      currentUrl = new URL(location, currentUrl);
      continue;
    }

    if (response.url) {
      const finalUrl = new URL(response.url);
      if (finalUrl.protocol !== "https:" || finalUrl.hostname !== expectedHost) {
        throw new Error("Final response URL left the approved HTTPS host");
      }
    }

    if (!response.ok) throw new Error("Source returned HTTP " + response.status);
    const text = await response.text();
    if (text.length > MAX_INDEX_CHARS) throw new Error("Source HTML exceeded the 2 MB monitor limit");
    return text;
  }

  throw new Error("Too many redirects");
}

export async function runMonitor(fetchImpl = fetch) {
  const checkedAt = new Date().toISOString();
  let dgis;

  try {
    const html = await fetchText(DGIS_INDEX_URL, DGIS_HOST, fetchImpl);
    dgis = inspectDgisIndexHtml(html);
  } catch (error) {
    dgis = {
      status: "transport_or_fetch_blocked",
      endpoint: DGIS_INDEX_URL,
      error: safeError(error),
      downloadOrImportAllowed: false
    };
  }

  let sinaiscap;
  try {
    const html = await fetchText(SINAISCAP_URL, SINAISCAP_HOST, fetchImpl);
    sinaiscap = inspectSinaiscapHtml(html);
  } catch (error) {
    sinaiscap = {
      status: "secondary_reference_unavailable",
      sourceUrl: SINAISCAP_URL,
      error: safeError(error),
      usableAsDgisPackageReplacement: false
    };
  }

  return {
    schemaVersion: "medflow.dgis-public-source-monitor.v1",
    checkedAt,
    dgis,
    sinaiscap,
    governance: {
      dataPlane: "RESEARCH_STAGING",
      rawPackageDownloadPerformed: false,
      dataImportPerformed: false,
      institutionalWritebackAllowed: false,
      clinicalCoreWritebackAllowed: false,
      tlsVerificationDisabled: false,
      automaticReleasePinUpdatesAllowed: false
    }
  };
}

export default {
  async scheduled(controller, env, ctx) {
    const task = runMonitor()
      .then((report) => {
        console.log(JSON.stringify({
          event: "medflow_dgis_public_source_monitor",
          cron: controller?.cron || null,
          scheduledTime: controller?.scheduledTime
            ? new Date(controller.scheduledTime).toISOString()
            : null,
          report
        }));
      })
      .catch((error) => {
        console.error(JSON.stringify({
          event: "medflow_dgis_public_source_monitor_failed",
          error: safeError(error)
        }));
      });

    ctx.waitUntil(task);
  }
};
