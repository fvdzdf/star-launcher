Сюда кладутся архивы портов (или впишите ссылки url в PORTS в main.js):

  star-port.zip      порт VIctory (основной, с F1-настройками)
  gtac-port.zip      порт GTAC
  portheon-port.zip  порт Portheon

В архиве лежит папка порта: файл запуска (для VIctory это PLAY_FRAMEGEN.cmd, scripts\ и желательно собранный target\release\victory.exe).
Файлов самой игры в архивах быть не должно.
Для GTAC и Portheon в main.js (PORTS) нужно вписать launch (файл запуска внутри архива) и, если есть, check (файлы для проверки установки).
Лаунчер ставит порт в <папка с игрой>\StarPort (VIctory), StarPort-gtac, StarPort-portheon.
Архивы входят в установщик лаунчера (extraResources); вместо файла можно выложить архив на свой хостинг и вписать url.
