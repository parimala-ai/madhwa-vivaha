param(
    [int]$Port = 8787
)

$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$PublicDir = Join-Path $RootDir "public"
$DataDir = Join-Path $RootDir "data"
$UploadsDir = Join-Path $DataDir "uploads"
$SeedPath = Join-Path $DataDir "seed.json"
$DbPath = Join-Path $DataDir "db.json"

New-Item -ItemType Directory -Force -Path $DataDir | Out-Null
New-Item -ItemType Directory -Force -Path $UploadsDir | Out-Null

$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)

function Ensure-DbFile {
    if (-not (Test-Path $DbPath)) {
        if (-not (Test-Path $SeedPath)) {
            throw "Missing seed file at $SeedPath"
        }
        $seed = Get-Content -Raw -Path $SeedPath -Encoding UTF8 | ConvertFrom-Json
        if (-not $seed.PSObject.Properties["sessions"]) {
            $seed | Add-Member -NotePropertyName "sessions" -NotePropertyValue ([PSCustomObject]@{})
        }
        if (-not $seed.PSObject.Properties["otps"]) {
            $seed | Add-Member -NotePropertyName "otps" -NotePropertyValue ([PSCustomObject]@{})
        }
        if (-not $seed.PSObject.Properties["reports"]) {
            $seed | Add-Member -NotePropertyName "reports" -NotePropertyValue @()
        }
        if (-not $seed.PSObject.Properties["auditLogs"]) {
            $seed | Add-Member -NotePropertyName "auditLogs" -NotePropertyValue @()
        }
        $json = $seed | ConvertTo-Json -Depth 12
        [System.IO.File]::WriteAllText($DbPath, $json, $Utf8NoBom)
    }
}

function Load-Db {
    Ensure-DbFile
    $raw = [System.IO.File]::ReadAllText($DbPath, $Utf8NoBom)
    $db = $raw | ConvertFrom-Json
    # Ensure array properties remain arrays even when empty or single-element
    $db.users = @($db.users)
    $db.profiles = @($db.profiles)
    $db.contactRequests = @($db.contactRequests)
    $db.reports = @($db.reports)
    if (-not $db.PSObject.Properties["auditLogs"] -or $null -eq $db.auditLogs) {
        $db | Add-Member -NotePropertyName "auditLogs" -NotePropertyValue @() -Force
    } else {
        $db.auditLogs = @($db.auditLogs)
    }
    if (-not $db.PSObject.Properties["sessions"] -or $null -eq $db.sessions) {
        $db | Add-Member -NotePropertyName "sessions" -NotePropertyValue ([PSCustomObject]@{}) -Force
    }
    if (-not $db.PSObject.Properties["otps"] -or $null -eq $db.otps) {
        $db | Add-Member -NotePropertyName "otps" -NotePropertyValue ([PSCustomObject]@{}) -Force
    }
    return $db
}

function Save-Db($db) {
    # Normalize arrays so ConvertTo-Json preserves []
    $obj = [ordered]@{
        users           = @($db.users)
        profiles        = @($db.profiles)
        contactRequests = @($db.contactRequests)
        reports         = @($db.reports)
        auditLogs       = @($db.auditLogs)
        otps            = $db.otps
        sessions        = $db.sessions
    }
    $json = $obj | ConvertTo-Json -Depth 12
    $tmpPath = "$DbPath.tmp"
    [System.IO.File]::WriteAllText($tmpPath, $json, $Utf8NoBom)
    Move-Item -Path $tmpPath -Destination $DbPath -Force
}

function Normalize-IndianPhone([string]$phone) {
    if ([string]::IsNullOrWhiteSpace($phone)) { return $null }
    $trimmed = $phone.Trim()
    # Strip spaces, hyphens, parentheses
    $cleaned = ($trimmed -replace '[\s\-\(\)]', '')
    if ($cleaned -match '^(?:\+?91|0)?([6-9]\d{9})$') {
        return "+91$($matches[1])"
    }
    return $null
}

function Format-PhoneDisplay([string]$phone) {
    $norm = Normalize-IndianPhone $phone
    if ($norm -and $norm -match '^\+91(\d{5})(\d{5})$') {
        return "+91 $($matches[1]) $($matches[2])"
    }
    return $phone.Trim()
}

function Add-AuditLog($db, $user, [string]$action, [string]$targetId = "", [string]$details = "", [string]$fallbackPhone = "") {
    $entry = [PSCustomObject]@{
        id        = "aud_" + [guid]::NewGuid().ToString("N").Substring(0, 10)
        timestamp = (Get-Date).ToUniversalTime().ToString("o")
        userId    = if ($user) { $user.id } else { "anonymous" }
        userName  = if ($user) { $user.name } else { "Unauthenticated" }
        userPhone = if ($user) { $user.phone } else { $fallbackPhone }
        userRole  = if ($user) { $user.role } else { "guest" }
        action    = $action
        targetId  = $targetId
        details   = $details
    }
    $logs = @($db.auditLogs) + $entry
    if ($logs.Count -gt 500) {
        $logs = @($logs[($logs.Count - 500)..($logs.Count - 1)])
    }
    $db.auditLogs = $logs
}

function Send-Json($res, [int]$statusCode, $payload) {
    $res.StatusCode = $statusCode
    $res.ContentType = "application/json; charset=utf-8"
    $res.Headers.Add("Cache-Control", "no-store")
    $json = $payload | ConvertTo-Json -Depth 12
    $bytes = $Utf8NoBom.GetBytes($json)
    $res.ContentLength64 = $bytes.Length
    $res.OutputStream.Write($bytes, 0, $bytes.Length)
    $res.OutputStream.Close()
}

function Read-JsonBody($req) {
    if (-not $req.HasEntityBody) { return $null }
    $reader = New-Object System.IO.StreamReader($req.InputStream, $Utf8NoBom)
    $raw = $reader.ReadToEnd()
    $reader.Close()
    if ([string]::IsNullOrWhiteSpace($raw)) { return $null }
    return ($raw | ConvertFrom-Json)
}

