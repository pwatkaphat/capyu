param([string]$Root = "native/app")
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
$asm = [Reflection.Assembly]::LoadFrom((Resolve-Path "$Root/CapyU.exe"))
$layer = $asm.GetType('CapyU.PetInput')
if (!$layer) { throw 'No native drag or right-click target over the transparent WebView' }
$inputForm = [Activator]::CreateInstance($layer)
$events = [Collections.Generic.List[string]]::new()
$inputForm.MoveBy = [Action[int,int]]{param($dx,$dy) $events.Add("move $dx $dy")}
$inputForm.DropPet = [Action]{$events.Add('drop')}
$inputForm.ShowMenu = [Action]{$events.Add('menu')}
$inputForm.Signal = [Action[string]]{param($s) $events.Add($s)}
function Send-PetEvent($kind,$button,$x,$y) {
  $e = [Windows.Forms.MouseEventArgs]::new($button,1,$x,$y,0)
  $layer.GetMethod("OnMouse$kind",[Reflection.BindingFlags]'Instance,NonPublic').Invoke($inputForm,@($e))
}
try {
  Send-PetEvent Down Left 10 10
  Send-PetEvent Move Left 11 10
  Send-PetEvent Move Left 32 18
  Send-PetEvent Up Left 32 18
  Send-PetEvent Up Right 32 18
  $events -join ','
  if (($events -join ',') -ne 'right,move 22 8,drop,jump,menu') {throw 'drag/menu failed'}
} finally { $inputForm.Dispose() }
