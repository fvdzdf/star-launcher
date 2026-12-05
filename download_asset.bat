@echo off
set TOKENFILE=token.txt
for /f %%i in (token.txt) do set TOK=%%i
curl -sS --progress-bar -H "Authorization: Bearer %TOK%" -F "name=star-port.zip" -F "content=@port-files/star-port.zip;type=application/zip" "https://api.github.com/repos/fvdzdf/star-launcher/releases/470256018/assets?name=star-port.zip" > upload_asset.log 2>&1
