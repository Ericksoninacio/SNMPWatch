Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = "C:\Projetos\snmpwatch"
sh.Run "cmd /c pnpm dev >> logs\dev.log 2>&1", 0, False