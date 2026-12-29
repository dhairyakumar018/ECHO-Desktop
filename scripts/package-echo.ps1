[CmdletBinding(DefaultParameterSetName='Identity')]
param(
 [Parameter(Mandatory)][string]$Executable,
 [Parameter(Mandatory,ParameterSetName='Validation')][switch]$ValidationOnly,
 [Parameter(Mandatory,ParameterSetName='Identity')][ValidatePattern('^[a-zA-Z0-9.-]{3,50}$')][string]$Identity,
 [Parameter(Mandatory,ParameterSetName='Identity')][ValidatePattern('^CN=.+')][string]$Publisher,
 [Parameter(Mandatory,ParameterSetName='Identity')][string]$PublisherDisplayName,
 [Parameter(Mandatory,ParameterSetName='Identity')][string]$DisplayName,
 [version]$Version='1.0.0.0'
)
$ErrorActionPreference='Stop'
if ($Version.Major -lt 1 -or $Version.Revision -ne 0 -or [Math]::Max($Version.Major,[Math]::Max($Version.Minor,$Version.Build)) -gt 65535) {throw 'Use a Store version such as 1.0.0.0 ending in zero.'}
if ($ValidationOnly) {
 $Identity='EchoDesktop.Validation'
 $Publisher='CN=EchoDesktopValidation'
 $PublisherDisplayName='Local build validation'
 $DisplayName='ECHO Desktop Validation'
}
$root=Split-Path $PSScriptRoot
$tool=Get-ChildItem (Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Windows Kits\10\bin\10.*\x64\makeappx.exe') | Sort-Object { [version]$_.Directory.Parent.Name } -Descending | Select-Object -First 1
if (!$tool) {throw 'Windows SDK packaging tools required.'}
$work=Join-Path $root ('artifacts\msix-'+[guid]::NewGuid())
$stage=Join-Path $work 'payload'
$assets=Join-Path $stage 'Assets'
New-Item -ItemType Directory -Path $assets -Force | Out-Null
Copy-Item -LiteralPath $Executable -Destination "$stage\ECHO-Desktop.exe"
Copy-Item -LiteralPath "$root\LICENSE" -Destination "$stage\LICENSE.txt"
Add-Type -AssemblyName System.Drawing
$icon=[Drawing.Image]::FromFile("$root\src-rust\icons\icon.png")
try {
 foreach($size in 44,50,150) {
  $bitmap=[Drawing.Bitmap]::new($icon,$size,$size)
  try { $bitmap.Save("$assets\Logo$size.png",[Drawing.Imaging.ImageFormat]::Png) }
  finally { $bitmap.Dispose() }
 }
} finally { $icon.Dispose() }
[xml]$xml=@'
<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10"
 xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10"
 xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities"
 IgnorableNamespaces="uap rescap">
 <Identity Name="" Publisher="" Version="" ProcessorArchitecture="x64"/>
 <Properties><DisplayName/><PublisherDisplayName/><Logo>Assets\Logo50.png</Logo></Properties>
 <Dependencies><TargetDeviceFamily Name="Windows.Desktop" MinVersion="10.0.22000.0" MaxVersionTested="10.0.26100.0"/></Dependencies>
 <Resources><Resource Language="en-US"/></Resources>
 <Applications><Application Id="EchoDesktop" Executable="ECHO-Desktop.exe" EntryPoint="Windows.FullTrustApplication">
  <uap:VisualElements DisplayName="" Description="Desktop assistant for text, voice and reviewed actions" BackgroundColor="#111419" Square44x44Logo="Assets\Logo44.png" Square150x150Logo="Assets\Logo150.png"/>
 </Application></Applications>
 <Capabilities><Capability Name="internetClient"/><rescap:Capability Name="runFullTrust"/><DeviceCapability Name="microphone"/></Capabilities>
</Package>
'@
$xml.Package.Identity.Name=$Identity
$xml.Package.Identity.Publisher=$Publisher
$xml.Package.Identity.Version=$Version.ToString()
$xml.Package.Properties.DisplayName=$DisplayName
$xml.Package.Properties.PublisherDisplayName=$PublisherDisplayName
$xml.Package.Applications.Application.VisualElements.DisplayName=$DisplayName
$xml.Save("$stage\AppxManifest.xml")
$label=if ($ValidationOnly) {'validation-only'} else {'submission'}
$file="$work\ECHO-$label-x64.msix"
& $tool.FullName pack /d $stage /p $file | Out-Host
if ($LASTEXITCODE) {throw 'MSIX validation failed'}
& $tool.FullName unpack /p $file /d "$work\check" | Out-Host
if ($LASTEXITCODE -or (Get-FileHash "$work\check\ECHO-Desktop.exe").Hash -ne (Get-FileHash $Executable).Hash) {throw 'Round-trip verification failed'}
$file
