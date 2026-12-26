[CmdletBinding()]
param(
    [string]$Root = $(if ($env:MEDFLOW_DATA_ROOT) { $env:MEDFLOW_DATA_ROOT } else { "C:\MEDFLOW\data\raw" }),
    [switch]$IncludeRestricted,
    [switch]$Force,
    [switch]$SkipPortalSources,
    [ValidateRange(1, 5000)][int]$SyntheticPatients = 500,
    [switch]$SkipSyntheticCriticalCare,
    [string]$PhysioNetUsername
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$Connector = Join-Path $RepoRoot "scripts\data-source-connect.js"
$ResumableDownloader = Join-Path $RepoRoot "scripts\data-source-download-resumable.js"
$ManifestRoot = Join-Path $RepoRoot ".local\medflow-data-sources"
$RunId = (Get-Date).ToUniversalTime().ToString("yyyyMMddTHHmmssZ")
$Root = [IO.Path]::GetFullPath($Root)

New-Item -ItemType Directory -Force -Path $Root, $ManifestRoot | Out-Null
if (-not (Test-Path $Connector) -or -not (Test-Path $ResumableDownloader)) {
    throw "No se encontraron los conectores de MEDFLOW. Ejecuta este script desde una copia completa y actualizada del repositorio."
}

$Results = [System.Collections.Generic.List[object]]::new()
$DownloadedSources = [System.Collections.Generic.HashSet[string]]::new()

function Write-Status {
    param([string]$Message, [string]$Level = "INFO")
    $color = switch ($Level) {
        "OK" { "Green" }
        "WARN" { "Yellow" }
        "ERROR" { "Red" }
        default { "Cyan" }
    }
    Write-Host "[$Level] $Message" -ForegroundColor $color
}

function Add-Result {
    param([string]$Source, [string]$Status, [string]$Detail)
    $Results.Add([pscustomobject]@{
        source = $Source
        status = $Status
        detail = $Detail
    }) | Out-Null
}

function Get-SourceFolder {
    param([string]$Source)
    $folder = Join-Path $Root $Source
    New-Item -ItemType Directory -Force -Path $folder | Out-Null
    return $folder
}

function Invoke-FileDownload {
    param([Parameter(Mandatory)][string]$Uri, [Parameter(Mandatory)][string]$Destination)

    $destinationPath = [IO.Path]::GetFullPath($Destination)
    $directory = Split-Path -Parent $destinationPath
    New-Item -ItemType Directory -Force -Path $directory | Out-Null

    # Keep transfer limits aligned with the source catalog. Restricted PhysioNet
    # downloads continue to use the official CLI and its publisher checksum verifier.
    $sourceFolder = (Split-Path -Leaf (Split-Path -Parent $destinationPath)).ToLowerInvariant()
    $maxBytesBySource = @{
        "synthea" = 32212254720
        "eicu_demo" = 1073741824
        "cms_synpuf" = 10737418240
        "ohdsi_eunomia" = 2147483648
        "ensanut" = 21474836480
        "dgis_hospital_discharges" = 5368709120
        "dgis_resources" = 5368709120
    }
    $maxBytes = if ($maxBytesBySource.ContainsKey($sourceFolder)) { [long]$maxBytesBySource[$sourceFolder] } else { 21474836480 }

    $arguments = @(
        $ResumableDownloader,
        "--url=$Uri",
        "--destination=$destinationPath",
        "--max-retries=4",
        "--max-bytes=$maxBytes"
    )
    if ($Force) { $arguments += "--force" }

    Write-Status "Descarga reanudable: $Uri"
    $output = & node @arguments 2>&1
    if ($LASTEXITCODE -ne 0) {
        throw "El downloader reanudable falló. Se conserva un parcial seguro cuando existe un validador HTTP estable. Detalle: $($output -join ([Environment]::NewLine))"
    }

    $downloadResult = ($output -join ([Environment]::NewLine)) | ConvertFrom-Json
    $digest = [string]$downloadResult.sha256
    $status = [string]$downloadResult.status
    Write-Status "$status — $([IO.Path]::GetFileName($destinationPath)); SHA-256 local: $digest; verificación: $($downloadResult.verificationMode)" "OK"
    return ($status -eq "DOWNLOADED_AND_VERIFIED")
}
function Get-PageFileLinks {
    param(
        [Parameter(Mandatory)][string]$PageUrl,
        [string]$AnchorTextPattern = "",
        [string[]]$AllowedExtensions = @(".zip", ".csv", ".csv.gz", ".xlsx", ".xls", ".dta", ".sav", ".sas7bdat", ".xpt", ".gz", ".pdf", ".docx")
    )

    $response = Invoke-WebRequest -Uri $PageUrl -MaximumRedirection 10 -ErrorAction Stop
    $html = [string]$response.Content
    $matches = [regex]::Matches($html, '(?is)<a\b(?<attrs>[^>]*)href\s*=\s*["''](?<href>[^"'']+)["''](?<tail>[^>]*)>(?<text>.*?)</a>')
    $found = @{}

    foreach ($match in $matches) {
        $anchorText = [Net.WebUtility]::HtmlDecode(($match.Groups["text"].Value -replace "<[^>]+>", " ")).Trim()
        $attrs = $match.Groups["attrs"].Value + " " + $match.Groups["tail"].Value
        if ($AnchorTextPattern -and $anchorText -notmatch $AnchorTextPattern) { continue }

        $href = [Net.WebUtility]::HtmlDecode($match.Groups["href"].Value)
        if ([string]::IsNullOrWhiteSpace($href) -or $href.StartsWith("#")) { continue }

        try { $absolute = ([uri]::new([uri]$PageUrl, $href)).AbsoluteUri } catch { continue }
        $path = ([uri]$absolute).AbsolutePath.ToLowerInvariant()
        $hasExtension = $false
        foreach ($extension in $AllowedExtensions) {
            if ($path.EndsWith($extension.ToLowerInvariant())) {
                $hasExtension = $true
                break
            }
        }
        if (-not $hasExtension) { continue }
        if ($absolute -match '(^|/)logout|javascript:|mailto:') { continue }
        $found[$absolute] = $absolute
    }

    return @($found.Values | Sort-Object)
}

function Invoke-Stage {
    param([string]$SourceId, [string]$Folder, [string]$Version)

    $files = @(Get-ChildItem -LiteralPath $Folder -File -Recurse -Force -ErrorAction Stop)
    if ($files.Count -eq 0) {
        Add-Result $SourceId "NO_FILES" "No se encontraron archivos para registrar."
        return
    }

    $manifest = Join-Path $ManifestRoot "$SourceId.$RunId.manifest.json"
    Push-Location $RepoRoot
    try {
        & node $Connector stage "--source=$SourceId" "--path=$Folder" "--version=$Version" "--output=$manifest"
        if ($LASTEXITCODE -ne 0) {
            throw "El registro de staging falló para $SourceId (exit code $LASTEXITCODE)."
        }
    } finally {
        Pop-Location
    }

    [void]$DownloadedSources.Add($SourceId)
    Add-Result $SourceId "DOWNLOADED_AND_STAGED_LOCAL" "$($files.Count) archivos; manifest: $manifest"
    Write-Status "$SourceId registrado en staging local de MEDFLOW." "OK"
}

function Ensure-PhysioNetCli {
    $command = Get-Command physionet -ErrorAction SilentlyContinue
    if ($command) {
        return [pscustomobject]@{ Executable = $command.Source; Prefix = @() }
    }

    $python = Get-Command py -ErrorAction SilentlyContinue
    if (-not $python) { $python = Get-Command python -ErrorAction SilentlyContinue }
    if (-not $python) {
        throw "Se requiere Python 3.10 o posterior para instalar el cliente oficial de PhysioNet."
    }

    Write-Status "Instalando/actualizando cliente oficial de PhysioNet..."
    $pipOutput = & $python.Source -m pip install --upgrade physionet 2>&1
    $pipOutput | ForEach-Object { Write-Host $_ }
    if ($LASTEXITCODE -ne 0) { throw "No fue posible instalar el paquete oficial physionet." }

    # Run via python -m so Windows user-site Scripts PATH differences do not break the workflow.
    & $python.Source -m physionet --help *> $null
    if ($LASTEXITCODE -ne 0) {
        throw "El paquete physionet se instaló, pero python -m physionet no pudo ejecutarse."
    }
    return [pscustomobject]@{ Executable = $python.Source; Prefix = @("-m", "physionet") }
}

function Invoke-PhysioNetCliCommand {
    param([Parameter(Mandatory)]$Cli, [Parameter(Mandatory)][string[]]$Arguments)
    $allArguments = @($Cli.Prefix) + $Arguments
    $commandOutput = & $Cli.Executable @allArguments 2>&1
    $commandOutput | ForEach-Object { Write-Host $_ }
    return $LASTEXITCODE
}

function Invoke-PhysioNetDownload {
    param([Parameter(Mandatory)]$Cli, [string]$Dataset, [string]$Version, [string]$Folder)

    New-Item -ItemType Directory -Force -Path $Folder | Out-Null
    $arguments = @("download", $Dataset, "--version", $Version, "--output", $Folder, "--jobs", "4")
    Write-Status "PhysioNet: descargando $Dataset versión $Version. La descarga puede tardar."
    $exitCode = Invoke-PhysioNetCliCommand -Cli $Cli -Arguments $arguments
    if ($exitCode -ne 0) {
        throw "PhysioNet no pudo descargar $Dataset. Revisa acceso, CITI, DUA y vuelve a ejecutar; las descargas completas se conservan y las parciales se reanudan cuando el servidor lo permite."
    }

    $verifyExitCode = Invoke-PhysioNetCliCommand -Cli $Cli -Arguments @("verify", $Folder)
    if ($verifyExitCode -ne 0) {
        throw "PhysioNet no pudo validar los checksums locales de $Dataset."
    }
}

# 1. Synthea — public sample records, direct official downloads.
try {
    $folder = Get-SourceFolder "synthea"
    $null = Invoke-FileDownload "https://synthetichealth.github.io/synthea-sample-data/downloads/latest/synthea_sample_data_fhir_latest.zip" (Join-Path $folder "synthea_sample_data_fhir_latest.zip")
    $null = Invoke-FileDownload "https://synthetichealth.github.io/synthea-sample-data/downloads/latest/synthea_sample_data_csv_latest.zip" (Join-Path $folder "synthea_sample_data_csv_latest.zip")
    Invoke-Stage "synthea" $folder ("sample-latest-" + (Get-Date -Format "yyyyMMdd"))
} catch {
    Add-Result "synthea" "FAILED" $_.Exception.Message
    Write-Status "Synthea: $($_.Exception.Message)" "ERROR"
}

# 2. eICU Demo — public PhysioNet dataset; prefer the official checksum-verifying CLI.
$physionetCli = $null
$eicuDemoFolder = Get-SourceFolder "eicu_demo"
try {
    $physionetCli = Ensure-PhysioNetCli
    Invoke-PhysioNetDownload $physionetCli "eicu-crd-demo" "2.0.1" $eicuDemoFolder
    Invoke-Stage "eicu_demo" $eicuDemoFolder "2.0.1"
} catch {
    Write-Status "No fue posible usar el cliente PhysioNet; se intentará el ZIP público oficial de eICU Demo." "WARN"
    try {
        $null = Invoke-FileDownload "https://physionet.org/content/eicu-crd-demo/get-zip/2.0.1/" (Join-Path $eicuDemoFolder "eicu-crd-demo-2.0.1.zip")
        Invoke-Stage "eicu_demo" $eicuDemoFolder "2.0.1"
    } catch {
        Add-Result "eicu_demo" "FAILED" $_.Exception.Message
        Write-Status "eICU Demo: $($_.Exception.Message)" "ERROR"
    }
}

# 3. CMS DE-SynPUF Sample 1 — discover the eight official ZIP links from the CMS page.
try {
    $folder = Get-SourceFolder "cms_synpuf"
    $page = "https://www.cms.gov/data-research/statistics-trends-and-reports/medicare-claims-synthetic-public-use-files/cms-2008-2010-data-entrepreneurs-synthetic-public-use-file-de-synpuf/de10-sample-1"
    $links = Get-PageFileLinks -PageUrl $page -AnchorTextPattern "Sample 1"
    if ($links.Count -lt 8) {
        throw "CMS publicó $($links.Count) enlaces ZIP coincidentes; se esperaban 8. Se evita registrar una muestra incompleta."
    }
    foreach ($link in $links) {
        $name = [IO.Path]::GetFileName(([uri]$link).AbsolutePath)
        if ([string]::IsNullOrWhiteSpace($name)) { continue }
        $null = Invoke-FileDownload $link (Join-Path $folder $name)
    }
    $fileCount = @(Get-ChildItem -LiteralPath $folder -File -Recurse).Count
    if ($fileCount -lt 8) { throw "La muestra CMS no terminó con ocho archivos." }
    Invoke-Stage "cms_synpuf" $folder "DE-SynPUF-1.0-sample-1"
} catch {
    Add-Result "cms_synpuf" "FAILED" $_.Exception.Message
    Write-Status "CMS SynPUF: $($_.Exception.Message)" "ERROR"
}

# 4. OHDSI Eunomia — pinned sample currently published in the official repository.
try {
    $folder = Get-SourceFolder "ohdsi_eunomia"
    $uri = "https://raw.githubusercontent.com/OHDSI/EunomiaDatasets/main/datasets/GiBleed/GiBleed_5.3.zip"
    $null = Invoke-FileDownload $uri (Join-Path $folder "GiBleed_5.3.zip")
    Invoke-Stage "ohdsi_eunomia" $folder "GiBleed-OMOP-5.3"
} catch {
    Add-Result "ohdsi_eunomia" "FAILED" $_.Exception.Message
    Write-Status "OHDSI Eunomia: $($_.Exception.Message)" "ERROR"
}

# 5. ENSANUT — discover public direct downloadable links from INSP's published download page.
try {
    $folder = Get-SourceFolder "ensanut"
    $page = "https://ensanut.insp.mx/encuestas/ensanutcontinua2024/descargas.php"
    $links = Get-PageFileLinks -PageUrl $page
    if ($links.Count -eq 0) {
        throw "INSP no expuso enlaces de archivo directos en el HTML. La página de descargas queda identificada; se requiere resolver su mecanismo de descarga dinámico antes de registrar ENSANUT."
    }
    foreach ($link in $links) {
        $name = [IO.Path]::GetFileName(([uri]$link).AbsolutePath)
        if ([string]::IsNullOrWhiteSpace($name)) { continue }
        $null = Invoke-FileDownload $link (Join-Path $folder $name)
    }
    Invoke-Stage "ensanut" $folder "ENSANUT-Continua-2024"
} catch {
    Add-Result "ensanut" "PORTAL_ADAPTER_PENDING" $_.Exception.Message
    Write-Status "ENSANUT: $($_.Exception.Message)" "WARN"
}

# 6–7. Restricted MIMIC-IV and full eICU — only after the account holder's approval.
if ($IncludeRestricted) {
    try {
        if (-not $physionetCli) { $physionetCli = Ensure-PhysioNetCli }
        Write-Status "Se comprobará tu sesión individual de PhysioNet. No introduzcas credenciales en el repositorio ni en archivos."
        [void](Invoke-PhysioNetCliCommand -Cli $physionetCli -Arguments @("whoami"))
        if ($LASTEXITCODE -ne 0) {
            Write-Status "Se abrirá el proceso oficial de inicio de sesión/autorización de PhysioNet."
            [void](Invoke-PhysioNetCliCommand -Cli $physionetCli -Arguments @("login"))
            if ($LASTEXITCODE -ne 0) { throw "No se completó el inicio de sesión de PhysioNet." }
        }

        $mimicFolder = Get-SourceFolder "mimic_iv"
        Invoke-PhysioNetDownload $physionetCli "mimiciv" "3.1" $mimicFolder
        Invoke-Stage "mimic_iv" $mimicFolder "3.1"

        $eicuFolder = Get-SourceFolder "eicu_crd"
        Invoke-PhysioNetDownload $physionetCli "eicu-crd" "2.0" $eicuFolder
        Invoke-Stage "eicu_crd" $eicuFolder "2.0"
    } catch {
        Add-Result "physionet_restricted" "ACCESS_OR_DOWNLOAD_BLOCKED" $_.Exception.Message
        Write-Status "Fuentes restringidas: $($_.Exception.Message)" "WARN"
    }
} else {
    Add-Result "mimic_iv" "AUTHORIZATION_REQUIRED" "Ejecuta de nuevo con -IncludeRestricted después de completar credentialing, CITI y DUA en PhysioNet."
    Add-Result "eicu_crd" "AUTHORIZATION_REQUIRED" "Ejecuta de nuevo con -IncludeRestricted después de completar credentialing, CITI y DUA en PhysioNet."
}

# 8–9. DGIS portals — attempt discovery; do not fabricate exports from interactive cubes.
if (-not $SkipPortalSources) {
    $portalSources = @(
        @{
            id = "dgis_hospital_discharges"
            page = "https://riisp.insp.mx/nada/index.php/catalog/19/get-microdata"
            version = "DGIS-sector-2004-2024"
            detail = "Serie sectorial consolidada 2004–2024 del RIISP/INSP, basada en fuentes DGIS; cita obligatoria. Si el portal no expone un enlace directo, no se simula una descarga."
        },
        @{
            id = "dgis_resources"
            page = "https://sinba.salud.gob.mx/cubosdinamicos"
            version = "DGIS-resources-cube-export"
            detail = "El cubo de recursos requiere dimensiones y periodo de extracción; no se inventa un CSV ni se descarga una serie histórica como si fuera capacidad actual."
        }
    )

    foreach ($portal in $portalSources) {
        try {
            $folder = Get-SourceFolder $portal.id
            $links = Get-PageFileLinks -PageUrl $portal.page
            if ($links.Count -eq 0) {
                Add-Result $portal.id "PORTAL_EXPORT_REQUIRED" $portal.detail
                Write-Status "$($portal.id): el portal no expone un archivo directo estable; revisar enlace y exportación oficial." "WARN"
                continue
            }
            foreach ($link in $links) {
                $name = [IO.Path]::GetFileName(([uri]$link).AbsolutePath)
                if ([string]::IsNullOrWhiteSpace($name)) { continue }
                $null = Invoke-FileDownload $link (Join-Path $folder $name)
            }
            Invoke-Stage $portal.id $folder $portal.version
        } catch {
            Add-Result $portal.id "PORTAL_EXPORT_REQUIRED" $_.Exception.Message
            Write-Status "$($portal.id): $($_.Exception.Message)" "WARN"
        }
    }
} else {
    Add-Result "dgis_portals" "SKIPPED" "Se usó -SkipPortalSources."
}

# 10. Always build a synthetic critical-care stand-in while restricted credentials are pending.
if (-not $SkipSyntheticCriticalCare) {
    try {
        if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
            throw "npm no está disponible en PATH; instala Node.js 22+ o agrega npm al PATH."
        }
        Write-Status "Generando paquetes sintéticos MIMIC-IV/eICU para $SyntheticPatients personas; el generador audita los archivos después de escribirlos."
        Push-Location $RepoRoot
        try {
            & npm run medflow:data-synthetic-critical-care -- --profile=both "--patients=$SyntheticPatients" --seed=20261225 --hospitals=208 --units=335 --periodic-minutes=5 --interface-profile=source-default
            if ($LASTEXITCODE -ne 0) {
                throw "El generador sintético terminó con exit code $LASTEXITCODE."
            }
        } finally {
            Pop-Location
        }
        Add-Result "synthetic_critical_care" "GENERATED_AND_AUDITED_LOCAL" "$SyntheticPatients personas; 208 hospitales eICU/335 unidades; paquetes en .local\medflow-data-sources\synthetic-critical-care."
        Write-Status "Paquetes MIMIC-IV/eICU sintéticos generados y auditados localmente." "OK"
    } catch {
        Add-Result "synthetic_critical_care" "GENERATION_FAILED" $_.Exception.Message
        Write-Status "Generación sintética: $($_.Exception.Message)" "ERROR"
    }
} else {
    Add-Result "synthetic_critical_care" "SKIPPED" "Se usó -SkipSyntheticCriticalCare."
}

