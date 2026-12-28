Set fso = CreateObject("Scripting.FileSystemObject")
Set WshShell = CreateObject("WScript.Shell")
appDir = fso.GetParentFolderName(WScript.ScriptFullName)
WshShell.CurrentDirectory = appDir

portableNode = fso.BuildPath(appDir, "node\node.exe")
If fso.FileExists(portableNode) Then
  WshShell.Run """" & portableNode & """ server.js", 0, False
Else
  WshShell.Run "node server.js", 0, False
End If
