# Run interactively with PowerShell 7. Only pass secrets over stdin.
$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    $values = @{}
    foreach ($name in 'GITHUB_CLIENT_SECRET','HITHINK_FINANCE_API_KEY') {
        $values[$name] = (Read-Host "$name" -MaskInput).Trim()
        if (!$values[$name]) { throw "Missing $name" }
    }
    $values | ConvertTo-Json -Compress | node ./node_modules/wrangler/bin/wrangler.js secret bulk --config wrangler.local.jsonc
    if ($LASTEXITCODE -ne 0) { throw 'Upload failed' }
} finally {
    if ($values) { $values.Clear() }
    Pop-Location
}
