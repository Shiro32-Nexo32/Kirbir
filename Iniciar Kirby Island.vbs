Set fso = CreateObject("Scripting.FileSystemObject")
baseDir = fso.GetParentFolderName(WScript.ScriptFullName)
electronExe = fso.BuildPath(baseDir, "node_modules\electron\dist\electron.exe")
Set WshShell = CreateObject("WScript.Shell")
WshShell.CurrentDirectory = baseDir
WshShell.Run """" & electronExe & """ """ & baseDir & """", 0, False
