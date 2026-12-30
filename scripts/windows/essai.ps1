# Installe BTP IA dans Edge, l'ouvre dans sa fenêtre et photographie l'écran (machine jetable de GitHub).
param([Parameter(Mandatory)][string]$Adresse)
$ErrorActionPreference = 'Stop'
if (-not $env:CI) { throw 'Réservé à GitHub Actions.' }
New-Item -ItemType Directory -Force essais | Out-Null
(Get-CimInstance Win32_OperatingSystem).Caption
$edge = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
$essai = Start-Process node -ArgumentList 'scripts/windows/installer.mjs', "`"$edge`"", $Adresse, '15' -NoNewWindow -PassThru -RedirectStandardOutput essais\journal.txt -RedirectStandardError essais\erreurs.txt
$null = $essai.Handle # sans cela, le code de sortie est perdu
foreach ($i in 1..80) {
  if ($essai.HasExited -or (Select-String -Quiet 'Ouverte' essais\journal.txt)) { break }
  Start-Sleep 1
}
Start-Sleep 2
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$r = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$b = New-Object System.Drawing.Bitmap $r.Width, $r.Height
[System.Drawing.Graphics]::FromImage($b).CopyFromScreen($r.Location, [System.Drawing.Point]::Empty, $r.Size)
$b.Save("$PWD\essais\ecran.jpg", [System.Drawing.Imaging.ImageFormat]::Jpeg)
$liens = Get-ChildItem "$env:USERPROFILE\Desktop", "$env:APPDATA\Microsoft\Windows\Start Menu\Programs" -Recurse -Filter '*BTP IA*.lnk' -ErrorAction SilentlyContinue
$essai.WaitForExit()
Get-Content essais\journal.txt, essais\erreurs.txt -Encoding utf8
$liens | ForEach-Object { "Raccourci : $($_.FullName)" }
"IMAGE $([Convert]::ToBase64String([IO.File]::ReadAllBytes("$PWD\essais\ecran.jpg")))"
if ($essai.ExitCode -ne 0) { throw "L'essai a échoué" }
if (-not $liens) { throw 'Aucun raccourci dans Windows' }
