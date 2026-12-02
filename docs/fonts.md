# Fonts

## Licence rule

- Fontshare fonts are licensed under the ITF Free Font License. Their font files are
  never committed. They live in the gitignored folder `frontend/public/fonts/`.
- Fonts under the SIL Open Font License (OFL) may be committed.
- `frontend/src/ui/fonts.css` points at `/fonts/*.woff2`. If a file is missing, text
  falls back to `system-ui, sans-serif` and stays readable.

## Provisional font

The provisional font is Satoshi, a Fontshare family under the ITF Free Font License.
The licence forbids modifying (including subsetting) and redistributing the files, so
`frontend/public/fonts/Satoshi-Variable.woff2` and its licence text
`Satoshi-LICENSE.txt` live in the gitignored folder and are never committed. A fresh
clone shows the system font until the owner copies the files in.

## Later

The 10-font dashboard mockups come in stage 8 and may replace Satoshi.
