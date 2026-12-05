ПАПКА assets: картинки лаунчера. Меняйте файлы, не меняя имена (после установки: resources\app.asar.unpacked\assets).

assets\brand\logo.png                        логотип STAR RP без фона (экран загрузки, вход, шапка «Играть»); если файла нет, берётся встроенная копия
assets\menu\*.svg (или *.png)               значки кнопок меню:
    play, download, gta-settings, mods, news, discord, support, settings, admin
    Делайте белые значки на прозрачном фоне 24x24 (svg) или 64x64 (png): у выбранной кнопки они автоматически чернеют.
assets\buttons\story.jpg                     фон плашки «Сюжет»
assets\buttons\multiplayer.jpg               фон плашки «Мультиплеер» (размывается, поверх надпись «Скоро»)

Фоновый логотип с молниями (electric-logo.js) рисуется по встроенному силуэту логотипа; чтобы изменить форму, замените константу SIL в electric-logo.js на PNG с прозрачностью (data URI).
Иконка окна и ярлыка: build\icon.png и build\icon.ico (нужна пересборка).
