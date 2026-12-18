Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

sh.CurrentDirectory = "C:\Projetos\snmpwatch"

If Not fso.FolderExists("C:\Projetos\snmpwatch\logs") Then
    fso.CreateFolder("C:\Projetos\snmpwatch\logs")
End If

sh.Run "cmd.exe /c pnpm dev >> C:\Projetos\snmpwatch\logs\dev.log 2>&1", 0, False
