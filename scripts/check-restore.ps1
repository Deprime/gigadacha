param(
  [Parameter(Mandatory)][string]$SourceDatabase,
  [Parameter(Mandatory)][string]$PostgresBin,
  [Parameter(Mandatory)][string]$BackupDirectory
)
$ErrorActionPreference = 'Stop'
if ($SourceDatabase -notmatch '^[a-zA-Z_][a-zA-Z0-9_]*$') { throw 'Expected a database name' }
$suffix = [guid]::NewGuid().ToString('N')
$target = "pilot_restore_$suffix"
$null = New-Item -ItemType Directory -Force -Path $BackupDirectory
$archive = Join-Path $BackupDirectory "$SourceDatabase-$suffix.dump"

function Run-Pg([string]$Tool, [string[]]$Arguments) {
  & (Join-Path $PostgresBin "$Tool.exe") @Arguments
  if ($LASTEXITCODE -ne 0) { throw "$Tool failed ($LASTEXITCODE)" }
}

# Use a quiescent source for content comparison. pg_dump takes its own consistent snapshot.
$tables = 'farms','command_receipts','max_sessions','radio_orders','radio_flags','pilot_events','players','workshops_v2','workshop_receipts_v2','workshop_events_v2','drizzle.__drizzle_migrations'
function Fingerprints([string]$Database) {
  foreach ($table in $tables) {
    $query = "select count(*), md5(coalesce(string_agg(h, '' order by h), '')) from (select md5(to_jsonb(t)::text) h from $table t) rows"
    $value = Run-Pg 'psql' @('-XAt','-v','ON_ERROR_STOP=1','-d',$Database,'-c',$query)
    "$table $value"
  }
}

Run-Pg 'pg_dump' @('--format=custom','--file',$archive,'--dbname',$SourceDatabase)
$before = Fingerprints $SourceDatabase
Run-Pg 'createdb' @('--template=template0',$target)
Run-Pg 'pg_restore' @('--exit-on-error','--single-transaction','--no-owner','--no-privileges','--dbname',$target,$archive)
$after = Fingerprints $target
if (Compare-Object $before $after) { throw "Data differs in $target" }
$after
Write-Output "Backup: $archive"
Write-Output "Restored database: $target"