$reportPath = Join-Path $ManifestRoot "acquisition.$RunId.report.json"
$report = [pscustomobject]@{
    schemaVersion = "medflow.data-source-acquisition-report.v1"
    generatedAt = (Get-Date).ToUniversalTime().ToString("o")
    localRoot = $Root
    uploadedToGitHub = $false
    rawDataUploadedOutsideLocalStorage = $false
    databaseImportPerformed = $false
    notes = @(
        "Los archivos crudos permanecen en almacenamiento local bajo control del operador.",
        "El staging genera manifiestos SHA-256; no carga filas a PostgreSQL, PISET ni al Core clínico.",
        "No se suben datasets a GitHub, CI ni servicios externos.",
        "Las fuentes restringidas requieren permisos individuales; la sesión PhysioNet nunca se exporta.",
        "La generación MIMIC/eICU sintética local no utiliza registros PhysioNet y no es una réplica clínica de las fuentes."
    )
    results = @($Results)
}
$report | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $reportPath -Encoding UTF8

Write-Host ""
Write-Host "MEDFLOW — resumen de adquisición" -ForegroundColor White
$Results | Format-Table -AutoSize
Write-Host "Reporte: $reportPath" -ForegroundColor Cyan
Write-Host "Datos descargados: $Root" -ForegroundColor Cyan
Write-Host "Manifiestos locales: $ManifestRoot" -ForegroundColor Cyan
Write-Host "Importación PostgreSQL/PISET/Core: NO REALIZADA (requiere parsers y aprobación por fuente)." -ForegroundColor Yellow

if (@($Results | Where-Object { $_.source -eq "synthetic_critical_care" -and $_.status -eq "GENERATION_FAILED" }).Count -gt 0) {
    exit 1
}