function Parse-QueryString([string]$rawQuery) {
    $map = @{}
    if ([string]::IsNullOrWhiteSpace($rawQuery)) { return $map }
    $q = $rawQuery.TrimStart('?')
    foreach ($pair in ($q -split '&')) {
        if ([string]::IsNullOrWhiteSpace($pair)) { continue }
        $kv = $pair -split '=', 2
        $k = [System.Uri]::UnescapeDataString(($kv[0] -replace '\+', ' '))
        $v = if ($kv.Count -gt 1) { [System.Uri]::UnescapeDataString(($kv[1] -replace '\+', ' ')) } else { "" }
        $map[$k] = $v
    }
    return $map
}

function Get-AuthUser($req, $db) {
    $token = $req.Headers["X-Session-Token"]
    if ([string]::IsNullOrWhiteSpace($token)) {
        $auth = $req.Headers["Authorization"]
        if ($auth -and $auth.StartsWith("Bearer ")) {
            $token = $auth.Substring(7).Trim()
        }
    }
    if ([string]::IsNullOrWhiteSpace($token)) { return $null }
    $prop = $db.sessions.PSObject.Properties[$token]
    if ($null -eq $prop) { return $null }
    $userId = $prop.Value.userId
    return ($db.users | Where-Object { $_.id -eq $userId } | Select-Object -First 1)
}

function Get-MimeType([string]$filePath) {
    $ext = [System.IO.Path]::GetExtension($filePath).ToLowerInvariant()
    switch ($ext) {
        ".html" { return "text/html; charset=utf-8" }
        ".css"  { return "text/css; charset=utf-8" }
        ".js"   { return "application/javascript; charset=utf-8" }
        ".json" { return "application/json; charset=utf-8" }
        ".webmanifest" { return "application/manifest+json; charset=utf-8" }
        ".svg"  { return "image/svg+xml" }
        ".png"  { return "image/png" }
        ".jpg"  { return "image/jpeg" }
        ".jpeg" { return "image/jpeg" }
        ".webp" { return "image/webp" }
        ".ico"  { return "image/x-icon" }
        default { return "application/octet-stream" }
    }
}

function Send-StaticFile($res, [string]$filePath) {
    if (-not (Test-Path $filePath -PathType Leaf)) {
        Send-Json $res 404 @{ error = "Not found" }
        return
    }
    $bytes = [System.IO.File]::ReadAllBytes($filePath)
    $res.StatusCode = 200
    $res.ContentType = Get-MimeType $filePath
    $res.ContentLength64 = $bytes.Length
    $res.OutputStream.Write($bytes, 0, $bytes.Length)
    $res.OutputStream.Close()
}

function Get-ContactRequestForUser($db, [string]$userId, [string]$profileId) {
    if ([string]::IsNullOrWhiteSpace($userId)) { return $null }
    return ($db.contactRequests | Where-Object {
        $_.requesterUserId -eq $userId -and $_.targetProfileId -eq $profileId
    } | Select-Object -Last 1)
}

function Build-PublicProfileSummary($profile, $viewerUser, $db) {
    $req = if ($viewerUser) { Get-ContactRequestForUser $db $viewerUser.id $profile.id } else { $null }
    $contactStatus = if ($req) { $req.status } else { "NONE" }
    $canSeeContact = ($viewerUser -and ($viewerUser.role -eq "admin" -or $viewerUser.id -eq $profile.ownerUserId -or $contactStatus -eq "APPROVED"))
    return [ordered]@{
        id              = $profile.id
        fullName        = $profile.fullName
        gender          = $profile.gender
        age             = $profile.age
        height          = $profile.height
        gotra           = $profile.gotra
        matha           = $profile.matha
        nakshatraRashi  = $profile.nakshatraRashi
        motherTongue    = $profile.motherTongue
        languagesSpoken = $profile.languagesSpoken
        education       = $profile.education
        profession      = $profile.profession
        city            = $profile.city
        familyOrigin    = $profile.familyOrigin
        bio             = $profile.bio
        photos          = @($profile.photos)
        photoCount      = @($profile.photos).Count
        status          = $profile.status
        addressVerified = [bool]$profile.addressVerified
        phoneVerified   = [bool]$profile.phoneVerified
        contactStatus   = $contactStatus
        canSeeContact   = [bool]$canSeeContact
        createdAt       = $profile.createdAt
    }
}

function Build-ProfileDetail($profile, $viewerUser, $db) {
    $req = if ($viewerUser) { Get-ContactRequestForUser $db $viewerUser.id $profile.id } else { $null }
    $contactStatus = if ($req) { $req.status } else { "NONE" }
    $canSeeContact = ($viewerUser -and ($viewerUser.role -eq "admin" -or $viewerUser.id -eq $profile.ownerUserId -or $contactStatus -eq "APPROVED"))
    return [ordered]@{
        id                 = $profile.id
        ownerUserId        = $profile.ownerUserId
        fullName           = $profile.fullName
        gender             = $profile.gender
        age                = $profile.age
        height             = $profile.height
        gotra              = $profile.gotra
        matha              = $profile.matha
        nakshatraRashi     = $profile.nakshatraRashi
        motherTongue       = $profile.motherTongue
        languagesSpoken    = $profile.languagesSpoken
        education          = $profile.education
        profession         = $profile.profession
        city               = $profile.city
        familyOrigin       = $profile.familyOrigin
        bio                = $profile.bio
        fatherName         = $profile.fatherName
        fatherOccupation   = $profile.fatherOccupation
        fatherCity         = $profile.fatherCity
        motherName         = $profile.motherName
        motherOccupation   = $profile.motherOccupation
        motherCity         = $profile.motherCity
        photos             = @($profile.photos)
        status             = $profile.status
        addressVerified    = [bool]$profile.addressVerified
        phoneVerified      = [bool]$profile.phoneVerified
        contactStatus      = $contactStatus
        canSeeContact      = [bool]$canSeeContact
        contactPhone       = if ($canSeeContact) { $profile.contactPhone } else { $null }
        residentialAddress = if ($canSeeContact) { $profile.residentialAddress } else { $null }
        createdAt          = $profile.createdAt
    }
}

function Get-AdminCounts($db) {
    $pendingProfiles = @($db.profiles | Where-Object { $_.status -eq "PENDING_ADMIN" }).Count
    $pendingContacts = @($db.contactRequests | Where-Object { $_.status -eq "PENDING_ADMIN" }).Count
    $openReports = @($db.reports | Where-Object { $_.status -eq "OPEN" }).Count
    return [ordered]@{
        pendingProfiles = $pendingProfiles
        pendingContacts = $pendingContacts
        openReports     = $openReports
        totalPending    = ($pendingProfiles + $pendingContacts + $openReports)
    }
}

