Set WshShell = CreateObject("WScript.Shell")
WshShell.CurrentDirectory = "C:\Users\Usuario\Desktop\Cosas_proyectos\Conversor Epub a pdf"
WshShell.Run "node server.js", 0, False
