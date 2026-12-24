# Spelling dictionaries

Hunspell dictionaries used by the local spell checker (`js/spell-worker.js`).
They are data files with their own licences, separate from the MIT licence of the app.
The licence text of each one is in `<code>.LICENSE`.

| Code | Language | Source | Licence |
|---|---|---|---|
| en | English | npm `dictionary-en` | MIT and BSD |
| ru | Russian | npm `dictionary-ru` | BSD-3-Clause |
| uk | Ukrainian | npm `dictionary-uk` | GPL-3.0 |
| pl | Polish | npm `dictionary-pl` | GPL-3.0 / LGPL-3.0 / MPL-2.0 |
| cs | Czech | npm `dictionary-cs` | GPL-2.0 |
| sk | Slovak | npm `dictionary-sk` | GPL-2.0 / LGPL-2.1 / MPL-1.1 |
| sl | Slovenian | npm `dictionary-sl` | GPL-3.0 / LGPL-2.1 |
| sr, sr-latn | Serbian | npm `dictionary-sr`, `dictionary-sr-latn` | GPL-2.0 / LGPL-2.1 / MPL-1.1 / CC-BY-SA-3.0 |
| hr | Croatian | npm `dictionary-hr` | LGPL-2.1 / SISSL |
| bs | Bosnian | LibreOffice/dictionaries `bs_BA` (converted to UTF-8) | GPL-2.0+ / LGPL-2.1+ / MPL-1.1+ |
| bg | Bulgarian | npm `dictionary-bg` | GPL-2.0 / LGPL-2.1 / MPL-1.1 |
| mk | Macedonian | npm `dictionary-mk` | GPL-3.0 |

Each file is downloaded from this site only when its language is first needed and is then
kept on the device (Cache Storage `ln-dict-v1`). No text is ever sent anywhere.