Ensure-DbFile

$BackendPort = $Port + 1
$listener = New-Object System.Net.HttpListener
$prefix = "http://127.0.0.1:$BackendPort/"
$listener.Prefixes.Add($prefix)
$listener.Start()

Add-Type -TypeDefinition @"
using System;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Threading;
using System.Threading.Tasks;

public class LanTcpProxy {
    private readonly TcpListener _tcp;
    private readonly int _targetPort;
    private volatile bool _running = true;

    public LanTcpProxy(int listenPort, int targetPort) {
        _targetPort = targetPort;
        _tcp = new TcpListener(IPAddress.Any, listenPort);
    }

    public void Start() {
        _tcp.Start();
        Task.Run(async () => {
            while (_running) {
                try {
                    var client = await _tcp.AcceptTcpClientAsync().ConfigureAwait(false);
                    var unused = HandleClientAsync(client);
                } catch {
                    if (!_running) break;
                }
            }
        });
    }

    private async Task HandleClientAsync(TcpClient client) {
        using (client) {
            try {
                using (var backend = new TcpClient()) {
                    await backend.ConnectAsync(IPAddress.Loopback, _targetPort).ConfigureAwait(false);
                    using (var cs = client.GetStream())
                    using (var bs = backend.GetStream()) {
                        var t1 = cs.CopyToAsync(bs);
                        var t2 = bs.CopyToAsync(cs);
                        await Task.WhenAny(t1, t2).ConfigureAwait(false);
                    }
                }
            } catch {
            }
        }
    }

    public void Stop() {
        _running = false;
        try { _tcp.Stop(); } catch {}
    }
}
"@

$proxy = New-Object LanTcpProxy($Port, $BackendPort)
$proxy.Start()

$lanIps = @(Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object {
    $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*'
} | Select-Object -ExpandProperty IPAddress)

Write-Host "Madhwa Vivaha MVP server running:"
Write-Host "  Local:  http://127.0.0.1:$Port/"
foreach ($ip in $lanIps) {
    Write-Host "  Wi-Fi:  http://$ip`:$Port/"
}
Write-Host "Press Ctrl+C to stop."

