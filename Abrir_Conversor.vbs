Set fso = CreateObject("Scripting.FileSystemObject")
Set WshShell = CreateObject("WScript.Shell")

rootDir = fso.GetParentFolderName(WScript.ScriptFullName)
appDir = fso.BuildPath(rootDir, "app")
portableNode = fso.BuildPath(appDir, "node\node.exe")

Function IsServerReady()
  On Error Resume Next
  Dim http
  Set http = CreateObject("MSXML2.ServerXMLHTTP.6.0")
  http.SetTimeouts 500, 500, 500, 500
  http.Open "GET", "http://localhost:3456/health", False
  http.Send
  If Err.Number = 0 And http.Status = 200 Then
    IsServerReady = True
  Else
    IsServerReady = False
  End If
  On Error GoTo 0
End Function

If Not IsServerReady() Then
  WshShell.CurrentDirectory = appDir
  If fso.FileExists(portableNode) Then
    WshShell.Run """" & portableNode & """ server.js", 0, False
  Else
    WshShell.Run "node server.js", 0, False
  End If

  Dim i
  For i = 1 To 20
    WScript.Sleep 250
    If IsServerReady() Then Exit For
  Next
End If

WshShell.Run "http://localhost:3456", 1, False
