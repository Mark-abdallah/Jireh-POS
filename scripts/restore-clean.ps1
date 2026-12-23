# رجّع Jireh POS لنقطة البداية النضيفة (المنيو والوصفات بس، ومعالج الافتتاح) بعد التجربة.
# كل اللي اتعمل في التجربة بيتنقل لنسخة احتياطي، مش بيتمسح.
param([string]$DataDir = (Join-Path $env:APPDATA "JirehPOS"), [switch]$Quiet)
Add-Type -AssemblyName System.Windows.Forms
function Say($text, $buttons = "OK", $icon = "Information") { if ($Quiet) { Write-Host $text; return "Yes" } return [System.Windows.Forms.MessageBox]::Show($text, "Jireh POS", $buttons, $icon) }
$title = 'Jireh POS'
$data = $DataDir
$clean = Join-Path $data 'backups\clean-start\jireh.db'
if (-not (Test-Path $clean)) { (Say 'مفيش نسخة البداية النضيفة' 'OK' 'Error') | Out-Null; exit 1 }
if (Get-Process | Where-Object { $_.ProcessName -like 'Jireh*' }) {
  (Say 'اقفل البرنامج الأول وبعدين افتح الملف ده تاني' 'OK' 'Warning') | Out-Null; exit 1
}
$ok = (Say "هترجّع البرنامج جديد: المنيو والوصفات بس، ويبدأ بمعالج الافتتاح.`nكل اللي اتعمل في التجربة هيتحفظ في نسخة احتياطي. تكمّل؟" 'YesNo' 'Question')
if ($ok -ne 'Yes') { exit 0 }
$keep = Join-Path $data ('backups\test-run-' + (Get-Date -Format 'yyyy-MM-dd_HH-mm-ss'))
New-Item -ItemType Directory -Force $keep | Out-Null
foreach ($name in 'jireh.db', 'jireh.db-wal', 'jireh.db-shm', 'attendance', 'proofs') {
  $p = Join-Path $data $name
  if (Test-Path $p) { Move-Item $p $keep }
}
Copy-Item $clean (Join-Path $data 'jireh.db')
(Say "البرنامج رجع جديد. افتحه وهيبدأ بمعالج الافتتاح.`nالتجربة اتحفظت في:`n$keep" 'OK' 'Information') | Out-Null
