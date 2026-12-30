# Installe BTP IA avec Edge comme le ferait une personne, l'ouvre par son raccourci et photographie l'écran (machine jetable de GitHub).
param([Parameter(Mandatory)][string]$Adresse)
$ErrorActionPreference = 'Stop'
if (-not $env:CI) { throw "Réservé à GitHub Actions : ce script change les réglages d'Edge." }
New-Item -ItemType Directory -Force essais | Out-Null
$edge = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
"Edge $((Get-Item $edge).VersionInfo.ProductVersion), $((Get-CimInstance Win32_OperatingSystem).Caption)"

function Photo($nom) {
  Add-Type -AssemblyName System.Windows.Forms, System.Drawing
  $r = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $b = New-Object System.Drawing.Bitmap $r.Width, $r.Height
  [System.Drawing.Graphics]::FromImage($b).CopyFromScreen($r.Location, [System.Drawing.Point]::Empty, $r.Size)
  $b.Save("$PWD\essais\$nom.png")
}

# Installation demandée par réglage d'entreprise : même résultat que le bouton, sans clic à simuler.
$cle = 'HKLM:\SOFTWARE\Policies\Microsoft\Edge'
New-Item -Force $cle | Out-Null
Set-ItemProperty $cle HideFirstRunExperience 1 -Type DWord
Set-ItemProperty $cle WebAppInstallForceList (ConvertTo-Json -Compress -AsArray @(@{ url = "$Adresse/"; default_launch_container = 'window'; create_desktop_shortcut = $true }))
Start-Process $edge 'about:blank'

$lien = $null
foreach ($i in 1..40) {
  Start-Sleep 3
  $lien = Get-ChildItem "$env:USERPROFILE\Desktop", "$env:PUBLIC\Desktop", "$env:APPDATA\Microsoft\Windows\Start Menu\Programs" -Recurse -Filter 'BTP IA*.lnk' -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($lien) { break }
}
if (-not $lien) { Photo 'echec'; throw "BTP IA n'a pas été installée" }
"Raccourci : $($lien.FullName)"
$cible = (New-Object -ComObject WScript.Shell).CreateShortcut($lien.FullName)
"Commande : $($cible.TargetPath) $($cible.Arguments)"

Get-Process msedge | Stop-Process -Force
Start-Sleep 2
Start-Process $lien.FullName
$fenetre = $null
foreach ($i in 1..20) {
  Start-Sleep 2
  $fenetre = Get-Process | Where-Object { $_.MainWindowTitle -match 'BTP IA' } | Select-Object -First 1
  if ($fenetre) { break }
}
Start-Sleep 6
Photo 'application'
if (-not $fenetre) { throw "La fenêtre BTP IA ne s'est pas ouverte" }
"Fenêtre : $($fenetre.MainWindowTitle)"
