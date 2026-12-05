' The art desk with no terminal: what the Art desk shortcut runs (npm run shortcut makes it).
' Starts scripts/desk.mjs hidden, which opens the desk in your browser, or only opens the page when a
' desk is already running. Started so, it stops by itself ten minutes after its last page closes,
' once nothing is being saved, and writes what it says to .desk\desk.log.
' The first argument is node.exe's full path (the shortcut carries it); without one, node on the PATH.
Set sh = CreateObject("WScript.Shell")
Set fs = CreateObject("Scripting.FileSystemObject")
root = fs.GetParentFolderName(fs.GetParentFolderName(WScript.ScriptFullName))
node = "node"
If WScript.Arguments.Count > 0 Then node = WScript.Arguments(0)
If Not fs.FolderExists(root & "\.desk") Then fs.CreateFolder root & "\.desk"
sh.CurrentDirectory = root
sh.Run """" & node & """ scripts\desk.mjs --quit-idle --log .desk\desk.log", 0, False
