# Fonts

## Licence rule

- Fontshare fonts are licensed under the ITF Free Font License. Their font files are
  never committed. They live in the gitignored folder `frontend/public/fonts/`.
- Fonts under the SIL Open Font License (OFL) may be committed.
- `frontend/src/ui/fonts.css` points at `/fonts/*.woff2`. If a file is missing, text
  falls back to `system-ui, sans-serif` and stays readable.

## The font set (stage 8)

- Headings: Tanker (Fontshare, ITF Free Font License). File: `frontend/public/fonts/Tanker-Regular.woff2`.
- Body: Satoshi (Fontshare, ITF Free Font License). File: `frontend/public/fonts/Satoshi-Variable.woff2`.
- Numbers: SF Pro, through the system stack (`--font-num`, tabular digits). No file needed.

The ITF licence forbids modifying (including subsetting) and redistributing the files, so
Tanker and Satoshi and their licence texts live in the gitignored folder and are never
committed. A fresh clone shows the system font until the owner copies the files in.
