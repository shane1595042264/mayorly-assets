' What the mayorly-art:// link (the Start button on shanejli.com/art-desk) and the Art desk shortcut
' run: launch.ps1 beside this file, with no window. Only letters, digits and : / . _ - of the link are
' passed on, and launch.ps1 reads only its first word (start or open).
On Error Resume Next
Set sh = CreateObject("WScript.Shell")
Set fs = CreateObject("Scripting.FileSystemObject")
here = fs.GetParentFolderName(WScript.ScriptFullName)
link = "mayorly-art://open"
If WScript.Arguments.Count > 0 Then link = WScript.Arguments(0)
Set re = New RegExp
re.Pattern = "[^A-Za-z0-9:/._-]"
re.Global = True
link = Left(re.Replace(link, ""), 100)
sh.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & here & "\launch.ps1"" -Url """ & link & """", 0, False
