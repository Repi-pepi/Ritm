$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
Set-Location $PSScriptRoot
$build = Join-Path $PSScriptRoot '.build'
if (-not $env:JAVA_HOME) {
    $env:JAVA_HOME = (Get-ChildItem "$build/jdk" -Directory | Select-Object -First 1).FullName
}
$sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { "$build/android" }
$tools = "$sdk/build-tools/35.0.0"
$platform = "$sdk/platforms/android-35/android.jar"
$out = "$build/apk"
New-Item -ItemType Directory -Force "$out/assets", "$out/classes", "$out/dex", dist | Out-Null
Copy-Item index.html, app.js, cloud.js "$out/assets"
Copy-Item alarm.html, alarm.js "$out/assets"
node make-alarm.cjs "$out/assets/alarm.wav"
$sources = @(Get-ChildItem android -Filter *.java | ForEach-Object FullName)
& "$env:JAVA_HOME/bin/javac.exe" -encoding UTF-8 --release 8 -classpath $platform -d "$out/classes" $sources
$classes = @(Get-ChildItem "$out/classes" -Recurse -Filter *.class | ForEach-Object FullName)
& "$tools/d8.bat" --min-api 26 --lib $platform --output "$out/dex" $classes
& "$tools/aapt2.exe" compile --dir android/res -o "$out/resources.zip"
& "$tools/aapt2.exe" link -I $platform --manifest android/AndroidManifest.xml -A "$out/assets" -o "$out/unsigned.apk" "$out/resources.zip"
Push-Location "$out/dex"
try { & "$tools/aapt.exe" add "$out/unsigned.apk" classes.dex }
finally { Pop-Location }
& "$tools/zipalign.exe" -f 4 "$out/unsigned.apk" "$out/aligned.apk"
$key = "$build/local-debug.keystore"
if (!(Test-Path $key)) {
    & "$env:JAVA_HOME/bin/keytool.exe" -genkeypair -keystore $key -storepass android -keypass android -alias ritm -keyalg RSA -keysize 2048 -validity 10000 -dname 'CN=Ritm Local Build'
}
& "$tools/apksigner.bat" sign --v4-signing-enabled false --ks $key --ks-pass pass:android --key-pass pass:android --out dist/Ritm.apk "$out/aligned.apk"
& "$tools/apksigner.bat" verify --verbose dist/Ritm.apk
