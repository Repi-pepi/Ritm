$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
Set-Location $PSScriptRoot
$runtime = '.build/desktop/node_modules/electron/dist'
$package = '.build/windows/Ritm'
$app = "$package/resources/app"
New-Item -ItemType Directory -Force $package, dist | Out-Null
Copy-Item "$runtime/*" $package -Recurse -Force
Move-Item "$package/electron.exe" "$package/Ritm.exe" -Force
New-Item -ItemType Directory -Force $app | Out-Null
Copy-Item index.html, app.js, cloud.js, windows/main.cjs, windows/preload.cjs, windows/package.json, windows/tray.html, windows/tray.js, windows/tray-preload.cjs $app
Copy-Item alarm.html, alarm.js, windows/alarm-preload.cjs $app
node make-alarm.cjs "$app/alarm.wav"
Add-Type -AssemblyName System.Drawing
$bitmap = [System.Drawing.Bitmap]::new(64, 64)
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$graphics.SmoothingMode = 'AntiAlias'
$graphics.Clear([System.Drawing.Color]::Transparent)
$background = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(21,39,30))
$face = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(36,70,53))
$graphics.FillEllipse($background, 1, 1, 62, 62)
$graphics.FillEllipse($face, 7, 7, 50, 50)
$ring = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(188,247,120), 3.4)
$ring.StartCap = 'Round'
$ring.EndCap = 'Round'
$graphics.DrawArc($ring, 14, 14, 36, 36, 25, 300)
$pen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(239,255,217), 4.2)
$pen.StartCap = 'Round'
$pen.EndCap = 'Round'
$pen.LineJoin = 'Round'
$points = [System.Drawing.Point[]]@(
    [System.Drawing.Point]::new(23,32)
    [System.Drawing.Point]::new(30,39)
    [System.Drawing.Point]::new(44,25)
)
$graphics.DrawLines($pen, $points)
$bitmap.Save((Join-Path $PSScriptRoot "$app/icon.png"), [System.Drawing.Imaging.ImageFormat]::Png)
$pen.Dispose()
$ring.Dispose()
$face.Dispose()
$background.Dispose()
$graphics.Dispose()
$bitmap.Dispose()
tar.exe -a -cf dist/Ritm-Windows.zip -C .build/windows Ritm
