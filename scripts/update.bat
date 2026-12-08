@echo off
setlocal
cd /d C:\Projetos\snmpwatch
if not exist logs mkdir logs

set LOG=C:\Projetos\snmpwatch\logs\update.log
set MARK=C:\Projetos\snmpwatch\logs\deployed.txt
set PORTA=3000
REM 1 = check bloqueia o deploy | 0 = apenas avisa no log
set CHECK_BLOQUEIA=0

git fetch origin main >nul 2>&1
for /f %%i in ('git rev-parse origin/main') do set REMOTE=%%i

set DEPLOYED=
if exist "%MARK%" set /p DEPLOYED=<"%MARK%"
if "%DEPLOYED%"=="%REMOTE%" exit /b 0

echo ===== %date% %time% - deploy de %REMOTE% ===== >> %LOG%

git pull origin main >> %LOG% 2>&1 || goto :erro
call pnpm install >> %LOG% 2>&1 || goto :erro

call pnpm check >> %LOG% 2>&1
if errorlevel 1 (
    echo AVISO: pnpm check falhou. >> %LOG%
    if "%CHECK_BLOQUEIA%"=="1" goto :erro
)

call pnpm db:migrate >> %LOG% 2>&1 || goto :erro

REM So agora derruba o servidor antigo e sobe o novo
for /f "tokens=5" %%p in ('netstat -ano ^| findstr ":%PORTA% " ^| findstr LISTENING') do taskkill /F /PID %%p >> %LOG% 2>&1
wscript.exe "C:\Projetos\snmpwatch\scripts\start-hidden.vbs"

>"%MARK%" echo %REMOTE%
echo Concluido com sucesso. >> %LOG%
exit /b 0

:erro
echo ERRO: deploy interrompido. Servidor antigo mantido no ar. Sera tentado novamente no proximo ciclo. >> %LOG%
exit /b 1