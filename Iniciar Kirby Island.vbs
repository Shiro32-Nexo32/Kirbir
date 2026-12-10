Set WshShell = CreateObject("WScript.Shell")
WshShell.CurrentDirectory = "C:\Users\usuario\.gemini\antigravity\scratch\kirby-island"
WshShell.Run "cmd /c npx electron .", 0, False