try {
    while ($listener.IsListening) {
        $ctx = $listener.GetContext()
        $req = $ctx.Request
        $res = $ctx.Response

        try {
            $method = $req.HttpMethod.ToUpperInvariant()
            $path = $req.Url.AbsolutePath

            if ($method -eq "OPTIONS") {
                $res.StatusCode = 204
                $res.OutputStream.Close()
                continue
            }

            if ($path -eq "/api/health" -and $method -eq "GET") {
                Send-Json $res 200 @{ ok = $true; service = "madhwa-vivaha-mvp" }
                continue
            }

            $db = Load-Db

            # --- AUTH ROUTES ---
            if ($path -eq "/api/auth/send-otp" -and $method -eq "POST") {
                $body = Read-JsonBody $req
                $rawPhone = if ($body -and $body.phone) { [string]$body.phone } else { "" }
                $normPhone = Normalize-IndianPhone $rawPhone
                if (-not $normPhone) {
                    Send-Json $res 400 @{ error = "Please enter a valid 10-digit Indian mobile number (starting with 6, 7, 8, or 9)." }
                    continue
                }
                $displayPhone = Format-PhoneDisplay $normPhone
                $existingUser = $db.users | Where-Object { (Normalize-IndianPhone $_.phone) -eq $normPhone } | Select-Object -First 1
                $isNewUser = ($null -eq $existingUser)
                $code = if ($normPhone -in @("+919845022190", "+919845000001", "+919845166710")) { "482910" } else { "{0:D6}" -f (Get-Random -Minimum 100000 -Maximum 999999) }
                $otpEntry = [PSCustomObject]@{
                    code      = $code
                    phone     = $displayPhone
                    createdAt = (Get-Date).ToUniversalTime().ToString("o")
                }
                $db.otps | Add-Member -NotePropertyName $normPhone -NotePropertyValue $otpEntry -Force
                Add-AuditLog $db $existingUser "OTP_REQUESTED" "" ("Requested demo SMS OTP for " + $displayPhone + ($(if ($isNewUser) { " (new mobile)" } else { "" }))) $displayPhone
                Save-Db $db
                Send-Json $res 200 @{
                    ok        = $true
                    phone     = $displayPhone
                    demoCode  = $code
                    isNewUser = [bool]$isNewUser
                    message   = "Demo SMS code generated."
                }
                continue
            }

            if ($path -eq "/api/auth/verify-otp" -and $method -eq "POST") {
                $body = Read-JsonBody $req
                $rawPhone = if ($body -and $body.phone) { [string]$body.phone } else { "" }
                $code = if ($body -and $body.code) { ([string]$body.code).Trim() } else { "" }
                $normPhone = Normalize-IndianPhone $rawPhone
                if (-not $normPhone) {
                    Send-Json $res 400 @{ error = "Valid Indian mobile number is required." }
                    continue
                }
                $displayPhone = Format-PhoneDisplay $normPhone
                $otpProp = $db.otps.PSObject.Properties[$normPhone]
                if ($null -eq $otpProp -or $otpProp.Value.code -ne $code) {
                    Add-AuditLog $db $null "LOGIN_FAILED" "" ("Invalid SMS code entered for " + $displayPhone) $displayPhone
                    Save-Db $db
                    Send-Json $res 400 @{ error = "Invalid 6-digit SMS code. Please check the demo SMS banner." }
                    continue
                }

                $user = $db.users | Where-Object { (Normalize-IndianPhone $_.phone) -eq $normPhone } | Select-Object -First 1
                $isFirstTime = ($null -eq $user)
                if ($isFirstTime) {
                    $newName = if ($body.name) { ([string]$body.name).Trim() } else { "" }
                    if ($newName.Length -lt 2) {
                        Send-Json $res 400 @{ error = "First-time registration: please enter your full name (at least 2 characters)." }
                        continue
                    }
                    $user = [PSCustomObject]@{
                        id        = "usr_" + [guid]::NewGuid().ToString("N").Substring(0, 8)
                        phone     = $displayPhone
                        name      = $newName
                        role      = "member"
                        city      = "Bengaluru"
                        relation  = "Verified Community Member"
                        createdAt = (Get-Date).ToUniversalTime().ToString("o")
                    }
                    $db.users = @($db.users) + $user
                    Add-AuditLog $db $user "USER_REGISTERED" $user.id ("First-time registration completed by " + $user.name + " (" + $displayPhone + ")")
                }

                $db.otps.PSObject.Properties.Remove($normPhone)

                $token = [guid]::NewGuid().ToString("N")
                $sessObj = [PSCustomObject]@{
                    userId    = $user.id
                    createdAt = (Get-Date).ToUniversalTime().ToString("o")
                }
                $db.sessions | Add-Member -NotePropertyName $token -NotePropertyValue $sessObj -Force
                Add-AuditLog $db $user "LOGIN_SUCCESS" $user.id ("Signed in as " + $user.name + " (" + $user.role + ")")
                Save-Db $db

                Send-Json $res 200 @{
                    token       = $token
                    user        = $user
                    isNewUser   = [bool]$isFirstTime
                    adminCounts = (Get-AdminCounts $db)
                }
                continue
            }

            if ($path -eq "/api/auth/me" -and $method -eq "GET") {
                $user = Get-AuthUser $req $db
                if ($null -eq $user) {
                    Send-Json $res 401 @{ error = "Not signed in" }
                    continue
                }
                Send-Json $res 200 @{
                    user        = $user
                    adminCounts = (Get-AdminCounts $db)
                }
                continue
            }

            if ($path -eq "/api/auth/logout" -and $method -eq "POST") {
                $user = Get-AuthUser $req $db
                $token = $req.Headers["X-Session-Token"]
                if (-not [string]::IsNullOrWhiteSpace($token) -and $db.sessions.PSObject.Properties[$token]) {
                    $db.sessions.PSObject.Properties.Remove($token)
                }
                if ($user) {
                    Add-AuditLog $db $user "LOGOUT" $user.id ("Signed out: " + $user.name)
                }
                Save-Db $db
                Send-Json $res 200 @{ ok = $true }
                continue
            }

            # --- PHOTO UPLOAD ---
            if ($path -eq "/api/uploads" -and $method -eq "POST") {
                $user = Get-AuthUser $req $db
                if ($null -eq $user) {
                    Send-Json $res 401 @{ error = "Please sign in to upload photos." }
                    continue
                }
                $body = Read-JsonBody $req
                if (-not $body -or [string]::IsNullOrWhiteSpace($body.dataUrl)) {
                    Send-Json $res 400 @{ error = "Missing image data." }
                    continue
                }
                $dataUrl = [string]$body.dataUrl
                if ($dataUrl -notmatch '^data:image/(jpeg|jpg|png|webp);base64,(.+)$') {
                    Send-Json $res 400 @{ error = "Only JPEG, PNG, or WebP images are supported." }
                    continue
                }
                $ext = if ($matches[1] -eq "jpeg") { "jpg" } else { $matches[1] }
                $bytes = [Convert]::FromBase64String($matches[2])
                if ($bytes.Length -gt 5242880) {
                    Send-Json $res 400 @{ error = "Photo must be under 5 MB." }
                    continue
                }
                $fileName = "photo_" + [guid]::NewGuid().ToString("N").Substring(0, 12) + "." + $ext
                $savePath = Join-Path $UploadsDir $fileName
                [System.IO.File]::WriteAllBytes($savePath, $bytes)
                Add-AuditLog $db $user "PHOTO_UPLOADED" $fileName ("Uploaded profile photo " + $fileName)
                Save-Db $db
                Send-Json $res 201 @{ url = "/uploads/$fileName" }
                continue
            }

            # --- PUBLIC / MEMBER PROFILE ROUTES ---
            if ($path -eq "/api/profiles" -and $method -eq "GET") {
                $user = Get-AuthUser $req $db
                $q = Parse-QueryString $req.Url.Query
                $items = @($db.profiles | Where-Object { $_.status -eq "APPROVED" })

                if ($q.ContainsKey("city") -and -not [string]::IsNullOrWhiteSpace($q["city"])) {
                    $cityFilter = $q["city"].Trim().ToLowerInvariant()
                    $items = @($items | Where-Object {
                        $_.city.ToLowerInvariant().Contains($cityFilter) -or $_.familyOrigin.ToLowerInvariant().Contains($cityFilter)
                    })
                }
                if ($q.ContainsKey("matha") -and -not [string]::IsNullOrWhiteSpace($q["matha"]) -and $q["matha"] -ne "Any Matha") {
                    $mFilter = $q["matha"].Trim().ToLowerInvariant()
                    $items = @($items | Where-Object { $_.matha.ToLowerInvariant().Contains($mFilter) })
                }
                if ($q.ContainsKey("gotra") -and -not [string]::IsNullOrWhiteSpace($q["gotra"]) -and $q["gotra"] -ne "Any Gotra") {
                    $gFilter = $q["gotra"].Trim().ToLowerInvariant()
                    $items = @($items | Where-Object { $_.gotra.ToLowerInvariant() -eq $gFilter })
                }
                if ($q.ContainsKey("gender") -and -not [string]::IsNullOrWhiteSpace($q["gender"]) -and $q["gender"] -ne "All") {
                    $genFilter = $q["gender"].Trim().ToLowerInvariant()
                    $items = @($items | Where-Object { $_.gender.ToLowerInvariant() -eq $genFilter })
                }
                if ($q.ContainsKey("education") -and -not [string]::IsNullOrWhiteSpace($q["education"]) -and $q["education"] -ne "Any Degree") {
                    $edFilter = $q["education"].Trim().ToLowerInvariant()
                    if ($edFilter -match 'b\.e\.|m\.tech|eng') {
                        $items = @($items | Where-Object { $_.education -match 'B\.E\.|M\.Tech|B\.Tech|Eng' })
                    } elseif ($edFilter -match 'ca|mba') {
                        $items = @($items | Where-Object { $_.education -match 'CA|Chartered|MBA' })
                    } elseif ($edFilter -match 'mbbs|md') {
                        $items = @($items | Where-Object { $_.education -match 'MBBS|MD|BDS' })
                    } else {
                        $items = @($items | Where-Object { $_.education.ToLowerInvariant().Contains($edFilter) })
                    }
                }
                if ($q.ContainsKey("minAge") -and -not [string]::IsNullOrWhiteSpace($q["minAge"])) {
                    $minAge = [int]$q["minAge"]
                    $items = @($items | Where-Object { [int]$_.age -ge $minAge })
                }
                if ($q.ContainsKey("maxAge") -and -not [string]::IsNullOrWhiteSpace($q["maxAge"])) {
                    $maxAge = [int]$q["maxAge"]
                    $items = @($items | Where-Object { [int]$_.age -le $maxAge })
                }
                if ($q.ContainsKey("search") -and -not [string]::IsNullOrWhiteSpace($q["search"])) {
                    $s = $q["search"].Trim().ToLowerInvariant()
                    $items = @($items | Where-Object {
                        $_.fullName.ToLowerInvariant().Contains($s) -or
                        $_.city.ToLowerInvariant().Contains($s) -or
                        $_.gotra.ToLowerInvariant().Contains($s) -or
                        $_.matha.ToLowerInvariant().Contains($s) -or
                        $_.education.ToLowerInvariant().Contains($s)
                    })
                }

                $out = @()
                foreach ($p in $items) {
                    $out += (Build-PublicProfileSummary $p $user $db)
                }
                if ($user -and $q.Count -gt 0) {
                    $filterDesc = ($q.Keys | ForEach-Object { "$_=$($q[$_])" }) -join ", "
                    Add-AuditLog $db $user "SEARCH_FILTERED" "" ("Filtered profiles (" + $filterDesc + ") -> " + $out.Count + " results")
                    Save-Db $db
                }
                Send-Json $res 200 @{
                    profiles    = @($out)
                    total       = $out.Count
                    adminCounts = (Get-AdminCounts $db)
                }
                continue
            }

            if ($path -match '^/api/profiles/([^/]+)$' -and $method -eq "GET") {
                $pidVal = [System.Uri]::UnescapeDataString($matches[1])
                $user = Get-AuthUser $req $db
                $profile = $db.profiles | Where-Object { $_.id -eq $pidVal } | Select-Object -First 1
                if ($null -eq $profile) {
                    Send-Json $res 404 @{ error = "Profile not found" }
                    continue
                }
                $isPrivileged = ($user -and ($user.role -eq "admin" -or $user.id -eq $profile.ownerUserId))
                if ($profile.status -ne "APPROVED" -and -not $isPrivileged) {
                    Send-Json $res 403 @{ error = "Profile is awaiting admin approval." }
                    continue
                }
                if ($user) {
                    Add-AuditLog $db $user "PROFILE_VIEWED" $profile.id ("Viewed profile " + $profile.fullName + " (" + $profile.id + ")")
                    Save-Db $db
                }
                Send-Json $res 200 @{ profile = (Build-ProfileDetail $profile $user $db) }
                continue
            }

            if ($path -eq "/api/profiles" -and $method -eq "POST") {
                $user = Get-AuthUser $req $db
                if ($null -eq $user) {
                    Send-Json $res 401 @{ error = "Please sign in first." }
                    continue
                }
                $body = Read-JsonBody $req
                $photos = @($body.photos | Where-Object { -not [string]::IsNullOrWhiteSpace($_) })
                if ($photos.Count -lt 2 -or $photos.Count -gt 4) {
                    Send-Json $res 400 @{ error = "Please include between 2 and 4 photos." }
                    continue
                }
                if ([string]::IsNullOrWhiteSpace($body.fullName) -or [string]::IsNullOrWhiteSpace($body.bio) -or
                    [string]::IsNullOrWhiteSpace($body.contactPhone) -or [string]::IsNullOrWhiteSpace($body.residentialAddress)) {
                    Send-Json $res 400 @{ error = "Name, bio, parent phone, and residential address are required." }
                    continue
                }
                $ageVal = 0
                if (-not [int]::TryParse([string]$body.age, [ref]$ageVal) -or $ageVal -lt 18 -or $ageVal -gt 80) {
                    Send-Json $res 400 @{ error = "Please enter a valid age (18–80)." }
                    continue
                }

                $maxNum = 1047
                foreach ($ep in $db.profiles) {
                    if ($ep.id -match '^MV-(\d+)$') {
                        $n = [int]$matches[1]
                        if ($n -gt $maxNum) { $maxNum = $n }
                    }
                }
                $newId = "MV-" + ($maxNum + 1)

                $newProfile = [PSCustomObject]@{
                    id                 = $newId
                    ownerUserId        = $user.id
                    fullName           = ([string]$body.fullName).Trim()
                    gender             = if ($body.gender) { ([string]$body.gender).Trim() } else { "Bride" }
                    age                = $ageVal
                    height             = if ($body.height) { ([string]$body.height).Trim() } else { "5' 6`"" }
                    gotra              = if ($body.gotra) { ([string]$body.gotra).Trim() } else { "Kashyapa" }
                    matha              = if ($body.matha) { ([string]$body.matha).Trim() } else { "Uttaradi Matha" }
                    nakshatraRashi     = if ($body.nakshatraRashi) { ([string]$body.nakshatraRashi).Trim() } else { "Not specified" }
                    motherTongue       = if ($body.motherTongue) { ([string]$body.motherTongue).Trim() } else { "Kannada" }
                    languagesSpoken    = if ($body.languagesSpoken) { ([string]$body.languagesSpoken).Trim() } else { "Kannada, English" }
                    education          = if ($body.education) { ([string]$body.education).Trim() } else { "Graduate" }
                    profession         = if ($body.profession) { ([string]$body.profession).Trim() } else { "" }
                    city               = if ($body.city) { ([string]$body.city).Trim() } else { "Bengaluru" }
                    familyOrigin       = if ($body.familyOrigin) { ([string]$body.familyOrigin).Trim() } else { "" }
                    bio                = ([string]$body.bio).Trim()
                    fatherName         = if ($body.fatherName) { ([string]$body.fatherName).Trim() } else { "" }
                    fatherOccupation   = if ($body.fatherOccupation) { ([string]$body.fatherOccupation).Trim() } else { "" }
                    fatherCity         = if ($body.fatherCity) { ([string]$body.fatherCity).Trim() } else { "" }
                    motherName         = if ($body.motherName) { ([string]$body.motherName).Trim() } else { "" }
                    motherOccupation   = if ($body.motherOccupation) { ([string]$body.motherOccupation).Trim() } else { "" }
                    motherCity         = if ($body.motherCity) { ([string]$body.motherCity).Trim() } else { "" }
                    contactPhone       = Format-PhoneDisplay ([string]$body.contactPhone)
                    residentialAddress = ([string]$body.residentialAddress).Trim()
                    photos             = @($photos)
                    status             = "PENDING_ADMIN"
                    addressVerified    = $false
                    phoneVerified      = $false
                    createdAt          = (Get-Date).ToUniversalTime().ToString("o")
                }

                $db.profiles = @($db.profiles) + $newProfile
                Add-AuditLog $db $user "PROFILE_CREATED" $newId ("Submitted new profile " + $newProfile.fullName + " (" + $newId + ") for admin approval")
                Save-Db $db
                Send-Json $res 201 @{
                    profile     = (Build-ProfileDetail $newProfile $user $db)
                    adminCounts = (Get-AdminCounts $db)
                }
                continue
            }

            # --- CONTACT REQUESTS ---
            if ($path -eq "/api/contact-requests" -and $method -eq "POST") {
                $user = Get-AuthUser $req $db
                if ($null -eq $user) {
                    Send-Json $res 401 @{ error = "Please sign in to request contact details." }
                    continue
                }
                $body = Read-JsonBody $req
                $targetId = if ($body -and $body.targetProfileId) { [string]$body.targetProfileId } else { "" }
                $target = $db.profiles | Where-Object { $_.id -eq $targetId -and $_.status -eq "APPROVED" } | Select-Object -First 1
                if ($null -eq $target) {
                    Send-Json $res 404 @{ error = "Verified profile not found." }
                    continue
                }
                $existing = $db.contactRequests | Where-Object {
                    $_.requesterUserId -eq $user.id -and $_.targetProfileId -eq $targetId -and $_.status -in @("PENDING_ADMIN", "APPROVED")
                } | Select-Object -First 1
                if ($existing) {
                    Send-Json $res 200 @{ request = $existing; adminCounts = (Get-AdminCounts $db) }
                    continue
                }

                $newReq = [PSCustomObject]@{
                    id                = "req_" + [guid]::NewGuid().ToString("N").Substring(0, 8)
                    requesterUserId   = $user.id
                    requesterName     = $user.name
                    requesterPhone    = $user.phone
                    requesterRelation = if ($body.relationshipNote -and -not [string]::IsNullOrWhiteSpace($body.relationshipNote)) { ([string]$body.relationshipNote).Trim() } else { $user.relation }
                    targetProfileId   = $target.id
                    targetProfileName = $target.fullName
                    note              = if ($body.note) { ([string]$body.note).Trim() } else { "Requesting verified parent contact and residential address." }
                    status            = "PENDING_ADMIN"
                    createdAt         = (Get-Date).ToUniversalTime().ToString("o")
                    reviewedAt        = $null
                }

                $db.contactRequests = @($db.contactRequests) + $newReq
                Add-AuditLog $db $user "CONTACT_REQUESTED" $target.id ("Requested contact details for " + $target.fullName + " (" + $target.id + ")")
                Save-Db $db
                Send-Json $res 201 @{
                    request     = $newReq
                    adminCounts = (Get-AdminCounts $db)
                }
                continue
            }

            if ($path -eq "/api/my-requests" -and $method -eq "GET") {
                $user = Get-AuthUser $req $db
                if ($null -eq $user) {
                    Send-Json $res 401 @{ error = "Please sign in first." }
                    continue
                }
                $myReqs = @()
                foreach ($r in ($db.contactRequests | Where-Object { $_.requesterUserId -eq $user.id })) {
                    $prof = $db.profiles | Where-Object { $_.id -eq $r.targetProfileId } | Select-Object -First 1
                    $approved = ($r.status -eq "APPROVED")
                    $myReqs += [ordered]@{
                        id                 = $r.id
                        targetProfileId    = $r.targetProfileId
                        targetProfileName  = $r.targetProfileName
                        targetPhoto        = if ($prof -and @($prof.photos).Count -gt 0) { $prof.photos[0] } else { $null }
                        targetGotraMatha   = if ($prof) { "$($prof.gotra) Gotra • $($prof.matha)" } else { "" }
                        status             = $r.status
                        createdAt          = $r.createdAt
                        reviewedAt         = $r.reviewedAt
                        contactPhone       = if ($approved -and $prof) { $prof.contactPhone } else { $null }
                        residentialAddress = if ($approved -and $prof) { $prof.residentialAddress } else { $null }
                    }
                }
                $myProfiles = @()
                foreach ($p in ($db.profiles | Where-Object { $_.ownerUserId -eq $user.id })) {
                    $myProfiles += (Build-ProfileDetail $p $user $db)
                }
                Send-Json $res 200 @{
                    contactRequests   = @($myReqs)
                    submittedProfiles = @($myProfiles)
                    adminCounts       = (Get-AdminCounts $db)
                }
                continue
            }

            # --- REPORTS ---
            if ($path -eq "/api/reports" -and $method -eq "POST") {
                $user = Get-AuthUser $req $db
                if ($null -eq $user) {
                    Send-Json $res 401 @{ error = "Please sign in to submit a report." }
                    continue
                }
                $body = Read-JsonBody $req
                $pidVal = if ($body -and $body.profileId) { [string]$body.profileId } else { "" }
                $reason = if ($body -and $body.reason) { ([string]$body.reason).Trim() } else { "Profile details are wrong" }
                $prof = $db.profiles | Where-Object { $_.id -eq $pidVal } | Select-Object -First 1
                if ($null -eq $prof) {
                    Send-Json $res 404 @{ error = "Profile not found." }
                    continue
                }
                $rep = [PSCustomObject]@{
                    id               = "rep_" + [guid]::NewGuid().ToString("N").Substring(0, 8)
                    profileId        = $prof.id
                    profileName      = $prof.fullName
                    reporterUserId   = $user.id
                    reporterName     = $user.name
                    reason           = $reason
                    status           = "OPEN"
                    createdAt        = (Get-Date).ToUniversalTime().ToString("o")
                }
                $db.reports = @($db.reports) + $rep
                Add-AuditLog $db $user "PROFILE_REPORTED" $prof.id ("Reported " + $prof.fullName + " (" + $prof.id + "): " + $reason)
                Save-Db $db
                Send-Json $res 201 @{
                    report      = $rep
                    adminCounts = (Get-AdminCounts $db)
                }
                continue
            }

            # --- ADMIN ROUTES (Role-Protected) ---
            if ($path.StartsWith("/api/admin")) {
                $user = Get-AuthUser $req $db
                if ($null -eq $user -or $user.role -ne "admin") {
                    Send-Json $res 403 @{ error = "Admin authorization required." }
                    continue
                }

                if ($path -eq "/api/admin/queue" -and $method -eq "GET") {
                    $pendingProfiles = @($db.profiles | Where-Object { $_.status -eq "PENDING_ADMIN" })
                    $pendingContacts = @($db.contactRequests | Where-Object { $_.status -eq "PENDING_ADMIN" })
                    $openReports = @($db.reports | Where-Object { $_.status -eq "OPEN" })
                    Send-Json $res 200 @{
                        pendingProfiles = @($pendingProfiles)
                        pendingContacts = @($pendingContacts)
                        openReports     = @($openReports)
                        counts          = (Get-AdminCounts $db)
                    }
                    continue
                }

                if ($path -match '^/api/admin/profiles/([^/]+)/decision$' -and $method -eq "POST") {
                    $pidVal = [System.Uri]::UnescapeDataString($matches[1])
                    $body = Read-JsonBody $req
                    $decision = if ($body -and $body.decision) { ([string]$body.decision).ToUpperInvariant() } else { "" }
                    $prof = $db.profiles | Where-Object { $_.id -eq $pidVal } | Select-Object -First 1
                    if ($null -eq $prof) {
                        Send-Json $res 404 @{ error = "Profile not found" }
                        continue
                    }
                    if ($decision -eq "APPROVE") {
                        $prof.status = "APPROVED"
                        $prof.addressVerified = $true
                        $prof.phoneVerified = $true
                    } elseif ($decision -eq "DECLINE") {
                        $prof.status = "DECLINED"
                    } else {
                        Send-Json $res 400 @{ error = "Decision must be APPROVE or DECLINE" }
                        continue
                    }
                    Add-AuditLog $db $user "ADMIN_PROFILE_DECISION" $prof.id ("Admin " + $decision + " profile " + $prof.fullName + " (" + $prof.id + ")")
                    Save-Db $db
                    Send-Json $res 200 @{
                        profile     = $prof
                        counts      = (Get-AdminCounts $db)
                    }
                    continue
                }

                if ($path -match '^/api/admin/contact-requests/([^/]+)/decision$' -and $method -eq "POST") {
                    $rid = [System.Uri]::UnescapeDataString($matches[1])
                    $body = Read-JsonBody $req
                    $decision = if ($body -and $body.decision) { ([string]$body.decision).ToUpperInvariant() } else { "" }
                    $creq = $db.contactRequests | Where-Object { $_.id -eq $rid } | Select-Object -First 1
                    if ($null -eq $creq) {
                        Send-Json $res 404 @{ error = "Contact request not found" }
                        continue
                    }
                    if ($decision -eq "APPROVE") {
                        $creq.status = "APPROVED"
                    } elseif ($decision -eq "HOLD") {
                        $creq.status = "HELD"
                    } else {
                        Send-Json $res 400 @{ error = "Decision must be APPROVE or HOLD" }
                        continue
                    }
                    $creq.reviewedAt = (Get-Date).ToUniversalTime().ToString("o")
                    Add-AuditLog $db $user "ADMIN_CONTACT_DECISION" $creq.targetProfileId ("Admin " + $decision + " contact request for " + $creq.requesterName + " -> " + $creq.targetProfileName)
                    Save-Db $db
                    Send-Json $res 200 @{
                        request = $creq
                        counts  = (Get-AdminCounts $db)
                    }
                    continue
                }

                if ($path -match '^/api/admin/reports/([^/]+)/resolve$' -and $method -eq "POST") {
                    $repId = [System.Uri]::UnescapeDataString($matches[1])
                    $body = Read-JsonBody $req
                    $action = if ($body -and $body.action) { ([string]$body.action).ToUpperInvariant() } else { "DISMISS" }
                    $rep = $db.reports | Where-Object { $_.id -eq $repId } | Select-Object -First 1
                    if ($null -eq $rep) {
                        Send-Json $res 404 @{ error = "Report not found" }
                        continue
                    }
                    $rep.status = "RESOLVED"
                    if ($action -eq "SUSPEND_PROFILE") {
                        $p = $db.profiles | Where-Object { $_.id -eq $rep.profileId } | Select-Object -First 1
                        if ($p) { $p.status = "DECLINED" }
                    }
                    Add-AuditLog $db $user "ADMIN_REPORT_RESOLVED" $rep.profileId ("Admin resolved report " + $rep.id + " (" + $action + ") on " + $rep.profileName)
                    Save-Db $db
                    Send-Json $res 200 @{
                        report = $rep
                        counts = (Get-AdminCounts $db)
                    }
                    continue
                }

                if ($path -eq "/api/admin/audit" -and $method -eq "GET") {
                    $q = Parse-QueryString $req.Url.Query
                    $logs = @($db.auditLogs)
                    $allUsers = @($db.users)
                    $allProfiles = @($db.profiles)
                    $allRequests = @($db.contactRequests)
                    $allReports = @($db.reports)

                    # Analytics computed across full audit log
                    $loginEvents = @($logs | Where-Object { $_.action -eq "LOGIN_SUCCESS" })
                    $viewEvents = @($logs | Where-Object { $_.action -eq "PROFILE_VIEWED" })

                    $topViewedMap = @{}
                    foreach ($ve in $viewEvents) {
                        if (-not [string]::IsNullOrWhiteSpace($ve.targetId)) {
                            if (-not $topViewedMap.ContainsKey($ve.targetId)) { $topViewedMap[$ve.targetId] = 0 }
                            $topViewedMap[$ve.targetId] += 1
                        }
                    }
                    $topViewed = @()
                    foreach ($kv in ($topViewedMap.GetEnumerator() | Sort-Object Value -Descending | Select-Object -First 5)) {
                        $prof = $allProfiles | Where-Object { $_.id -eq $kv.Key } | Select-Object -First 1
                        $topViewed += [ordered]@{
                            profileId   = $kv.Key
                            profileName = if ($prof) { $prof.fullName } else { $kv.Key }
                            views       = $kv.Value
                        }
                    }

                    $userSummaries = @()
                    foreach ($u in $allUsers) {
                        $uLogs = @($logs | Where-Object { $_.userId -eq $u.id })
                        $uLogins = @($uLogs | Where-Object { $_.action -eq "LOGIN_SUCCESS" })
                        $lastEvent = if ($uLogs.Count -gt 0) { $uLogs[$uLogs.Count - 1] } else { $null }
                        $lastLogin = if ($uLogins.Count -gt 0) { $uLogins[$uLogins.Count - 1] } else { $null }
                        $userSummaries += [ordered]@{
                            id          = $u.id
                            name        = $u.name
                            phone       = $u.phone
                            role        = $u.role
                            loginCount  = $uLogins.Count
                            actionCount = $uLogs.Count
                            lastLoginAt = if ($lastLogin) { $lastLogin.timestamp } else { $null }
                            lastAction  = if ($lastEvent) { $lastEvent.action } else { "NONE" }
                        }
                    }
                    $userSummaries = @($userSummaries | Sort-Object { if ($_.lastLoginAt) { $_.lastLoginAt } else { "" } } -Descending)

                    # Filter audit log list for UI
                    $filtered = $logs
                    if ($q.ContainsKey("category") -and -not [string]::IsNullOrWhiteSpace($q["category"]) -and $q["category"] -ne "ALL") {
                        $cat = $q["category"].ToUpperInvariant()
                        switch ($cat) {
                            "AUTH" { $filtered = @($filtered | Where-Object { $_.action -in @("OTP_REQUESTED", "USER_REGISTERED", "LOGIN_SUCCESS", "LOGIN_FAILED", "LOGOUT") }) }
                            "VIEWS" { $filtered = @($filtered | Where-Object { $_.action -in @("PROFILE_VIEWED", "SEARCH_FILTERED") }) }
                            "CONTACTS" { $filtered = @($filtered | Where-Object { $_.action -in @("CONTACT_REQUESTED", "ADMIN_CONTACT_DECISION") }) }
                            "PROFILES" { $filtered = @($filtered | Where-Object { $_.action -in @("PROFILE_CREATED", "PHOTO_UPLOADED", "ADMIN_PROFILE_DECISION") }) }
                            "ADMIN" { $filtered = @($filtered | Where-Object { $_.action -in @("ADMIN_PROFILE_DECISION", "ADMIN_CONTACT_DECISION", "ADMIN_REPORT_RESOLVED", "PROFILE_REPORTED") }) }
                        }
                    }
                    if ($q.ContainsKey("search") -and -not [string]::IsNullOrWhiteSpace($q["search"])) {
                        $s = $q["search"].Trim().ToLowerInvariant()
                        $filtered = @($filtered | Where-Object {
                            $_.userName.ToLowerInvariant().Contains($s) -or
                            $_.userPhone.ToLowerInvariant().Contains($s) -or
                            $_.details.ToLowerInvariant().Contains($s) -or
                            $_.action.ToLowerInvariant().Contains($s)
                        })
                    }

                    # Reverse chronological, max 150
                    $rev = @()
                    for ($i = $filtered.Count - 1; $i -ge 0 -and $rev.Count -lt 150; $i--) {
                        $rev += $filtered[$i]
                    }

                    $analytics = [ordered]@{
                        totalUsers            = $allUsers.Count
                        totalLogins           = $loginEvents.Count
                        uniqueLoggedInUsers   = @($loginEvents | Select-Object -ExpandProperty userId -Unique).Count
                        totalProfileViews     = $viewEvents.Count
                        approvedProfilesCount = @($allProfiles | Where-Object { $_.status -eq "APPROVED" }).Count
                        pendingProfilesCount  = @($allProfiles | Where-Object { $_.status -eq "PENDING_ADMIN" }).Count
                        declinedProfilesCount = @($allProfiles | Where-Object { $_.status -eq "DECLINED" }).Count
                        totalContactRequests  = $allRequests.Count
                        approvedContactsCount = @($allRequests | Where-Object { $_.status -eq "APPROVED" }).Count
                        pendingContactsCount  = @($allRequests | Where-Object { $_.status -eq "PENDING_ADMIN" }).Count
                        openReportsCount      = @($allReports | Where-Object { $_.status -eq "OPEN" }).Count
                        totalAuditEvents      = $logs.Count
                        topViewedProfiles     = @($topViewed)
                        userSummaries         = @($userSummaries)
                    }

                    Send-Json $res 200 @{
                        analytics = $analytics
                        events    = @($rev)
                        counts    = (Get-AdminCounts $db)
                    }
                    continue
                }
            }

            # --- STATIC FILES ---
            if ($path.StartsWith("/uploads/")) {
                $rel = $path.Substring(9).Replace('/', '\')
                if ($rel.Contains("..")) {
                    Send-Json $res 403 @{ error = "Forbidden" }
                    continue
                }
                Send-StaticFile $res (Join-Path $UploadsDir $rel)
                continue
            }

            if ($path -eq "/") {
                Send-StaticFile $res (Join-Path $PublicDir "index.html")
                continue
            }

            $relStatic = $path.TrimStart('/').Replace('/', '\')
            if ($relStatic.Contains("..")) {
                Send-Json $res 403 @{ error = "Forbidden" }
                continue
            }
            $candidate = Join-Path $PublicDir $relStatic
            if (Test-Path $candidate -PathType Leaf) {
                Send-StaticFile $res $candidate
            } else {
                # SPA fallback for clean paths
                Send-StaticFile $res (Join-Path $PublicDir "index.html")
            }
        } catch {
            try {
                Send-Json $res 500 @{ error = $_.Exception.Message }
            } catch {}
        }
    }
} finally {
    if ($proxy) { $proxy.Stop() }
    $listener.Stop()
    $listener.Close()
}
